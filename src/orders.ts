import { createHash, randomBytes, randomUUID } from "node:crypto";
import { isOpenAt } from "./delivery";
import { dishViolations, type Dish, type Profile, type Restaurant } from "./policies";

export const HIGH_VALUE = 2000;
const TTL_MS = 5 * 60_000;

export interface Cart { userId: string; restaurantId: string; version: number; items: { dishId: string; quantity: number }[] }
export interface Context { profile: Profile; cart: Cart; restaurant: Restaurant; dishes: Dish[]; fees: number; budget?: number }
export interface Confirmation { hash: string; userId: string; cartVersion: number; total: number; expiresAt: number; used: boolean }
export interface Store {
  save(c: Confirmation): Promise<void>;
  find(hash: string): Promise<Confirmation | undefined>;
  /** MUST atomically mark unused -> used AND create the order (one DB transaction). False if already used. */
  commit(hash: string, order: Order): Promise<boolean>;
}
export interface Order { id?: string; etaMinutes?: number; userId: string; restaurantId: string; total: number; status: OrderStatus;
  items: { dishId: string; quantity: number; unitPrice: number }[] }

export class CommerceError extends Error {
  constructor(public code: string) { super(code); }
}
const fail = (code: string): never => { throw new CommerceError(code); };
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

export function priceCart({ profile, cart, restaurant, dishes, fees, budget }: Context, now = Date.now()) {
  if (cart.userId !== profile.userId) fail("FORBIDDEN");
  if (restaurant.id !== cart.restaurantId || !restaurant.isOpen || !isOpenAt(restaurant.openHours, now)) fail("RESTAURANT_CLOSED");
  if (!cart.items.length) fail("EMPTY_CART");
  const items = cart.items.map(({ dishId, quantity }) => {
    if (!Number.isInteger(quantity) || quantity < 1) fail("BAD_QUANTITY");
    const d = dishes.find(x => x.id === dishId);
    if (!d || d.restaurantId !== restaurant.id || !d.isAvailable) return fail("DISH_UNAVAILABLE");
    const [violation] = dishViolations(profile, d);
    if (violation) fail(violation);
    return { dishId, quantity, unitPrice: d.price };
  });
  const total = items.reduce((s, i) => s + i.unitPrice * i.quantity, fees);
  const limit = budget ?? profile.defaultBudget;
  if (limit !== undefined && total > limit) fail("OVER_BUDGET");
  return { items, total, needsHighValueConfirmation: total > HIGH_VALUE };
}

export async function previewOrder(ctx: Context, store: Store, now = Date.now()) {
  const priced = priceCart(ctx, now);
  const confirmationId = randomBytes(32).toString("base64url");
  await store.save({ hash: sha(confirmationId), userId: ctx.profile.userId, cartVersion: ctx.cart.version,
    total: priced.total, expiresAt: now + TTL_MS, used: false });
  return { ...priced, confirmationId };
}

export async function placeOrder(ctx: Context, store: Store, confirmationId: string,
  opts: { highValueConfirmed?: boolean; now?: number; etaMinutes?: number } = {}): Promise<Order> {
  const c = await store.find(sha(confirmationId));
  if (!c || c.userId !== ctx.profile.userId) return fail("INVALID_CONFIRMATION");
  if (c.used) fail("CONFIRMATION_USED");
  if ((opts.now ?? Date.now()) >= c.expiresAt) fail("CONFIRMATION_EXPIRED");
  if (c.cartVersion !== ctx.cart.version) fail("CART_CHANGED");
  const priced = priceCart(ctx, opts.now ?? Date.now()); // revalidate everything at placement
  if (priced.total !== c.total) fail("PRICE_CHANGED");
  if (priced.needsHighValueConfirmation && !opts.highValueConfirmed) fail("HIGH_VALUE_CONFIRMATION_REQUIRED");
  const order: Order = { id: randomUUID(), etaMinutes: opts.etaMinutes, userId: c.userId, restaurantId: ctx.cart.restaurantId, total: priced.total,
    items: priced.items, status: "PLACED" };
  if (!(await store.commit(c.hash, order))) fail("CONFIRMATION_USED");
  return order;
}

const FLOW = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"] as const;
export type OrderStatus = (typeof FLOW)[number] | "CANCELLED";
/** Assumption: customers can cancel only before preparation starts. */
export function canTransition(from: OrderStatus, to: OrderStatus): boolean {
  if (to === "CANCELLED") return from === "PLACED" || from === "ACCEPTED";
  const i = FLOW.indexOf(from as (typeof FLOW)[number]);
  return i >= 0 && FLOW[i + 1] === to;
}
