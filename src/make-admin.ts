import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import { UserModel } from "./mongo";

const { MONGODB_URI, ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;
if (!MONGODB_URI || !ADMIN_EMAIL || !ADMIN_PASSWORD || ADMIN_PASSWORD.length < 12) throw new Error("Set MONGODB_URI, ADMIN_EMAIL, ADMIN_PASSWORD (12+ chars)");
await mongoose.connect(MONGODB_URI);
await UserModel.updateOne({ email: ADMIN_EMAIL.toLowerCase() }, { $set: { name: "Admin", role: "SUPER_ADMIN", isActive: true,
  passwordHash: await bcrypt.hash(ADMIN_PASSWORD, 10), dietaryPreference: "nonveg", allergens: [], city: "Bengaluru" } }, { upsert: true });
console.log("SUPER_ADMIN ready:", ADMIN_EMAIL);
await mongoose.disconnect();
