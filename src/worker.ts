import mongoose from "mongoose";
import { orderBook } from "./mongo";
import { advanceOrders } from "./tracking";

const { MONGODB_URI, STEP_SECONDS = "60" } = process.env;
if (!MONGODB_URI) throw new Error("Set MONGODB_URI");
await mongoose.connect(MONGODB_URI);
const step = Number(STEP_SECONDS) * 1000;
const tick = async () => {
  await advanceOrders(orderBook, step).catch(console.error);
  setTimeout(tick, 5000);
};
void tick();
