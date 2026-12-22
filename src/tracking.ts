import { canTransition, type Order, type OrderStatus } from "./orders";

export type StoredOrder = Order & { history: { status: OrderStatus; at: number }[] };
export interface OrderBook {
  /** Own orders only. Without an id, the latest one. */
  find(userId: string, orderId?: string): Promise<StoredOrder | null>;
  list(userId: string, limit: number): Promise<StoredOrder[]>;
  active(changedBefore: number): Promise<StoredOrder[]>;
  /** Atomic: applies only if the order is still in `from`. */
  transition(orderId: string, from: OrderStatus, to: OrderStatus, at: number): Promise<boolean>;
}
const NEXT: Partial<Record<OrderStatus, OrderStatus>> =
  { PLACED: "ACCEPTED", ACCEPTED: "PREPARING", PREPARING: "OUT_FOR_DELIVERY", OUT_FOR_DELIVERY: "DELIVERED" };

export async function advanceOrders(book: OrderBook, stepMs: number, now = Date.now()) {
  for (const o of await book.active(now - stepMs)) {
    const to = NEXT[o.status];
    if (to && canTransition(o.status, to)) await book.transition(o.id!, o.status, to, now);
  }
}
