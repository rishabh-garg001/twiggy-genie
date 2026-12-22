import mongoose from "mongoose";
import { createMcpApp } from "./mcp";
import { repo, users } from "./mongo";

const { MONGODB_URI, JWT_SECRET, MCP_PORT = "4001" } = process.env;
if (!MONGODB_URI || !JWT_SECRET || JWT_SECRET.length < 32) throw new Error("Set MONGODB_URI and JWT_SECRET (32+ chars)");
await mongoose.connect(MONGODB_URI);
createMcpApp(users, repo, JWT_SECRET).listen(Number(MCP_PORT), () => console.log(`MCP on :${MCP_PORT}/mcp`));
