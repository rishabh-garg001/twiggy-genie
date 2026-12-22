import { it, expect } from "vitest";
import { loadDataset } from "../src/seed";
import { isOpenAt } from "../src/delivery";
import { dishViolations } from "../src/policies";

it("loads the full dataset", () => {
  const d = loadDataset();
  expect([d.restaurants.length, d.dishes.length]).toEqual([120, 3000]);
});
it("handles overnight hours", () => {
  const at = (t: string) => Date.parse(`2026-01-01T${t}:00+05:30`);
  expect(["17:59", "23:30", "01:59", "02:00"].map(t => isOpenAt("18:00-02:00", at(t)))).toEqual([false, true, true, false]);
});
it("maps allergen wording and fails closed", () => {
  const d = { id: "d", restaurantId: "r", price: 1, isAvailable: true, allergens: ["tree_nut"] };
  const p = (a: string) => dishViolations({ userId: "u", diet: "nonveg", allergens: [a] }, d);
  expect(p("tree nuts")).toEqual(["ALLERGEN"]);
  expect(p("nuts")).toEqual(["ALLERGEN"]);
  expect(p("sesame")).toEqual(["ALLERGEN_UNTRACKED"]);
});
