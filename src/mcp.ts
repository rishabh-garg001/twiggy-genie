import express from "express";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import { authenticateUser, type User, type Users } from "./auth";
import { commerce, type Repo } from "./commerce";
import { CommerceError } from "./orders";

const filters = { cuisine: z.string().optional(), max_price: z.number().positive().optional(),
  max_eta_minutes: z.number().positive().optional(), min_spice: z.number().int().min(0).max(5).optional(),
  min_rating: z.number().min(0).max(5).optional() };
type Args = { cuisine?: string; max_price?: number; max_eta_minutes?: number; min_spice?: number; min_rating?: number };
const toFilters = (a: Args) => ({ cuisine: a.cuisine, maxPrice: a.max_price, maxEtaMinutes: a.max_eta_minutes,
  minSpice: a.min_spice, minRating: a.min_rating });

const dish = z.object({ id: z.string(), name: z.string(), price: z.number(), spiceLevel: z.number(), etaMinutes: z.number() });
const cart = { restaurantId: z.string().nullable(), subtotal: z.number(), fees: z.number(), total: z.number(),
  version: z.number(), overBudget: z.boolean(), items: z.array(z.object({ dishId: z.string(), name: z.string(),
  quantity: z.number(), unitPrice: z.number(), warnings: z.array(z.string()) })) };

async function reply(work: Promise<object>) {
  try {
    const data = await work as Record<string, unknown>;
    return { content: [{ type: "text" as const, text: JSON.stringify(data) }], structuredContent: data };
  } catch (e) {
    if (!(e instanceof CommerceError)) console.error(e);
    const code = e instanceof CommerceError ? e.code : "INTERNAL_ERROR";
    return { content: [{ type: "text" as const, text: code }], isError: true };
  }
}

/** One server per request: the user is bound here and is never a tool argument. */
function build(u: User, shop: ReturnType<typeof commerce>) {
  const s = new McpServer({ name: "twiggy-genie", version: "0.1.0" });
  s.registerTool("search_restaurants", { description: "Find open restaurants in the user's city with dishes safe for their profile.",
    inputSchema: filters, outputSchema: { restaurants: z.array(z.object({ id: z.string(), name: z.string(), cuisine: z.string(),
      rating: z.number(), matchingDishes: z.number(), etaMinutes: z.number() })) } },
    a => reply(shop.search(u, toFilters(a)).then(restaurants => ({ restaurants }))));
  s.registerTool("get_menu", { description: "Menu of one restaurant, limited to dishes safe for the user.",
    inputSchema: { restaurant_id: z.string(), ...filters },
    outputSchema: { restaurantId: z.string(), name: z.string(), isOpen: z.boolean(), deliversToYou: z.boolean(), dishes: z.array(dish) } },
    a => reply(shop.menu(u, a.restaurant_id, toFilters(a))));
 s.registerTool("add_to_cart", {
  description: "Add a dish to the user's cart. Always pass max_total when the user has specified a budget. The limit includes delivery fees. The server enforces the lower of max_total and the user's saved budget.",
  inputSchema: {
    dish_id: z.string(),
    quantity: z.number().int().min(1).max(20).default(1),
    replace_cart: z.boolean().default(false)
      .describe("Empty the cart first. Ask the user before using."),
    max_total: z.number().positive().optional()
      .describe("Maximum total spending including delivery fee."),
  },
  outputSchema: cart,
}, a => reply(
  shop.addToCart(u, a.dish_id, a.quantity, a.replace_cart, a.max_total)
));
  s.registerTool("view_cart", { description: "Show the user's cart and total.", inputSchema: {}, outputSchema: cart },
    () => reply(shop.viewCart(u)));
  const order = { orderId: z.string(), status: z.string(), total: z.number(), etaMinutes: z.number().nullable(),
    history: z.array(z.object({ status: z.string(), at: z.number() })) };
  s.registerTool("preview_order", { description: "Validate the cart and get a confirmation_id. Show the whole preview to the user and wait for an explicit yes.",
    inputSchema: { max_total: z.number().positive().optional() },
    outputSchema: { confirmationId: z.string(), total: z.number(), fees: z.number(), etaMinutes: z.number(), deliverTo: z.string(),
      needsHighValueConfirmation: z.boolean(), items: z.array(z.object({ dishId: z.string(), name: z.string(),
        quantity: z.number(), unitPrice: z.number() })) } },
    a => reply(shop.preview(u, a.max_total)));
  s.registerTool("place_order", { description: "Place the order ONLY after the user explicitly confirmed the preview. Above Rs 2000 ask a second time.",
    inputSchema: { confirmation_id: z.string(), confirm_high_value: z.boolean().default(false) }, outputSchema: order },
    a => reply(shop.place(u, a.confirmation_id, a.confirm_high_value)));
  s.registerTool("track_order", { description: "Status of an order; the latest if no id.",
    inputSchema: { order_id: z.string().optional() }, outputSchema: order }, a => reply(shop.track(u, a.order_id)));
  s.registerTool("cancel_order", { description: "Cancel an order that is not yet being prepared.",
    inputSchema: { order_id: z.string() }, outputSchema: order }, a => reply(shop.cancel(u, a.order_id)));
  return s;
}

export function createMcpApp(users: Users, repo: Repo, secret: string, now?: () => number) {
  const app = express();
  const shop = commerce(repo, now);
  app.post("/mcp", authenticateUser(users, secret), express.json({ limit: "50kb" }), async (req, res, next) => {
    try {
      const server = build(res.locals.user as User, shop);
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
      res.on("close", () => { void server.close(); });
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (e) { next(e); }
  });
  app.all("/mcp", (_req, res) => { res.status(405).set("Allow", "POST").end(); });
  return app;
}
