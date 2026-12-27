import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { signAccessToken, type User, type Users } from "./auth";
import { CommerceError } from "./orders";

const diet = z.enum(["veg", "jain", "eggetarian", "nonveg"]);
const allergens = z.array(z.string().trim().min(1).max(40)).max(20);
export const registerBody = z.object({
  name: z.string().trim().min(1).max(80), email: z.string().trim().toLowerCase().email().max(120),
  password: z.string().min(8).max(72)
    .refine(value => /[A-Z]/.test(value), "Password must contain an uppercase letter")
    .refine(value => /[a-z]/.test(value), "Password must contain a lowercase letter")
    .refine(value => /\d/.test(value), "Password must contain a number")
    .refine(value => /[^A-Za-z0-9]/.test(value), "Password must contain a special character")
    .refine(value => Buffer.byteLength(value, "utf8") <= 72, "Password must be at most 72 bytes"),
  dietaryPreference: diet.default("nonveg"), allergens: allergens.default([]), city: z.string().trim().min(1).max(60),
}).strict();
export const loginBody = z.object({
  email: z.string().trim().toLowerCase().email().max(120),
  password: z.string().min(1).max(72).refine(value => Buffer.byteLength(value, "utf8") <= 72),
}).strict();
export const verifyEmailBody = z.object({
  email: z.string().trim().toLowerCase().email().max(120),
  otp: z.string().regex(/^\d{6}$/),
}).strict();
export const resendVerificationBody = z.object({
  email: z.string().trim().toLowerCase().email().max(120),
}).strict();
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
  saveVerification(record: VerificationRecord): Promise<void>;
  findVerification(email: string): Promise<VerificationRecord | null>;
  replaceVerification(email: string, otpHash: string, expiresAt: number, resendAfter: number, now: number): Promise<boolean>;
  incrementVerificationAttempts(email: string, now: number): Promise<VerificationRecord | null>;
  markEmailVerified(userId: string): Promise<boolean>;
  deleteVerification(email: string): Promise<void>;
  consumeRateLimit(key: string, max: number, windowMs: number, now: number): Promise<boolean>;
}

export interface VerificationRecord {
  userId: string; email: string; otpHash: string; expiresAt: number; resendAfter: number; attempts: number;
}
export interface VerificationEmailSender {
  sendVerificationEmail(to: string, otp: string): Promise<void>;
}

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const DUMMY = bcrypt.hashSync("not-a-real-password", 10); // keeps timing equal for unknown emails
const WEEK = 7 * 86_400_000;
const OTP_TTL = 5 * 60_000;
const RESEND_COOLDOWN = 60_000;

const otpHash = (userId: string, otp: string, secret: string) =>
  createHmac("sha256", secret).update(`${userId}:${otp}`).digest("hex");

const hashesMatch = (a: string, b: string) => {
  const left = Buffer.from(a, "hex"), right = Buffer.from(b, "hex");
  return left.length === right.length && timingSafeEqual(left, right);
};

export function accounts(
  store: AccountStore,
  users: Users,
  secret: string,
  now: () => number = Date.now,
  emailSender?: VerificationEmailSender,
) {
  const session = async (user: User) => {
    if (!user.emailVerified) throw new CommerceError("EMAIL_NOT_VERIFIED");
    const refreshToken = randomBytes(32).toString("base64url");
    await store.saveRefresh(sha(refreshToken), user.id, now() + WEEK);
    return { accessToken: await signAccessToken(user.id, secret, "15m"), refreshToken, user };
  };
  const sendOtp = async (user: User, resend = false) => {
    const time = now();
    const otp = String(randomInt(100_000, 1_000_000));
    const record = {
      userId: user.id,
      email: user.email,
      otpHash: otpHash(user.id, otp, secret),
      expiresAt: time + OTP_TTL,
      resendAfter: time + RESEND_COOLDOWN,
      attempts: 0,
    };
    if (resend) {
      const replaced = await store.replaceVerification(user.email, record.otpHash, record.expiresAt, record.resendAfter, time);
      if (!replaced) throw new CommerceError("OTP_RESEND_COOLDOWN");
    } else {
      await store.saveVerification(record);
    }
    if (!emailSender) throw new CommerceError("EMAIL_DELIVERY_FAILED");
    try {
      await emailSender.sendVerificationEmail(user.email, otp);
    } catch {
      throw new CommerceError("EMAIL_DELIVERY_FAILED");
    }
  };
  return {
    async register(b: z.infer<typeof registerBody>) {
      const { password, ...rest } = b;
      const user = await store.createWithPassword({ ...rest, role: "USER", isActive: true, emailVerified: false }, await bcrypt.hash(password, 10));
      if (!user) throw new CommerceError("EMAIL_TAKEN");
      await sendOtp(user);
      return { verificationRequired: true, email: user.email };
    },
    async verifyEmail(b: z.infer<typeof verifyEmailBody>) {
      const found = await store.findByEmail(b.email);
      if (!found) throw new CommerceError("EMAIL_NOT_FOUND");
      if (found.user.emailVerified) throw new CommerceError("EMAIL_ALREADY_VERIFIED");
      const record = await store.incrementVerificationAttempts(b.email, now());
      if (!record) {
        const current = await store.findVerification(b.email);
        if (!current || current.expiresAt <= now()) throw new CommerceError("OTP_EXPIRED");
        throw new CommerceError("OTP_ATTEMPTS_EXCEEDED");
      }
      if (record.userId !== found.user.id || !hashesMatch(record.otpHash, otpHash(found.user.id, b.otp, secret))) {
        throw new CommerceError("OTP_INVALID");
      }
      if (!(await store.markEmailVerified(found.user.id))) throw new CommerceError("OTP_INVALID");
      await store.deleteVerification(b.email);
      return { verified: true };
    },
    async resendVerification(b: z.infer<typeof resendVerificationBody>) {
      const found = await store.findByEmail(b.email);
      if (!found) throw new CommerceError("EMAIL_NOT_FOUND");
      if (found.user.emailVerified) throw new CommerceError("EMAIL_ALREADY_VERIFIED");
      const pending = await store.findVerification(b.email);
      if (!pending) {
        await sendOtp(found.user);
        return { sent: true };
      }
      if (pending.resendAfter > now()) throw new CommerceError("OTP_RESEND_COOLDOWN");
      await sendOtp(found.user, true);
      return { sent: true };
    },
    async login(b: z.infer<typeof loginBody>) {
      const found = await store.findByEmail(b.email);
      const ok = await bcrypt.compare(b.password, found?.passwordHash ?? DUMMY);
      if (!found || !ok || !found.user.isActive) throw new CommerceError("INVALID_CREDENTIALS");
      if (!found.user.emailVerified) throw new CommerceError("EMAIL_NOT_VERIFIED");
      return session(found.user);
    },
    async refresh(token: string) {
      const t = await store.consumeRefresh(sha(token));
      const user = t && t.expiresAt > now() ? await users.findById(t.userId) : null;
      if (!user?.isActive || !user.emailVerified) throw new CommerceError("INVALID_REFRESH");
      return session(user);
    },
    async logout(token: string) { await store.consumeRefresh(sha(token)); return { ok: true }; },
    async consumeRateLimit(key: string, max: number, windowMs: number) {
      return store.consumeRateLimit(key, max, windowMs, now());
    },
    async updateProfile(id: string, patch: Patch) {
      return await store.update(id, patch) ?? (() => { throw new CommerceError("FORBIDDEN"); })();
    },
  };
}
