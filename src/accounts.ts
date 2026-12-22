import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { signAccessToken, type User, type Users } from "./auth";
import { CommerceError } from "./orders";

const diet = z.enum(["veg", "jain", "eggetarian", "nonveg"]);
const allergens = z.array(z.string().trim().min(1).max(40)).max(20);
export const registerBody = z.object({
  name: z.string().trim().min(1).max(80), email: z.string().trim().toLowerCase().email().max(120),
  password: z.string().min(10).max(72), // bcrypt ignores everything after 72 bytes
  dietaryPreference: diet.default("nonveg"), allergens: allergens.default([]), city: z.string().trim().min(1).max(60),
}).strict();
export const loginBody = z.object({ email: z.string().trim().toLowerCase(), password: z.string().max(72) }).strict();
export const tokenBody = z.object({ refreshToken: z.string().min(20).max(200) }).strict();
/** Role, email and active status are deliberately absent: .strict() rejects them. */
export const profilePatch = z.object({
  name: z.string().trim().min(1).max(80), phone: z.string().trim().max(20), dietaryPreference: diet,
  allergens, city: z.string().trim().min(1).max(60), defaultBudget: z.number().positive(),
}).partial().strict();
export type Patch = z.infer<typeof profilePatch>;

export interface AccountStore {
  findByEmail(email: string): Promise<{ user: User; passwordHash: string } | null>;
  /** null when the email is already taken */
  createWithPassword(u: Omit<User, "id">, passwordHash: string): Promise<User | null>;
  update(id: string, patch: Patch): Promise<User | null>;
  saveRefresh(hash: string, userId: string, expiresAt: number): Promise<void>;
  /** Atomic delete-and-return, so a refresh token works exactly once. */
  consumeRefresh(hash: string): Promise<{ userId: string; expiresAt: number } | null>;
}

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const DUMMY = bcrypt.hashSync("not-a-real-password", 10); // keeps timing equal for unknown emails
const WEEK = 7 * 86_400_000;

export function accounts(store: AccountStore, users: Users, secret: string, now: () => number = Date.now) {
  const session = async (user: User) => {
    const refreshToken = randomBytes(32).toString("base64url");
    await store.saveRefresh(sha(refreshToken), user.id, now() + WEEK);
    return { accessToken: await signAccessToken(user.id, secret, "15m"), refreshToken, user };
  };
  return {
    async register(b: z.infer<typeof registerBody>) {
      const { password, ...rest } = b;
      const user = await store.createWithPassword({ ...rest, role: "USER", isActive: true }, await bcrypt.hash(password, 10));
      if (!user) throw new CommerceError("EMAIL_TAKEN");
      return session(user);
    },
    async login(b: z.infer<typeof loginBody>) {
      const found = await store.findByEmail(b.email);
      const ok = await bcrypt.compare(b.password, found?.passwordHash ?? DUMMY);
      if (!found || !ok || !found.user.isActive) throw new CommerceError("INVALID_CREDENTIALS");
      return session(found.user);
    },
    async refresh(token: string) {
      const t = await store.consumeRefresh(sha(token));
      const user = t && t.expiresAt > now() ? await users.findById(t.userId) : null;
      if (!user?.isActive) throw new CommerceError("INVALID_REFRESH");
      return session(user);
    },
    async logout(token: string) { await store.consumeRefresh(sha(token)); return { ok: true }; },
    async updateProfile(id: string, patch: Patch) {
      return await store.update(id, patch) ?? (() => { throw new CommerceError("FORBIDDEN"); })();
    },
  };
}
