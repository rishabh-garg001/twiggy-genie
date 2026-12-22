import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { it, expect } from "vitest";
import { issueEvalToken, type User, type Users } from "../src/auth";
import type { MenuDish, Place, Repo } from "../src/commerce";
import { advanceOrders, type StoredOrder } from "../src/tracking";
import type { Confirmation } from "../src/orders";
import { createMcpApp } from "../src/mcp";
import type { Cart } from "../src/orders";
import { loadDataset } from "../src/seed";

import { repo, users } from "./fakes";

it("serves eight tools with per-user carts and guardrails", async () => {
  const secret = "x".repeat(32);
  const server = createMcpApp(users, repo, secret, () => Date.parse("2026-01-01T12:00:00+05:30")).listen(0);
  const url = new URL(`http://127.0.0.1:${(server.address() as { port: number }).port}/mcp`);
  const connect = async (diet: "veg" | "nonveg") => {
    const token = await issueEvalToken({ diet, allergens: [], city: "Bengaluru" }, users, secret);
    const c = new Client({ name: "t", version: "1" });
    await c.connect(new StreamableHTTPClientTransport(url, { requestInit: { headers: { Authorization: `Bearer ${token}` } } }));
    return c;
  };
  const a = await connect("veg"), b = await connect("nonveg");
  const call = (c: Client, name: string, args = {}) => c.callTool({ name, arguments: args }) as Promise<any>;
  expect((await a.listTools()).tools.map(t => t.name)).toEqual(["search_restaurants", "get_menu", "add_to_cart", "view_cart",
    "preview_order", "place_order", "track_order", "cancel_order"]);
  expect((await call(a, "search_restaurants", { max_price: 300 })).structuredContent.restaurants.length).toBeGreaterThan(0);
  expect((await call(a, "get_menu", { restaurant_id: "R001" })).structuredContent.dishes.map((d: any) => d.id)).not.toContain("D0002");
  expect((await call(a, "add_to_cart", { dish_id: "D0002" })).content[0].text).toBe("NOT_VEG");
  expect((await call(a, "add_to_cart", { dish_id: "D0001", quantity: 2 })).structuredContent.total).toBe(726);
  expect((await call(b, "view_cart")).structuredContent.items).toEqual([]);
  expect((await fetch(url, { method: "POST" })).status).toBe(401);
  const p = (await call(a, "preview_order")).structuredContent;
  expect(p.total).toBe(726);
  expect((await call(b, "place_order", { confirmation_id: p.confirmationId })).isError).toBe(true);
  const placed = (await call(a, "place_order", { confirmation_id: p.confirmationId })).structuredContent;
  expect(placed.status).toBe("PLACED");
  expect((await call(a, "place_order", { confirmation_id: p.confirmationId })).isError).toBe(true);
  expect((await call(b, "track_order", { order_id: placed.orderId })).content[0].text).toBe("ORDER_NOT_FOUND");
  await advanceOrders(repo.orders, 0);
  expect((await call(a, "track_order")).structuredContent.status).toBe("ACCEPTED");
  expect((await call(a, "cancel_order", { order_id: placed.orderId })).structuredContent.status).toBe("CANCELLED");
  server.close();
});
