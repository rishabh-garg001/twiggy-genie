import mongoose from "mongoose";
import { createMcpApp } from "./mcp";
import { repo, users } from "./mongo";

const { MONGODB_URI, JWT_SECRET, MCP_PORT = "4001" } = process.env;
if (!MONGODB_URI || !JWT_SECRET || JWT_SECRET.length < 32) throw new Error("Set MONGODB_URI and JWT_SECRET (32+ chars)");
await mongoose.connect(MONGODB_URI);
const testNow = process.env.MCP_TEST_NOW;
const now = testNow === undefined ? undefined : () => Number(testNow);

if (testNow !== undefined && !Number.isFinite(Number(testNow))) {
  throw new Error("MCP_TEST_NOW must be a valid timestamp");
}
createMcpApp(users, repo, JWT_SECRET, now).listen(Number(MCP_PORT), () => console.log(`MCP on :${MCP_PORT}/mcp`));