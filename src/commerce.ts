
import { etaMinutes, isOpenAt, type Point } from "./delivery";
import { dishViolations, type Dish, type Profile, type Restaurant } from "./policies";
import { canTransition, CommerceError, placeOrder, previewOrder, type Cart, type Context, type Store } from "./orders";
import type { OrderBook, StoredOrder } from "./tracking";
import type { User } from "./auth";

export const DELIVERY_FEE = 40;
export type MenuDish = Dish & { name: string; spiceLevel: number; preparationTime: number };
export type Place = Restaurant & Point & { name: string; city: string; cuisine: string; rating: number };

export interface Repo {
  confirmations: Store;
  orders: OrderBook;
  restaurants(city: string): Promise<Place[]>;
  restaurant(id: string): Promise<Place | null>;
  dishes(restaurantIds: string[]): Promise<MenuDish[]>;
  dish(id: string): Promise<MenuDish | null>;
  cart(userId: string): Promise<Cart | null>;
  /** Writes only if the stored version equals expected (0 = no cart yet). */
  saveCart(cart: Cart, expected: number): Promise<boolean>;
}

export interface Filters {
  cuisine?: string;
  maxPrice?: number;
  maxEtaMinutes?: number;
  minSpice?: number;
  minRating?: number;
}

const fail = (code: string): never => {
  throw new CommerceError(code);
};

const same = (a: string, b: string) =>
  a.trim().toLowerCase() === b.trim().toLowerCase();

export const profileOf = (u: User): Profile => ({
  userId: u.id,
  diet: u.dietaryPreference,
  allergens: u.allergens,
  defaultBudget: u.defaultBudget,
});

export function commerce(repo: Repo, now: () => number = Date.now) {
  const open = (r: Place) => r.isOpen && isOpenAt(r.openHours, now());

  // Assumption: without a saved address, the user is at the centre of their city's restaurants.
  async function home(city: string) {
    const all = await repo.restaurants(city);
    const avg = (k: "lat" | "lng") =>
      all.reduce((s, r) => s + r[k], 0) / (all.length || 1);

    return { all, point: { lat: avg("lat"), lng: avg("lng") } };
  }

  const safe = (u: User, d: MenuDish) =>
    d.isAvailable && !dishViolations(profileOf(u), d).length;

  const view = (d: MenuDish, r: Place, to: Point) => ({
    id: d.id,
    name: d.name,
    price: d.price,
    spiceLevel: d.spiceLevel,
    etaMinutes: etaMinutes([d.preparationTime], r, to),
  });

  const matches = (f: Filters) => (d: ReturnType<typeof view>) =>
    d.price <= (f.maxPrice ?? Infinity) &&
    d.etaMinutes <= (f.maxEtaMinutes ?? Infinity) &&
    d.spiceLevel >= (f.minSpice ?? 0);

  // Enforce the saved user budget, including delivery fee, before saving a cart.
  async function assertBudget(
  u: User,
  restaurantId: string,
  items: Cart["items"],
  maxTotal?: number
) {
  const limit = Math.min(
    u.defaultBudget ?? Infinity,
    maxTotal ?? Infinity
  );

  if (!Number.isFinite(limit) || items.length === 0) return;

  const dishes = await repo.dishes([restaurantId]);

  const subtotal = items.reduce((sum, item) => {
    const dish = dishes.find(d => d.id === item.dishId);

    if (!dish || !dish.isAvailable) {
      return fail("DISH_UNAVAILABLE");
    }

    return sum + dish.price * item.quantity;
  }, 0);

  if (subtotal + DELIVERY_FEE > limit) {
    fail("OVER_BUDGET");
  }
}

  async function viewCart(u: User) {
    const cart = await repo.cart(u.id);

    const items = await Promise.all((cart?.items ?? []).map(async i => {
      const d = await repo.dish(i.dishId);
      const price = d?.price ?? 0;

      return {
        dishId: i.dishId,
        name: d?.name ?? "Unavailable",
        quantity: i.quantity,
        unitPrice: price,
        warnings: d ? dishViolations(profileOf(u), d) : ["DISH_UNAVAILABLE"],
      };
    }));

    const subtotal = items.reduce(
      (s, i) => s + i.unitPrice * i.quantity,
      0
    );

    const fees = items.length ? DELIVERY_FEE : 0;

    return {
      restaurantId: items.length ? cart!.restaurantId : null,
      items,
      subtotal,
      fees,
      total: subtotal + fees,
      version: cart?.version ?? 0,
      overBudget:
        u.defaultBudget !== undefined &&
        subtotal + fees > u.defaultBudget,
    };
  }

  async function context(u: User, maxTotal?: number) {
    const cart = await repo.cart(u.id);

    if (!cart?.items.length) return fail("EMPTY_CART");

    const r = await repo.restaurant(cart.restaurantId)
      ?? fail("RESTAURANT_NOT_FOUND");

    if (!same(r.city, u.city)) fail("NOT_SERVICEABLE");

    const dishes = await repo.dishes([r.id]);
    const { point } = await home(u.city);

    const prep = cart.items.map(
      i => dishes.find(d => d.id === i.dishId)?.preparationTime ?? 0
    );

    // A conversational limit may tighten the saved budget, never raise it.
    const limit = Math.min(
      maxTotal ?? Infinity,
      u.defaultBudget ?? Infinity
    );

    const ctx: Context = {
      profile: profileOf(u),
      cart,
      restaurant: r,
      dishes,
      fees: DELIVERY_FEE,
      budget: Number.isFinite(limit) ? limit : undefined,
    };

    return {
      ctx,
      dishes,
      eta: etaMinutes(prep, r, point),
    };
  }

  const status = (o: StoredOrder) => ({
    orderId: o.id!,
    status: o.status,
    total: o.total,
    etaMinutes: o.etaMinutes ?? null,
    history: o.history,
  });

  const mine = async (u: User, id?: string) =>
    await repo.orders.find(u.id, id) ?? fail("ORDER_NOT_FOUND");

  return {
    viewCart,

    async preview(u: User, maxTotal?: number) {
      const { ctx, dishes, eta } = await context(u, maxTotal);

      const p = await previewOrder(ctx, repo.confirmations, now());

      const items = p.items.map(i => ({
        ...i,
        name: dishes.find(d => d.id === i.dishId)!.name,
      }));

      return {
        ...p,
        items,
        fees: ctx.fees,
        etaMinutes: eta,
        deliverTo: `${u.city} (city centre)`,
      };
    },

    async place(
      u: User,
      confirmationId: string,
      highValueConfirmed: boolean
    ) {
      const { ctx, eta } = await context(u).catch(async e => {
        if (e instanceof CommerceError && e.code === "EMPTY_CART") {
          fail("INVALID_CONFIRMATION");
        }
        throw e;
      });

      const o = await placeOrder(
        ctx,
        repo.confirmations,
        confirmationId,
        {
          highValueConfirmed,
          now: now(),
          etaMinutes: eta,
        }
      );

      return status(await mine(u, o.id));
    },

    async orders(u: User) {
      return (await repo.orders.list(u.id, 20)).map(status);
    },

    async setQuantity(u: User, dishId: string, quantity: number) {
      if (!Number.isInteger(quantity) || quantity < 0 || quantity > 20) {
        fail("BAD_QUANTITY");
      }

      const cart = await repo.cart(u.id);

      if (!cart?.items.some(i => i.dishId === dishId)) {
        fail("ITEM_NOT_IN_CART");
      }

      const items = cart!.items
        .filter(i => i.dishId !== dishId)
        .concat(quantity ? [{ dishId, quantity }] : []);

      await assertBudget(u, cart!.restaurantId, items);

      if (!(await repo.saveCart(
        { ...cart!, items, version: cart!.version + 1 },
        cart!.version
      ))) {
        fail("CART_CONFLICT");
      }

      return viewCart(u);
    },

    async clearCart(u: User) {
      const cart = await repo.cart(u.id);

      if (
        cart?.items.length &&
        !(await repo.saveCart(
          { ...cart, items: [], version: cart.version + 1 },
          cart.version
        ))
      ) {
        fail("CART_CONFLICT");
      }

      return viewCart(u);
    },

    async track(u: User, orderId?: string) {
      return status(await mine(u, orderId));
    },

    async cancel(u: User, orderId: string) {
      const o = await mine(u, orderId);

      if (
        !canTransition(o.status, "CANCELLED") ||
        !(await repo.orders.transition(
          orderId,
          o.status,
          "CANCELLED",
          now()
        ))
      ) {
        fail("NOT_CANCELLABLE");
      }

      return status(await mine(u, orderId));
    },

    async search(u: User, f: Filters) {
      const { all, point } = await home(u.city);

      const list = all.filter(
        r =>
          open(r) &&
          (!f.cuisine || same(r.cuisine, f.cuisine)) &&
          r.rating >= (f.minRating ?? 0)
      );

      const dishes = await repo.dishes(list.map(r => r.id));

      return list.flatMap(r => {
        const hits = dishes
          .filter(d => d.restaurantId === r.id && safe(u, d))
          .map(d => view(d, r, point))
          .filter(matches(f))
          .filter(
            d =>
              u.defaultBudget === undefined ||
              d.price + DELIVERY_FEE <= u.defaultBudget
          );

        return hits.length
          ? [{
              id: r.id,
              name: r.name,
              cuisine: r.cuisine,
              rating: r.rating,
              matchingDishes: hits.length,
              etaMinutes: Math.min(...hits.map(h => h.etaMinutes)),
            }]
          : [];
      })
        .sort((a, b) => b.rating - a.rating)
        .slice(0, 10);
    },

    async menu(u: User, restaurantId: string, f: Filters) {
      const r = await repo.restaurant(restaurantId)
        ?? fail("RESTAURANT_NOT_FOUND");

      const { point } = await home(r.city);

      const dishes = (await repo.dishes([r.id]))
        .filter(d => safe(u, d))
        .map(d => view(d, r, point))
        .filter(matches(f))
        .filter(
          d =>
            u.defaultBudget === undefined ||
            d.price + DELIVERY_FEE <= u.defaultBudget
        );

      return {
        restaurantId: r.id,
        name: r.name,
        isOpen: open(r),
        deliversToYou: same(r.city, u.city),
        dishes,
      };
    },

    async addToCart(
  u: User,
  dishId: string,
  quantity: number,
  replace = false,
  maxTotal?: number
) {
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 20) {
        fail("BAD_QUANTITY");
      }

      const d = await repo.dish(dishId)
        ?? fail("DISH_NOT_FOUND");

      const r = await repo.restaurant(d.restaurantId)
        ?? fail("RESTAURANT_NOT_FOUND");

      if (!d.isAvailable) fail("DISH_UNAVAILABLE");
      if (!open(r)) fail("RESTAURANT_CLOSED");
      if (!same(r.city, u.city)) fail("NOT_SERVICEABLE");

      const [violation] = dishViolations(profileOf(u), d);
      if (violation) fail(violation);

      const stored = await repo.cart(u.id) ?? {
        userId: u.id,
        restaurantId: r.id,
        version: 0,
        items: [],
      };

      const cart = replace
        ? { ...stored, restaurantId: r.id, items: [] }
        : stored;

      if (cart.items.length && cart.restaurantId !== r.id) {
        fail("DIFFERENT_RESTAURANT");
      }

      const items = cart.items.map(i => ({ ...i }));
      const line = items.find(i => i.dishId === dishId);

      if (line) {
        line.quantity += quantity;
      } else {
        items.push({ dishId, quantity });
      }

      if (items.some(i => i.quantity > 20)) {
        fail("BAD_QUANTITY");
      }

     await assertBudget(u, r.id, items, maxTotal);

      if (!(await repo.saveCart(
        {
          userId: u.id,
          restaurantId: r.id,
          items,
          version: cart.version + 1,
        },
        cart.version
      ))) {
        fail("CART_CONFLICT");
      }

      return viewCart(u);
    },
  };
}
