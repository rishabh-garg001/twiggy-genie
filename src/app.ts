import express, { type ErrorRequestHandler } from "express";
import { chatRoutes } from "./chat-routes";
import type { accounts } from "./accounts";
import { authenticateUser, evalProfile, issueEvalToken, type Users } from "./auth";
import type { commerce } from "./commerce";
import { CommerceError } from "./orders";
import { apiRoutes } from "./routes";
import { adminRoutes } from "./admin-routes";
import cors from "cors";
const STATUS: Record<string, number> = { INVALID_REQUEST: 400, INVALID_CREDENTIALS: 401, INVALID_REFRESH: 401,
  FORBIDDEN: 403, EMAIL_NOT_VERIFIED: 403, EMAIL_TAKEN: 409, EMAIL_ALREADY_VERIFIED: 409,
  OTP_RESEND_COOLDOWN: 429, OTP_ATTEMPTS_EXCEEDED: 429, RATE_LIMITED: 429, EMAIL_DELIVERY_FAILED: 503,
  EMAIL_NOT_FOUND: 404, OTP_INVALID: 400, OTP_EXPIRED: 400, CART_CONFLICT: 409, CONFIRMATION_USED: 409 };

export function createApp(users: Users, secret: string, extra?: { accounts: ReturnType<typeof accounts>; shop: ReturnType<typeof commerce> }) {
  if (secret.length < 32) throw new Error("JWT_SECRET must be at least 32 characters");
  const app = express();
  app.set("trust proxy", 1);
    const allowedOrigins = [
    "https://twiggy-genie-navy-one.vercel.app",
    "http://localhost:5173"
  ];

  app.use(cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.includes(origin)) {
        callback(null, true);
      } else {
        callback(new Error("Not allowed by CORS"));
      }
    },
    credentials: true
  }));
  app.disable("x-powered-by");
  app.use(express.json({ limit: "10kb" }));
  app.get("/health", (_req, res) => { res.json({ status: "ok" }); });
  app.post("/api/eval/token", (req, res, next) => {
    const body = evalProfile.safeParse(req.body);
    if (!body.success) return void res.status(400).json({ error: "INVALID_REQUEST" });
    issueEvalToken(body.data, users, secret).then(token => res.json({ token }), next);
  });
  app.get("/api/v1/auth/me", authenticateUser(users, secret), (_req, res) => { res.json(res.locals.user); });
 if (extra) {
  app.use("/api/v1", apiRoutes(users, secret, extra.accounts, extra.shop));
  app.use("/api/v1/chat", chatRoutes(users, secret));
  app.use("/api/v1/admin", adminRoutes(users, secret));
}
  const onError: ErrorRequestHandler = (err, _req, res, _next) => {
    if (err instanceof CommerceError) {
      const status = STATUS[err.code] ?? (err.code.endsWith("NOT_FOUND") ? 404 : 422);
      return void res.status(status).json({ error: err.code });
    }
    const status = err?.status === 400 || err?.status === 413 ? err.status : 500;
    if (status === 500) console.error("Unhandled API error:", err instanceof Error ? err.name : "UnknownError");
    res.status(status).json({ error: status === 500 ? "INTERNAL_ERROR" : "INVALID_REQUEST" });
  };
  app.use(onError);
  return app;
}
