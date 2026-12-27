import request from "supertest";
import { it, expect } from "vitest";
import bcrypt from "bcryptjs";
import { accounts } from "../src/accounts";
import { createApp } from "../src/app";
import { commerce } from "../src/commerce";
import { accountStore, repo, users } from "./fakes";

const NOW = Date.parse("2026-01-01T12:00:00+05:30"), secret = "x".repeat(32);
let currentTime = NOW;
const sentOtps = new Map<string, string>();
const emailSender = { async sendVerificationEmail(to: string, otp: string) { sentOtps.set(to, otp); } };
const app = createApp(users, secret, {
  accounts: accounts(accountStore, users, secret, () => currentTime, emailSender),
  shop: commerce(repo, () => currentTime),
});
const body = (email: string) => ({ name: "A", email, password: "CorrectHorse1!", dietaryPreference: "veg", allergens: ["peanuts"], city: "Bengaluru" });
const as = (t: string) => ({ Authorization: `Bearer ${t}` });

it("runs signup to order, with per-user isolation", async () => {
  await accountStore.createWithPassword({
    name: "Admin", email: "admin@example.com", role: "SUPER_ADMIN", isActive: true, emailVerified: true,
    dietaryPreference: "veg", allergens: [], city: "Bengaluru",
  }, await bcrypt.hash("AdminPassword1!", 10));
  const admin = await request(app).post("/api/v1/auth/login").send({ email: "admin@example.com", password: "AdminPassword1!" });
  expect(admin.body.user).toMatchObject({ role: "SUPER_ADMIN", emailVerified: true });
  expect((await request(app).get("/api/v1/auth/me").set(as(admin.body.accessToken))).body.role).toBe("SUPER_ADMIN");

  expect((await request(app).post("/api/v1/auth/register").send({ ...body("a@x.com"), role: "ADMIN" })).status).toBe(400);
  const registration = await request(app).post("/api/v1/auth/register").send(body("a@x.com"));
  expect(registration.body).toEqual({ verificationRequired: true, email: "a@x.com" });
  expect(JSON.stringify(registration.body)).not.toContain(sentOtps.get("a@x.com"));
  expect((await request(app).post("/api/v1/auth/register").send(body("a@x.com"))).status).toBe(409);
  expect((await request(app).post("/api/v1/auth/login").send({ email: "a@x.com", password: "CorrectHorse1!" })).body.error).toBe("EMAIL_NOT_VERIFIED");
  const aOtp = sentOtps.get("a@x.com")!;
  const wrongOtp = aOtp === "000000" ? "000001" : "000000";
  expect((await request(app).post("/api/v1/auth/verify-email").send({ email: "a@x.com", otp: wrongOtp })).body.error).toBe("OTP_INVALID");
  expect((await request(app).post("/api/v1/auth/verify-email").send({ email: "a@x.com", otp: aOtp })).body).toEqual({ verified: true });

  const a = (await request(app).post("/api/v1/auth/login").send({ email: "A@x.com", password: "CorrectHorse1!" })).body;
  expect(a.user).toMatchObject({ role: "USER", emailVerified: true });
  expect((await request(app).post("/api/v1/auth/verify-email").send({ email: "a@x.com", otp: aOtp })).status).toBe(409);

  expect((await request(app).post("/api/v1/auth/login").send({ email: "a@x.com", password: "wrong" })).status).toBe(401);
  const registrationB = await request(app).post("/api/v1/auth/register").send(body("b@x.com"));
  expect(registrationB.status).toBe(200);
  expect((await request(app).post("/api/v1/auth/resend-verification").send({ email: "b@x.com" })).body.error).toBe("OTP_RESEND_COOLDOWN");
  currentTime += 60_001;
  expect((await request(app).post("/api/v1/auth/resend-verification").send({ email: "b@x.com" })).body).toEqual({ sent: true });
  const bOtp = sentOtps.get("b@x.com")!;

  const b = (await request(app).post("/api/v1/auth/verify-email").send({ email: "b@x.com", otp: bOtp })).body;
  expect(b).toEqual({ verified: true });
  const bSession = (await request(app).post("/api/v1/auth/login").send({ email: "b@x.com", password: "CorrectHorse1!" })).body;
  const add = (id: string) => request(app).post("/api/v1/cart/items").set(as(a.accessToken)).send({ dishId: id, quantity: 2 });
  expect((await add("D0002")).body.error).toBe("NOT_VEG");
  expect((await add("D0001")).body.total).toBe(726);
  expect((await request(app).get("/api/v1/cart").set(as(bSession.accessToken))).body.items).toEqual([]);
  const p = (await request(app).post("/api/v1/orders/preview").set(as(a.accessToken)).send({})).body;
  const order = (await request(app).post("/api/v1/orders").set(as(a.accessToken)).send({ confirmationId: p.confirmationId })).body;
  expect(order.status).toBe("PLACED");
  expect((await request(app).get("/api/v1/orders").set(as(a.accessToken))).body.orders).toHaveLength(1);
  expect((await request(app).get(`/api/v1/orders/${order.orderId}`).set(as(bSession.accessToken))).status).toBe(404);

  const r2 = (await request(app).post("/api/v1/auth/refresh").send({ refreshToken: a.refreshToken })).body;
  expect(r2.refreshToken).not.toBe(a.refreshToken);
  expect((await request(app).post("/api/v1/auth/refresh").send({ refreshToken: a.refreshToken })).status).toBe(401);
  expect((await request(app).patch("/api/v1/users/me").set(as(r2.accessToken)).send({ role: "ADMIN" })).status).toBe(400);
  expect((await request(app).patch("/api/v1/users/me").set(as(r2.accessToken)).send({ city: "Pune" })).body.city).toBe("Pune");

  expect((await request(app).post("/api/v1/auth/register").send(body("c@x.com"))).status).toBe(200);
  expect((await request(app).post("/api/v1/auth/register").send(body("d@x.com"))).status).toBe(429);
  const firstOtpC = sentOtps.get("c@x.com")!;
  currentTime += 5 * 60_000 + 1;
  expect((await request(app).post("/api/v1/auth/verify-email").send({ email: "c@x.com", otp: firstOtpC })).body.error).toBe("OTP_EXPIRED");
  currentTime += 60_000;
  expect((await request(app).post("/api/v1/auth/resend-verification").send({ email: "c@x.com" })).body).toEqual({ sent: true });
  expect((await request(app).post("/api/v1/auth/verify-email").send({ email: "c@x.com", otp: sentOtps.get("c@x.com") })).body).toEqual({ verified: true });
  expect((await request(app).post("/api/v1/auth/resend-verification").send({ email: "c@x.com" })).status).toBe(429);
});
