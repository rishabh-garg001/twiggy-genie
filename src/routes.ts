import { Router, type Request, type RequestHandler, type Response } from "express";
import { z } from "zod";
import { accounts, loginBody, profilePatch, registerBody, tokenBody } from "./accounts";
import { authenticateUser, type User, type Users } from "./auth";
import type { commerce } from "./commerce";
import { CommerceError } from "./orders";

const parse = <S extends z.ZodType>(
  schema: S,
  data: unknown
): z.output<S> => {
  const p = schema.safeParse(data);

  if (!p.success) {
    throw new CommerceError("INVALID_REQUEST");
  }

  return p.data;
};
const num = z.coerce.number();
const filters = z.object({ cuisine: z.string().optional(), max_price: num.optional(), max_eta_minutes: num.optional(),
  min_spice: num.optional(), min_rating: num.optional() });
const toFilters = (q: unknown) => { const f = parse(filters, q);
  return { cuisine: f.cuisine, maxPrice: f.max_price, maxEtaMinutes: f.max_eta_minutes, minSpice: f.min_spice, minRating: f.min_rating }; };

/** Simple per-IP limit for sign-in routes. Per-process only; use Redis when running several copies. */
const hits = new Map<string, number[]>();
const limited: RequestHandler = (req, res, next) => {
  const t = Date.now(), k = req.ip ?? "?";
  const recent = (hits.get(k) ?? []).filter(x => t - x < 60_000).concat(t);
  hits.set(k, recent);
  if (recent.length > 10) return void res.status(429).json({ error: "RATE_LIMITED" });
  next();
};

export function apiRoutes(users: Users, secret: string, acc: ReturnType<typeof accounts>, shop: ReturnType<typeof commerce>) {
  const r = Router(), auth = authenticateUser(users, secret);
  const me = (res: Response) => res.locals.user as User;
  const wrap = (fn: (req: Request, res: Response) => Promise<unknown>): RequestHandler =>
    (req, res, next) => { fn(req, res).then(out => { res.json(out); }, next); };

  r.post("/auth/register", limited, wrap(req => acc.register(parse(registerBody, req.body))));
  r.post("/auth/login", limited, wrap(req => acc.login(parse(loginBody, req.body))));
  r.post("/auth/refresh", limited, wrap(req => acc.refresh(parse(tokenBody, req.body).refreshToken)));
  r.post("/auth/logout", wrap(req => acc.logout(parse(tokenBody, req.body).refreshToken)));
  r.get("/auth/me", auth, wrap(async (_req, res) => me(res)));
  r.get("/users/me", auth, wrap(async (_req, res) => me(res)));
  r.patch("/users/me", auth, wrap(async (req, res) => acc.updateProfile(me(res).id, parse(profilePatch, req.body))));

  r.get("/restaurants", auth, wrap(async (req, res) => ({ restaurants: await shop.search(me(res), toFilters(req.query)) })));
  r.get("/restaurants/:id/menu", auth, wrap((req, res) => shop.menu(me(res), String(req.params.id), toFilters(req.query))));

  const item = z.object({ dishId: z.string(), quantity: z.number().int().min(1).max(20).default(1), replaceCart: z.boolean().default(false) });
  r.get("/cart", auth, wrap((_req, res) => shop.viewCart(me(res))));
  r.post("/cart/items", auth, wrap((req, res) => { const b = parse(item, req.body);
    return shop.addToCart(me(res), b.dishId, b.quantity, b.replaceCart); }));
  r.patch("/cart/items/:id", auth, wrap((req, res) =>
    shop.setQuantity(me(res), String(req.params.id), parse(z.object({ quantity: z.number().int() }), req.body).quantity)));
  r.delete("/cart/items/:id", auth, wrap((req, res) => shop.setQuantity(me(res), String(req.params.id), 0)));
  r.delete("/cart", auth, wrap((_req, res) => shop.clearCart(me(res))));

  r.post("/orders/preview", auth, wrap((req, res) =>
    shop.preview(me(res), parse(z.object({ maxTotal: z.number().positive().optional() }), req.body).maxTotal)));
  r.post("/orders", auth, wrap((req, res) => { const b = parse(z.object({ confirmationId: z.string(), confirmHighValue: z.boolean().default(false) }), req.body);
    return shop.place(me(res), b.confirmationId, b.confirmHighValue); }));
  r.get("/orders", auth, wrap(async (_req, res) => ({ orders: await shop.orders(me(res)) })));
  r.get("/orders/:id", auth, wrap((req, res) => shop.track(me(res), String(req.params.id))));
  r.post("/orders/:id/cancel", auth, wrap((req, res) => shop.cancel(me(res), String(req.params.id))));
  return r;
}
