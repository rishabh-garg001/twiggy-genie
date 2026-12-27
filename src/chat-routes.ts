
import { Router } from "express";
import { authenticateUser, type Users } from "./auth";
import { createAgent, gemini } from "./agent";
import { mcpTools } from "./mcp-tools";

const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-3.8-flash";
const MCP_URL = process.env.MCP_URL || "http://localhost:4001/mcp";

interface Session {
  agent: ReturnType<typeof createAgent>;
  lastUsed: number;
  token: string;
}
export function chatRoutes(users: Users, secret: string) {
  if (!GEMINI_API_KEY) {
    throw new Error("GEMINI_API_KEY is required for chat");
  }

  const router = Router();
  const sessions = new Map<string, Session>();
  const auth = authenticateUser(users, secret);

  const getAgent = async (userId: string, token: string) => {
  const existing = sessions.get(userId);

  if (existing && existing.token === token) {
    existing.lastUsed = Date.now();
    return existing.agent;
  }

  const tools = await mcpTools(MCP_URL, token);
  const agent = createAgent(gemini(GEMINI_API_KEY, GEMINI_MODEL), tools);

  sessions.set(userId, {
    agent,
    lastUsed: Date.now(),
    token,
  });

  return agent;
};

  // Remove inactive conversations after 30 minutes.
  const cleanup = setInterval(() => {
    const cutoff = Date.now() - 30 * 60 * 1000;

    for (const [userId, session] of sessions) {
      if (session.lastUsed < cutoff) {
        sessions.delete(userId);
      }
    }
  }, 5 * 60 * 1000);

  cleanup.unref();

  router.post("/", auth, async (req, res) => {
    try {
      const message = req.body?.message;

      if (typeof message !== "string" || !message.trim() || message.length > 2000) {
        return res.status(400).json({ error: "INVALID_MESSAGE" });
      }

      const token = /^Bearer (\S+)$/i.exec(req.headers.authorization ?? "")?.[1];

      if (!token) {
        return res.status(401).json({ error: "UNAUTHORIZED" });
      }

      const user = res.locals.user;
      const agent = await getAgent(user.id, token);
      const result = await agent.send(message.trim());

      return res.json({
        text: result.text,
        trace: result.trace,
        preview: result.preview,
      });
    } catch (error) {
      console.error("Chat error:", error);
      return res.status(500).json({ error: "CHAT_FAILED" });
    }
  });

  router.post("/confirm", auth, async (req, res) => {
    try {
      const user = res.locals.user;
      const session = sessions.get(user.id);

      if (!session) {
        return res.status(400).json({ error: "NO_ACTIVE_CHAT_SESSION" });
      }

      session.lastUsed = Date.now();
      const result = await session.agent.confirm();

      return res.json(result);
    } catch (error) {
      console.error("Order confirmation error:", error);
      return res.status(500).json({ error: "CONFIRMATION_FAILED" });
    }
  });

  return router;
}
