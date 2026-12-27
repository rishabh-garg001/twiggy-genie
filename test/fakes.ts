import type { AccountStore } from "../src/accounts";
import type { User, Users } from "../src/auth";
import type { MenuDish, Place, Repo } from "../src/commerce";
import type { Cart, Confirmation } from "../src/orders";
import { loadDataset } from "../src/seed";
import type { StoredOrder } from "../src/tracking";

const data = loadDataset();
const places: Place[] = data.restaurants.map(r => ({ ...r, isOpen: r.is_open, openHours: r.open_hours }));
const dishes: MenuDish[] = data.dishes.map(d => ({ ...d, restaurantId: d.restaurant_id, diet: d.veg_type,
  isJainFriendly: d.jain_friendly, spiceLevel: d.spice_level, preparationTime: d.prep_minutes, isAvailable: true }));
const carts = new Map<string, Cart>(), accounts = new Map<string, User>();
const ids = new Map<string, Confirmation>(), orders: StoredOrder[] = [];
export const repo: Repo = {
  confirmations: {
    async save(c) { ids.set(c.hash, c); },
    async find(h) { return ids.get(h); },
    async commit(h, o) {
      const c = ids.get(h)!, cart = carts.get(o.userId)!;
      if (c.used || cart.version !== c.cartVersion) return false;
      c.used = true; carts.set(o.userId, { ...cart, items: [], version: cart.version + 1 });
      orders.push({ ...o, history: [{ status: o.status, at: 0 }] }); return true;
    },
  },
  orders: {
    async find(u, id) { return orders.filter(o => o.userId === u && (!id || o.id === id)).at(-1) ?? null; },
    async list(u, n) { return orders.filter(o => o.userId === u).slice(-n).reverse(); },
    async active() { return orders.filter(o => o.status !== "CANCELLED" && o.status !== "DELIVERED"); },
    async transition(id, from, to, at) {
      const o = orders.find(x => x.id === id);
      if (o?.status !== from) return false;
      o.status = to; o.history.push({ status: to, at }); return true;
    },
  },
  async restaurants(c) { return places.filter(r => r.city === c); },
  async restaurant(id) { return places.find(r => r.id === id) ?? null; },
  async dishes(ids) { return dishes.filter(d => ids.includes(d.restaurantId)); },
  async dish(id) { return dishes.find(d => d.id === id) ?? null; },
  async cart(u) { return carts.get(u) ?? null; },
  async saveCart(c, v) { if ((carts.get(c.userId)?.version ?? 0) !== v) return false; carts.set(c.userId, c); return true; },
};
export const users: Users = {
  async create(u) { const x = { ...u, id: String(accounts.size + 1) }; accounts.set(x.id, x); return x; },
  async findById(id) { return accounts.get(id) ?? null; },
};


const passwords = new Map<string, string>(), refresh = new Map<string, { userId: string; expiresAt: number }>();
const verifications = new Map<string, import("../src/accounts").VerificationRecord>();
const authRateLimits = new Map<string, { count: number; resetAt: number }>();
export const accountStore: AccountStore = {
  async findByEmail(e) { const user = [...accounts.values()].find(u => u.email === e);
    return user ? { user, passwordHash: passwords.get(user.id)! } : null; },
  async createWithPassword(u, hash) {
    if ([...accounts.values()].some(x => x.email === u.email)) return null;
    const user = { ...u, id: String(accounts.size + 1) }; accounts.set(user.id, user); passwords.set(user.id, hash); return user; },
  async update(id, patch) { const u = accounts.get(id); if (!u) return null; Object.assign(u, patch); return u; },
  async saveRefresh(h, userId, expiresAt) { refresh.set(h, { userId, expiresAt }); },
  async consumeRefresh(h) { const t = refresh.get(h) ?? null; refresh.delete(h); return t; },
  async saveVerification(record) { verifications.set(record.email, record); },
  async findVerification(email) { return verifications.get(email) ?? null; },
  async replaceVerification(email, otpHash, expiresAt, resendAfter, now) {
    const record = verifications.get(email);
    if (!record || record.resendAfter > now) return false;
    verifications.set(email, { ...record, otpHash, expiresAt, resendAfter, attempts: 0 });
    return true;
  },
  async incrementVerificationAttempts(email, now) {
    const record = verifications.get(email);
    if (!record || record.expiresAt <= now || record.attempts >= 5) return null;
    const updated = { ...record, attempts: record.attempts + 1 };
    verifications.set(email, updated);
    return updated;
  },
  async markEmailVerified(id) {
    const user = accounts.get(id);
    if (!user || user.emailVerified) return false;
    user.emailVerified = true;
    return true;
  },
  async deleteVerification(email) { verifications.delete(email); },
  async consumeRateLimit(key, max, windowMs, now) {
    let bucket = authRateLimits.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + windowMs };
      authRateLimits.set(key, bucket);
    }
    if (bucket.count >= max) return false;
    bucket.count += 1;
    return true;
  },
};
