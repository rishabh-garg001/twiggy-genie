import { readFileSync } from "node:fs";
import mongoose, { Schema, model } from "mongoose";
import { z } from "zod";

const restaurant = z.object({ id: z.string(), name: z.string(), city: z.string(), cuisine: z.string(),
  description: z.string(), lat: z.number(), lng: z.number(), rating: z.number(),
  open_hours: z.string().regex(/^\d\d:\d\d-\d\d:\d\d$/), is_open: z.boolean(), price_band: z.number().int().min(1).max(4) });
const dish = z.object({ id: z.string(), restaurant_id: z.string(), name: z.string(),
  veg_type: z.enum(["veg", "egg", "nonveg"]), jain_friendly: z.boolean(), spice_level: z.number().int().min(0).max(5),
  allergens: z.array(z.string()), price: z.number().positive(), prep_minutes: z.number().positive(), rating: z.number() });

export function loadDataset(dir = "dataset") {
  const read = (f: string): unknown => JSON.parse(readFileSync(`${dir}/${f}.json`, "utf8"));
  const restaurants = z.array(restaurant).parse(read("restaurants"));
  const dishes = z.array(dish).parse(read("dishes"));
  const ids = new Set(restaurants.map(r => r.id));
  if (ids.size !== restaurants.length || new Set(dishes.map(d => d.id)).size !== dishes.length) throw new Error("Duplicate id");
  const orphan = dishes.find(d => !ids.has(d.restaurant_id));
  if (orphan) throw new Error(`Unknown restaurant for ${orphan.id}`);
  return { restaurants, dishes };
}

// Dataset ids are the _id, because the automated tests address records by them.
const opts = { timestamps: true, versionKey: false } as const;
export const Restaurant = model("Restaurant", new Schema({ _id: String, name: String, city: String, cuisine: String,
  description: String, location: { lat: Number, lng: Number }, rating: Number, openHours: String,
  isOpen: Boolean, priceBand: Number }, opts).index({ city: 1, cuisine: 1, rating: -1 }));
export const Dish = model("Dish", new Schema({ _id: String, restaurantId: { type: String, ref: "Restaurant" },
  name: String, diet: String, isJainFriendly: Boolean, spiceLevel: Number, allergens: [String], price: Number,
  preparationTime: Number, rating: Number, isAvailable: Boolean }, opts).index({ restaurantId: 1, diet: 1, price: 1 }));

/** Idempotent. $setOnInsert keeps admin edits when the seed is run again. */
export async function seed(uri: string) {
  const data = loadDataset();
  await mongoose.connect(uri);
  try {
    await Promise.all([Restaurant.init(), Dish.init()]);
    const upsert = (_id: string, doc: object) => ({ updateOne: { filter: { _id }, update: { $setOnInsert: doc }, upsert: true } });
    await Restaurant.bulkWrite(data.restaurants.map(r => upsert(r.id, { name: r.name, city: r.city, cuisine: r.cuisine,
      description: r.description, location: { lat: r.lat, lng: r.lng }, rating: r.rating, openHours: r.open_hours,
      isOpen: r.is_open, priceBand: r.price_band })));
    await Dish.bulkWrite(data.dishes.map(d => upsert(d.id, { restaurantId: d.restaurant_id, name: d.name, diet: d.veg_type,
      isJainFriendly: d.jain_friendly, spiceLevel: d.spice_level, allergens: d.allergens, price: d.price,
      preparationTime: d.prep_minutes, rating: d.rating, isAvailable: true })));
    return { restaurants: await Restaurant.countDocuments(), dishes: await Dish.countDocuments() };
  } finally { await mongoose.disconnect(); }
}
