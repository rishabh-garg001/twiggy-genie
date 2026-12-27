import mongoose, { Schema, model } from "mongoose";
import type { User, Users } from "./auth";
import type { Repo, MenuDish, Place } from "./commerce";
import type { AccountStore } from "./accounts";
import type { Store } from "./orders";
import type { OrderBook, StoredOrder } from "./tracking";
import type { Cart } from "./orders";
import { Restaurant, Dish } from "./seed";

export const UserModel = model("User", new Schema({
  name: String, phone: String, email: { type: String, required: true, unique: true, lowercase: true, trim: true }, passwordHash: { type: String, select: false },
  role: { type: String, enum: ["USER", "ADMIN", "SUPER_ADMIN"], default: "USER" }, isActive: Boolean,
  dietaryPreference: String, allergens: [String], city: String, defaultBudget: Number,
}, { timestamps: true }));

const toUser = (d: any): User => ({ id: String(d._id), name: d.name, email: d.email, phone: d.phone ?? undefined, role: d.role, isActive: d.isActive,
  dietaryPreference: d.dietaryPreference, allergens: [...d.allergens], city: d.city, defaultBudget: d.defaultBudget ?? undefined });
export const users: Users = {
  async create(u) { return toUser(await UserModel.create(u)); },
  async findById(id) {
    if (!mongoose.isValidObjectId(id)) return null;
    const d = await UserModel.findById(id).lean();
    return d ? toUser(d) : null;
  },
};

export const CartModel = model("Cart", new Schema({ _id: String, restaurantId: String, version: Number,
  items: [{ _id: false, dishId: String, quantity: Number }] }, { timestamps: true, versionKey: false }));
const place = (d: any): Place => ({ id: d._id, name: d.name, city: d.city, cuisine: d.cuisine, rating: d.rating,
  isOpen: d.isOpen, openHours: d.openHours, lat: d.location.lat, lng: d.location.lng });
const menuDish = (d: any): MenuDish => ({ id: d._id, restaurantId: d.restaurantId, name: d.name, price: d.price,
  diet: d.diet, isJainFriendly: d.isJainFriendly, allergens: d.allergens ? [...d.allergens] : undefined,
  spiceLevel: d.spiceLevel, preparationTime: d.preparationTime, isAvailable: d.isAvailable });

const ConfirmationModel = model("OrderConfirmation", new Schema({ _id: String, userId: String, cartVersion: Number,
  total: Number, expiresAt: Number, used: Boolean, purgeAt: { type: Date, expires: 0 } }, { versionKey: false }));
export const OrderModel = model("Order", new Schema({ _id: String, userId: String, restaurantId: String, total: Number,
  etaMinutes: Number, status: String, changedAt: Number, items: [{ _id: false, dishId: String, quantity: Number, unitPrice: Number }],
  history: [{ _id: false, status: String, at: Number }] }, { timestamps: true, versionKey: false })
  .index({ userId: 1, createdAt: -1 }).index({ status: 1, changedAt: 1 }));
const toOrder = (d: any): StoredOrder => ({ id: d._id, userId: d.userId, restaurantId: d.restaurantId, total: d.total,
  etaMinutes: d.etaMinutes, status: d.status, items: d.items, history: d.history.map((h: any) => ({ status: h.status, at: h.at })) });

const RefreshModel = model("RefreshToken", new Schema({ _id: String, userId: String, expiresAt: Number,
  purgeAt: { type: Date, expires: 0 } }, { versionKey: false }));
export const accountStore: AccountStore = {
  async findByEmail(email) {
    const d: any = await UserModel.findOne({ email }).select("+passwordHash").lean();
    return d?.passwordHash ? { user: toUser(d), passwordHash: d.passwordHash } : null;
  },
  async createWithPassword(u, passwordHash) {
    try { return toUser(await UserModel.create({ ...u, passwordHash })); }
    catch (e: any) { if (e?.code === 11000) return null; throw e; }
  },
  async update(id, patch) {
    if (!mongoose.isValidObjectId(id)) return null;
    const d = await UserModel.findByIdAndUpdate(id, patch, { new: true }).lean();
    return d ? toUser(d) : null;
  },
  async saveRefresh(hash, userId, expiresAt) {
    await RefreshModel.create({ _id: hash, userId, expiresAt, purgeAt: new Date(expiresAt + 86_400_000) });
  },
  async consumeRefresh(hash) {
    const d: any = await RefreshModel.findByIdAndDelete(hash).lean();
    return d ? { userId: d.userId, expiresAt: d.expiresAt } : null;
  },
};

export const orderBook: OrderBook = {
  async list(userId, limit) {
    return (await OrderModel.find({ userId }).sort({ createdAt: -1 }).limit(limit).lean()).map(toOrder);
  },
  async find(userId, id) {
    const d = await OrderModel.findOne(id ? { _id: id, userId } : { userId }).sort({ createdAt: -1 }).lean();
    return d ? toOrder(d) : null;
  },
  async active(before) {
    return (await OrderModel.find({ status: { $nin: ["DELIVERED", "CANCELLED"] }, changedAt: { $lte: before } }).limit(200).lean()).map(toOrder);
  },
  async transition(id, from, to, at) {
    const r = await OrderModel.updateOne({ _id: id, status: from }, { status: to, changedAt: at, $push: { history: { status: to, at } } });
    return r.modifiedCount === 1;
  },
};

const confirmations: Store = {
  async save({ hash, ...c }) { await ConfirmationModel.create({ _id: hash, ...c, purgeAt: new Date(c.expiresAt + 86_400_000) }); },
  async find(hash) { const d: any = await ConfirmationModel.findById(hash).lean(); return d ? { ...d, hash } : undefined; },
  /** One transaction: consume the id, empty the cart at the previewed version, create the order. */
  async commit(hash, order) {
    const session = await mongoose.startSession();
    const abort = new Error("ABORT");
    try {
      await session.withTransaction(async () => {
        const c = await ConfirmationModel.findOneAndUpdate({ _id: hash, used: false }, { used: true }, { session });
        if (!c) throw abort;
        const cart = await CartModel.updateOne({ _id: order.userId, version: c.cartVersion },
          { items: [], $inc: { version: 1 } }, { session });
        if (!cart.modifiedCount) throw abort;
        const at = Date.now(), { id, ...rest } = order;
        await OrderModel.create([{ _id: id, ...rest, changedAt: at, history: [{ status: order.status, at }] }], { session });
      });
      return true;
    } catch (e) { if (e === abort) return false; throw e; }
    finally { await session.endSession(); }
  },
};

export const repo: Repo = {
  confirmations, orders: orderBook,
  async restaurants(city) {
    const all = (await Restaurant.find().lean()).map(place);
    return all.filter(r => r.city.toLowerCase() === city.trim().toLowerCase());
  },
  async restaurant(id) { const d = await Restaurant.findById(id).lean(); return d ? place(d) : null; },
  async dishes(ids) { return (await Dish.find({ restaurantId: { $in: ids } }).lean()).map(menuDish); },
  async dish(id) { const d = await Dish.findById(id).lean(); return d ? menuDish(d) : null; },
  async cart(userId) {
    const d: any = await CartModel.findById(userId).lean();
    return d ? { userId, restaurantId: d.restaurantId, version: d.version,
      items: d.items.map((i: any) => ({ dishId: i.dishId, quantity: i.quantity })) } : null;
  },
  async saveCart({ userId, ...c }: Cart, expected) {
    try {
      if (!expected) await CartModel.create({ _id: userId, ...c });
      else return (await CartModel.updateOne({ _id: userId, version: expected }, c)).matchedCount === 1;
      return true;
    } catch (e: any) { if (e?.code === 11000) return false; throw e; }
  },
};
