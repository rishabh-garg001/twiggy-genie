import request from "supertest";
import { describe, it, expect } from "vitest";
import { createApp } from "../src/app";
import type { User, Users } from "../src/auth";

const db = new Map<string, User>();
const users: Users = {
  async create(u) { const user = { ...u, id: String(db.size + 1) }; db.set(user.id, user); return user; },
  async findById(id) { return db.get(id) ?? null; },
};
const app = createApp(users, "x".repeat(32));
const body = { diet: "veg", allergens: ["peanuts"], city: "Bengaluru", budget: 500 };
const me = (t: string) => request(app).get("/api/v1/auth/me").set("Authorization", `Bearer ${t}`);

describe("eval token", () => {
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
});
