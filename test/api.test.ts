import request from "supertest";
import { it, expect } from "vitest";
import { accounts } from "../src/accounts";
import { createApp } from "../src/app";
import { commerce } from "../src/commerce";
import { accountStore, repo, users } from "./fakes";

const NOW = Date.parse("2026-01-01T12:00:00+05:30"), secret = "x".repeat(32);
const app = createApp(users, secret, { accounts: accounts(accountStore, users, secret, () => NOW), shop: commerce(repo, () => NOW) });
const body = (email: string) => ({ name: "A", email, password: "correct horse battery", dietaryPreference: "veg", allergens: ["peanuts"], city: "Bengaluru" });
const as = (t: string) => ({ Authorization: `Bearer ${t}` });

it("runs signup to order, with per-user isolation", async () => {
  expect((await request(app).post("/api/v1/auth/register").send({ ...body("a@x.com"), role: "ADMIN" })).status).toBe(400);
  const a = (await request(app).post("/api/v1/auth/register").send(body("a@x.com"))).body;
  expect(a.user.role).toBe("USER");
  expect((await request(app).post("/api/v1/auth/register").send(body("a@x.com"))).status).toBe(409);
  const b = (await request(app).post("/api/v1/auth/register").send(body("b@x.com"))).body;
  expect((await request(app).post("/api/v1/auth/login").send({ email: "a@x.com", password: "wrong" })).status).toBe(401);
  expect((await request(app).post("/api/v1/auth/login").send({ email: "A@x.com", password: "correct horse battery" })).status).toBe(200);

  const add = (id: string) => request(app).post("/api/v1/cart/items").set(as(a.accessToken)).send({ dishId: id, quantity: 2 });
  expect((await add("D0002")).body.error).toBe("NOT_VEG");
  expect((await add("D0001")).body.total).toBe(726);
  expect((await request(app).get("/api/v1/cart").set(as(b.accessToken))).body.items).toEqual([]);
  const p = (await request(app).post("/api/v1/orders/preview").set(as(a.accessToken)).send({})).body;
  const order = (await request(app).post("/api/v1/orders").set(as(a.accessToken)).send({ confirmationId: p.confirmationId })).body;
  expect(order.status).toBe("PLACED");
  expect((await request(app).get("/api/v1/orders").set(as(a.accessToken))).body.orders).toHaveLength(1);
  expect((await request(app).get(`/api/v1/orders/${order.orderId}`).set(as(b.accessToken))).status).toBe(404);

  const r2 = (await request(app).post("/api/v1/auth/refresh").send({ refreshToken: a.refreshToken })).body;
  expect(r2.refreshToken).not.toBe(a.refreshToken);
  expect((await request(app).post("/api/v1/auth/refresh").send({ refreshToken: a.refreshToken })).status).toBe(401);
  expect((await request(app).patch("/api/v1/users/me").set(as(r2.accessToken)).send({ role: "ADMIN" })).status).toBe(400);
  expect((await request(app).patch("/api/v1/users/me").set(as(r2.accessToken)).send({ city: "Pune" })).body.city).toBe("Pune");
});
