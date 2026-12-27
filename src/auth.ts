import { randomUUID } from "node:crypto";
import type { RequestHandler } from "express";
import { SignJWT, jwtVerify } from "jose";
import { z } from "zod";

export type Role = "USER" | "ADMIN" | "SUPER_ADMIN";
export interface User {
  id: string; name: string; email: string; phone?: string; role: Role; isActive: boolean; emailVerified: boolean;
  dietaryPreference: "veg" | "jain" | "eggetarian" | "nonveg";
  allergens: string[]; city: string; defaultBudget?: number;
}
export interface Users {
  create(u: Omit<User, "id">): Promise<User>;
  findById(id: string): Promise<User | null>;
}

export const evalProfile = z.object({
  diet: z.enum(["veg", "jain", "egg", "eggetarian", "nonveg"]),
  allergens: z.array(z.string().trim().min(1).max(40)).max(20),
  city: z.string().trim().min(1).max(60),
  budget: z.number().positive().optional(),
});

const key = (secret: string) => new TextEncoder().encode(secret);

export async function issueEvalToken(input: z.infer<typeof evalProfile>, users: Users, secret: string) {
  const user = await users.create({
    name: "Eval user", email: `eval-${randomUUID()}@eval.invalid`, role: "USER", isActive: true,
    emailVerified: true, dietaryPreference: input.diet === "egg" ? "eggetarian" : input.diet,
    allergens: input.allergens, city: input.city, defaultBudget: input.budget,
  });
  return signAccessToken(user.id, secret, "2h");
}
export const signAccessToken = (userId: string, secret: string, ttl: string) =>
  new SignJWT({}).setProtectedHeader({ alg: "HS256" }).setSubject(userId)
    .setAudience("twiggy").setIssuedAt().setExpirationTime(ttl).sign(key(secret));

/** Shared by REST and MCP. Role and status come from the database, never from the token or client. */
export async function userFromHeader(header: string | undefined, users: Users, secret: string): Promise<User | null> {
  const token = /^Bearer (\S+)$/i.exec(header ?? "")?.[1];
  if (!token) return null;
  let sub: string | undefined;
  try {
    ({ payload: { sub } } = await jwtVerify(token, key(secret), { algorithms: ["HS256"], audience: "twiggy" }));
  } catch { return null; }
  const user = sub ? await users.findById(sub) : null;
  return user?.isActive && user.emailVerified ? user : null;
}

export const authenticateUser = (users: Users, secret: string): RequestHandler => (req, res, next) => {
  userFromHeader(req.headers.authorization, users, secret).then(user => {
    if (!user) return void res.status(401).json({ error: "UNAUTHORIZED" });
    res.locals.user = user;
    next();
  }, next);
};
export const authorizeRoles = (...roles: Role[]): RequestHandler => (_req, res, next) => {
  if (!roles.includes((res.locals.user as User | undefined)?.role as Role)) return void res.status(403).json({ error: "FORBIDDEN" });
  next();
};
