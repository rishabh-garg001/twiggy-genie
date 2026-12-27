import { Router } from "express";
import { z } from "zod";
import { authenticateUser, authorizeRoles, type Users } from "./auth";
import { canTransition, type OrderStatus } from "./orders";
import { CartModel, OrderModel, UserModel } from "./mongo";
import { Restaurant, Dish } from "./seed";

const restaurantSchema = z.object({
  id: z.string().trim().min(1),
  name: z.string().trim().min(1),
  city: z.string().trim().min(1),
  cuisine: z.string().trim().min(1),
  description: z.string(),
  lat: z.number(),
  lng: z.number(),
  rating: z.number().min(0).max(5),
  openHours: z.string().regex(/^\d\d:\d\d-\d\d:\d\d$/),
  isOpen: z.boolean(),
  priceBand: z.number().int().min(1).max(4),
});

const dishSchema = z.object({
  id: z.string().trim().min(1),
  restaurantId: z.string().trim().min(1),
  name: z.string().trim().min(1),
  diet: z.enum(["veg", "egg", "nonveg"]),
  isJainFriendly: z.boolean(),
  spiceLevel: z.number().int().min(0).max(5),
  allergens: z.array(z.string()),
  price: z.number().positive(),
  preparationTime: z.number().positive(),
  rating: z.number().min(0).max(5),
  isAvailable: z.boolean(),
});

const statusSchema = z.enum([
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "CANCELLED",
]);

const idSchema = z.string().trim().min(1);

export function adminRoutes(users: Users, secret: string) {
  const router = Router();

  router.use(authenticateUser(users, secret));
  router.use(authorizeRoles("ADMIN", "SUPER_ADMIN"));

  // Dashboard statistics
  router.get("/dashboard", async (_req, res) => {
    const [usersCount, restaurantsCount, dishesCount, ordersCount, revenue] =
      await Promise.all([
        UserModel.countDocuments(),
        Restaurant.countDocuments(),
        Dish.countDocuments(),
        OrderModel.countDocuments(),
        OrderModel.aggregate([
          { $match: { status: { $ne: "CANCELLED" } } },
          { $group: { _id: null, total: { $sum: "$total" } } },
        ]),
      ]);

    res.json({
      users: usersCount,
      restaurants: restaurantsCount,
      dishes: dishesCount,
      orders: ordersCount,
      revenue: revenue[0]?.total ?? 0,
    });
  });

  // Restaurant management
  router.get("/restaurants", async (_req, res) => {
    const restaurants = await Restaurant.find().sort({ name: 1 }).lean();
    res.json(restaurants);
  });

  router.post("/restaurants", async (req, res) => {
    const parsed = restaurantSchema.safeParse(req.body);
    if (!parsed.success) return void res.status(400).json({ error: "INVALID_REQUEST" });

    const r = parsed.data;
    if (await Restaurant.exists({ _id: r.id })) {
      return void res.status(409).json({ error: "RESTAURANT_EXISTS" });
    }

    const created = await Restaurant.create({
      _id: r.id,
      name: r.name,
      city: r.city,
      cuisine: r.cuisine,
      description: r.description,
      location: { lat: r.lat, lng: r.lng },
      rating: r.rating,
      openHours: r.openHours,
      isOpen: r.isOpen,
      priceBand: r.priceBand,
    });

    res.status(201).json(created);
  });

  router.patch("/restaurants/:id", async (req, res) => {
    const parsed = restaurantSchema.omit({ id: true }).partial().safeParse(req.body);
    if (!parsed.success) return void res.status(400).json({ error: "INVALID_REQUEST" });

    const update: Record<string, unknown> = { ...parsed.data };
    if (parsed.data.lat !== undefined || parsed.data.lng !== undefined) {
      const existing = await Restaurant.findById(req.params.id).lean();
      if (!existing) return void res.status(404).json({ error: "RESTAURANT_NOT_FOUND" });

      update.location = {
  lat: parsed.data.lat ?? existing.location?.lat ?? 0,
  lng: parsed.data.lng ?? existing.location?.lng ?? 0,
};
      delete update.lat;
      delete update.lng;
    }

    const updated = await Restaurant.findByIdAndUpdate(
      req.params.id,
      { $set: update },
      { new: true, runValidators: true },
    ).lean();

    if (!updated) return void res.status(404).json({ error: "RESTAURANT_NOT_FOUND" });
    res.json(updated);
  });

  router.delete("/restaurants/:id", async (req, res) => {
    const id = idSchema.safeParse(req.params.id);
    if (!id.success) return void res.status(400).json({ error: "INVALID_REQUEST" });

    const [hasDishes, hasOrders, hasCarts] = await Promise.all([
      Dish.exists({ restaurantId: id.data }),
      OrderModel.exists({ restaurantId: id.data }),
      CartModel.exists({ restaurantId: id.data }),
    ]);

    if (hasDishes || hasOrders || hasCarts) {
      return void res.status(409).json({ error: "RESTAURANT_IN_USE" });
    }

    const deleted = await Restaurant.findByIdAndDelete(id.data);
    if (!deleted) return void res.status(404).json({ error: "RESTAURANT_NOT_FOUND" });

    res.json({ success: true });
  });

  // Dish management
  router.get("/dishes", async (req, res) => {
    const filter = req.query.restaurantId
      ? { restaurantId: String(req.query.restaurantId) }
      : {};

    const dishes = await Dish.find(filter).sort({ name: 1 }).lean();
    res.json(dishes);
  });

  router.post("/dishes", async (req, res) => {
    const parsed = dishSchema.safeParse(req.body);
    if (!parsed.success) return void res.status(400).json({ error: "INVALID_REQUEST" });

    const d = parsed.data;
    if (!(await Restaurant.exists({ _id: d.restaurantId }))) {
      return void res.status(404).json({ error: "RESTAURANT_NOT_FOUND" });
    }
    if (await Dish.exists({ _id: d.id })) {
      return void res.status(409).json({ error: "DISH_EXISTS" });
    }

    const created = await Dish.create({
      _id: d.id,
      restaurantId: d.restaurantId,
      name: d.name,
      diet: d.diet,
      isJainFriendly: d.isJainFriendly,
      spiceLevel: d.spiceLevel,
      allergens: d.allergens,
      price: d.price,
      preparationTime: d.preparationTime,
      rating: d.rating,
      isAvailable: d.isAvailable,
    });

    res.status(201).json(created);
  });

  router.patch("/dishes/:id", async (req, res) => {
    const parsed = dishSchema.omit({ id: true }).partial().safeParse(req.body);
    if (!parsed.success) return void res.status(400).json({ error: "INVALID_REQUEST" });

    if (parsed.data.restaurantId &&
        !(await Restaurant.exists({ _id: parsed.data.restaurantId }))) {
      return void res.status(404).json({ error: "RESTAURANT_NOT_FOUND" });
    }

    const updated = await Dish.findByIdAndUpdate(
      req.params.id,
      { $set: parsed.data },
      { new: true, runValidators: true },
    ).lean();

    if (!updated) return void res.status(404).json({ error: "DISH_NOT_FOUND" });
    res.json(updated);
  });

  router.delete("/dishes/:id", async (req, res) => {
    const deleted = await Dish.findByIdAndDelete(req.params.id);
    if (!deleted) return void res.status(404).json({ error: "DISH_NOT_FOUND" });

    res.json({ success: true });
  });

  // Order management
  router.get("/orders", async (_req, res) => {
    const orders = await OrderModel.find().sort({ createdAt: -1 }).limit(200).lean();
    res.json(orders);
  });

  router.patch("/orders/:id/status", async (req, res) => {
    const parsed = statusSchema.safeParse(req.body.status);
    if (!parsed.success) return void res.status(400).json({ error: "INVALID_REQUEST" });

    const order = await OrderModel.findById(req.params.id).lean();
    if (!order) return void res.status(404).json({ error: "ORDER_NOT_FOUND" });

    const nextStatus = parsed.data as OrderStatus;
    if (!canTransition(order.status as OrderStatus, nextStatus)) {
      return void res.status(409).json({ error: "INVALID_STATUS_TRANSITION" });
    }

    const now = Date.now();
    const result = await OrderModel.updateOne(
      { _id: req.params.id, status: order.status },
      {
        $set: { status: nextStatus, changedAt: now },
        $push: { history: { status: nextStatus, at: now } },
      },
    );

    if (!result.modifiedCount) {
      return void res.status(409).json({ error: "ORDER_STATUS_CHANGED" });
    }

    res.json({ success: true, status: nextStatus });
  });

  // User management
  router.get("/users", async (_req, res) => {
    const list = await UserModel.find()
      .select("name email phone role isActive city createdAt")
      .sort({ createdAt: -1 })
      .limit(200)
      .lean();

    res.json(list);
  });

  // Only SUPER_ADMIN can change roles or account activation
  router.patch(
    "/users/:id/role",
    authorizeRoles("SUPER_ADMIN"),
    async (req, res) => {
      const parsed = z.object({
        role: z.enum(["USER", "ADMIN", "SUPER_ADMIN"]),
      }).safeParse(req.body);

      if (!parsed.success) return void res.status(400).json({ error: "INVALID_REQUEST" });

      const currentUser = res.locals.user as { id: string };
      if (currentUser.id === req.params.id) {
        return void res.status(409).json({ error: "CANNOT_CHANGE_OWN_ROLE" });
      }

      const updated = await UserModel.findByIdAndUpdate(
        req.params.id,
        { $set: { role: parsed.data.role } },
        { new: true },
      ).select("name email role isActive").lean();

      if (!updated) return void res.status(404).json({ error: "USER_NOT_FOUND" });
      res.json(updated);
    },
  );

  router.patch(
    "/users/:id/active",
    authorizeRoles("SUPER_ADMIN"),
    async (req, res) => {
      const parsed = z.object({ isActive: z.boolean() }).safeParse(req.body);
      if (!parsed.success) return void res.status(400).json({ error: "INVALID_REQUEST" });

      const currentUser = res.locals.user as { id: string };
      if (currentUser.id === req.params.id && !parsed.data.isActive) {
        return void res.status(409).json({ error: "CANNOT_DEACTIVATE_SELF" });
      }

      const updated = await UserModel.findByIdAndUpdate(
        req.params.id,
        { $set: { isActive: parsed.data.isActive } },
        { new: true },
      ).select("name email role isActive").lean();

      if (!updated) return void res.status(404).json({ error: "USER_NOT_FOUND" });
      res.json(updated);
    },
  );

  return router;
}