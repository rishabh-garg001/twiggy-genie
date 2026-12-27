import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import { UserModel } from "./mongo";

const { MONGODB_URI, ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;
if (!MONGODB_URI || !ADMIN_EMAIL || !ADMIN_PASSWORD || ADMIN_PASSWORD.length < 12 ||
    Buffer.byteLength(ADMIN_PASSWORD, "utf8") > 72 || !/[A-Z]/.test(ADMIN_PASSWORD) ||
    !/[a-z]/.test(ADMIN_PASSWORD) || !/\d/.test(ADMIN_PASSWORD) || !/[^A-Za-z0-9]/.test(ADMIN_PASSWORD)) {
  throw new Error("Set MONGODB_URI, ADMIN_EMAIL, and ADMIN_PASSWORD (12+ chars with upper/lowercase, number, and special character; max 72 bytes)");
}
await mongoose.connect(MONGODB_URI);
await UserModel.updateOne({ email: ADMIN_EMAIL.toLowerCase() }, { $set: { name: "Admin", role: "SUPER_ADMIN", isActive: true, emailVerified: true,
  passwordHash: await bcrypt.hash(ADMIN_PASSWORD, 10), dietaryPreference: "nonveg", allergens: [], city: "Bengaluru" } }, { upsert: true });
console.log("SUPER_ADMIN ready:", ADMIN_EMAIL);
await mongoose.disconnect();
