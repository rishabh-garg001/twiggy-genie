import mongoose from "mongoose";
import { createApp } from "./app";
import { accounts } from "./accounts";
import { commerce } from "./commerce";
import { createVerificationEmailSender } from "./email";
import { accountStore, repo, users } from "./mongo";

const { MONGODB_URI, JWT_SECRET, PORT = "4000" } = process.env;
if (!MONGODB_URI || !JWT_SECRET) throw new Error("Set MONGODB_URI and JWT_SECRET");
const emailSender = createVerificationEmailSender(process.env);
await mongoose.connect(MONGODB_URI);
createApp(users, JWT_SECRET, {
  accounts: accounts(accountStore, users, JWT_SECRET, Date.now, emailSender),
  shop: commerce(repo),
}).listen(Number(PORT), () => console.log(`API on :${PORT}`));
