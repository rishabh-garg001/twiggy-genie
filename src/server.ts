import mongoose from "mongoose";
import { createApp } from "./app";
import { accounts } from "./accounts";
import { commerce } from "./commerce";
import { accountStore, repo, users } from "./mongo";

const { MONGODB_URI, JWT_SECRET, PORT = "4000" } = process.env;
if (!MONGODB_URI || !JWT_SECRET) throw new Error("Set MONGODB_URI and JWT_SECRET");
await mongoose.connect(MONGODB_URI);
createApp(users, JWT_SECRET, { accounts: accounts(accountStore, users, JWT_SECRET), shop: commerce(repo) }).listen(Number(PORT), () => console.log(`API on :${PORT}`));
