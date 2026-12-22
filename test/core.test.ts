import { describe, it, expect } from "vitest";
import { dishViolations, type Dish } from "../src/policies";
import { previewOrder, placeOrder, canTransition, type Confirmation, type Context, type Store } from "../src/orders";

const NOW = Date.parse("2026-01-01T12:00:00+05:30");
const dish: Dish = { id: "d", restaurantId: "r", price: 200, isAvailable: true, diet: "veg", allergens: [] };
const ctx = (): Context => ({ profile: { userId: "u", diet: "veg", allergens: ["peanuts"], defaultBudget: 500 },
  cart: { userId: "u", restaurantId: "r", version: 1, items: [{ dishId: "d", quantity: 1 }] },
  restaurant: { id: "r", isOpen: true, openHours: "10:00-23:00" }, dishes: [{ ...dish }], fees: 40 });
function memory(): Store {
  const m = new Map<string, Confirmation>();
  return { async save(c) { m.set(c.hash, c); }, async find(h) { return m.get(h); },
    async commit(h) { const c = m.get(h)!; if (c.used) return false; c.used = true; return true; } };
}
const attempt = async (change: (c: Context) => void, code: string) => {
  const s = memory(), c = ctx(); const p = await previewOrder(c, s, NOW); change(c);
  await expect(placeOrder(c, s, p.confirmationId, { now: NOW })).rejects.toThrow(code);
};

describe("guardrails", () => {
  it("fails closed on unknown data", () => {
    expect(dishViolations(ctx().profile, { ...dish, diet: undefined, allergens: undefined }))
      .toEqual(["NOT_VEG", "ALLERGENS_UNKNOWN"]);
  });
  it("matches allergen variants", () => {
    expect(dishViolations(ctx().profile, { ...dish, allergens: ["Peanut"] })).toEqual(["ALLERGEN"]);
  });
  it("revalidates at placement", async () => {
    await attempt(c => { c.restaurant.isOpen = false; }, "RESTAURANT_CLOSED");
    await attempt(c => { c.dishes[0].price = 250; }, "PRICE_CHANGED");
    await attempt(c => { c.cart.version = 2; }, "CART_CHANGED");
    await attempt(c => { c.profile.userId = "x"; }, "INVALID_CONFIRMATION");
    await attempt(c => { c.cart.items[0].quantity = -1; }, "BAD_QUANTITY");
    await attempt(c => { c.cart.items[0].quantity = 3; }, "OVER_BUDGET");
  });
  it("is single use, even concurrently", async () => {
    const s = memory(), c = ctx(); const { confirmationId } = await previewOrder(c, s, NOW);
    const r = await Promise.allSettled([placeOrder(c, s, confirmationId, { now: NOW }), placeOrder(c, s, confirmationId, { now: NOW })]);
    expect(r.filter(x => x.status === "fulfilled")).toHaveLength(1);
  });
  it("expires", async () => {
    const s = memory(), c = ctx(); const p = await previewOrder(c, s, NOW);
    await expect(placeOrder(c, s, p.confirmationId, { now: NOW + 600_000 })).rejects.toThrow("EXPIRED");
  });
  it("needs extra confirmation above 2000", async () => {
    const s = memory(), c = ctx(); c.budget = 5000; c.dishes[0].price = 2500;
    const p = await previewOrder(c, s, NOW);
    await expect(placeOrder(c, s, p.confirmationId, { now: NOW })).rejects.toThrow("HIGH_VALUE");
    await expect(placeOrder(c, s, p.confirmationId, { highValueConfirmed: true, now: NOW })).resolves.toMatchObject({ status: "PLACED" });
  });
  it("enforces status order", () => {
    expect(canTransition("PLACED", "ACCEPTED")).toBe(true);
    expect(canTransition("PLACED", "DELIVERED")).toBe(false);
    expect(canTransition("PREPARING", "CANCELLED")).toBe(false);
  });
});
