import request from "supertest";
import express from "express";
import { describe, it, expect } from "vitest";
import { createApp } from "../src/app";
import { authenticateUser, authorizeRoles, signAccessToken, type User, type Users } from "../src/auth";
import { loginBody, registerBody } from "../src/accounts";

const db = new Map<string, User>();
const users: Users = {
  async create(u) { const user = { ...u, id: String(db.size + 1) }; db.set(user.id, user); return user; },
  async findById(id) { return db.get(id) ?? null; },
};
const app = createApp(users, "x".repeat(32));
const secret = "x".repeat(32);
const body = { diet: "veg", allergens: ["peanuts"], city: "Bengaluru", budget: 500 };
const me = (t: string) => request(app).get("/api/v1/auth/me").set("Authorization", `Bearer ${t}`);

describe("eval token", () => {
  it("validates registration password complexity and login email format", () => {
    const registration = { name: "A", email: "a@example.com", password: "Weakpass", city: "Pune" };
    expect(registerBody.safeParse(registration).success).toBe(false);
    expect(registerBody.safeParse({ ...registration, password: "StrongPass1!" }).success).toBe(true);
    expect(loginBody.safeParse({ email: "not-an-email", password: "x" }).success).toBe(false);
  });

  it("creates a fresh USER each time and returns only a token", async () => {
    const a = await request(app).post("/api/eval/token").send({ ...body, role: "SUPER_ADMIN" });
    const b = await request(app).post("/api/eval/token").send(body);
    expect(Object.keys(a.body)).toEqual(["token"]);
    const [x, y] = [await me(a.body.token), await me(b.body.token)];
    expect(x.body).toMatchObject({ role: "USER", allergens: ["peanuts"], defaultBudget: 500 });
    expect(x.body.id).not.toBe(y.body.id);
  });
  it("rejects bad input, forged tokens and inactive users", async () => {
    expect((await request(app).post("/api/eval/token").send({ ...body, diet: "keto" })).status).toBe(400);
    expect((await me("forged")).status).toBe(401);
    const { token } = (await request(app).post("/api/eval/token").send(body)).body;
    [...db.values()].at(-1)!.isActive = false;
    expect((await me(token)).status).toBe(401);
  });

  it("keeps admin role checks behind verified JWT authentication", async () => {
    const admin = await users.create({
      name: "Admin", email: "admin@example.com", role: "ADMIN", isActive: true, emailVerified: true,
      dietaryPreference: "veg", allergens: [], city: "Bengaluru",
    });
    const customer = await users.create({
      name: "Customer", email: "customer@example.com", role: "USER", isActive: true, emailVerified: true,
      dietaryPreference: "veg", allergens: [], city: "Bengaluru",
    });
    const unverifiedAdmin = await users.create({
      name: "Unverified", email: "pending-admin@example.com", role: "ADMIN", isActive: true, emailVerified: false,
      dietaryPreference: "veg", allergens: [], city: "Bengaluru",
    });
    const guarded = express();
    guarded.get("/admin", authenticateUser(users, secret), authorizeRoles("ADMIN", "SUPER_ADMIN"), (_req, res) => res.sendStatus(204));
    const token = (id: string) => signAccessToken(id, secret, "15m");

    expect((await request(guarded).get("/admin").set("Authorization", `Bearer ${await token(admin.id)}`)).status).toBe(204);
    expect((await request(guarded).get("/admin").set("Authorization", `Bearer ${await token(customer.id)}`)).status).toBe(403);
    expect((await request(guarded).get("/admin").set("Authorization", `Bearer ${await token(unverifiedAdmin.id)}`)).status).toBe(401);
  });
});
