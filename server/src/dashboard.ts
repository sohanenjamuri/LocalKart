import { chat } from "./chat.js";
import { Ledger, ReturnCase } from "./operationsModels.js";
import { Router } from "express";
import { z } from "zod";
import { protect, role } from "./auth.js";
import { User } from "./models.js";
import { Order, Address, status } from "./orderModels.js";
import { Category, Listing, Shop } from "./marketModels.js";
import { Review, Offer, Basket } from "./shopping.js";
import { check, id } from "./quote.js";
import { Message, notifyAdmins, notify } from "./notifications.js";
export const dashboard = Router();
dashboard.use(protect);
dashboard.use("/chat", chat);
dashboard.get("/notifications", async (_req, res) => {
  const recipient = res.locals.user.id;
  res.json({
    unread: await Message.countDocuments({ recipient, read: false }),
    messages: await Message.find({ recipient }).sort("-createdAt").limit(100),
  });
});
dashboard.patch("/notifications/:id/read", async (req, res) => {
  const recipient = res.locals.user.id;
  await Message.updateMany(
    {
      recipient,
      ...(req.params.id === "all" ? {} : { _id: id.parse(req.params.id) }),
    },
    { read: true },
  );
  res.json({ ok: true });
});
dashboard.get("/account/summary", role("customer"), async (_req, res) => {
  const customer = res.locals.user.id;
  const orders = await Order.find({ customer }).sort("-createdAt");
  const saved = await Basket.findOne({ customer });
  const reviews = await Review.find({ customer })
    .select("-reportedBy")
    .sort("-updatedAt");
  const addresses = await Address.find({ customer });
  res.json({
    addresses,
    reviews,
    saved: saved?.saved.length || 0,
    orders: orders.map((o) => ({
      id: o.id,
      createdAt: o.createdAt,
      status: status(o),
      payment: o.paymentStatus,
      total: o.total,
      refunded: o.refunded,
      parts: o.parts.map((p) => ({
        name: p.name,
        status: p.status,
        items: p.items,
      })),
    })),
  });
});
dashboard.get(["/admin/analytics", "/vendor/analytics"], async (req, res) => {
  const admin = req.path.startsWith("/admin");
  const user = res.locals.user;
  check(user.role === (admin ? "admin" : "vendor"), "Access denied.", 403);
  const vendor = admin ? null : user.id;
  const days = z.enum(["7", "30", "90"]).optional().parse(req.query.days);
  const start = new Date();
  start.setUTCHours(0, 0, 0, 0);
  if (days) start.setUTCDate(start.getUTCDate() - Number(days) + 1);
  const orders = await Order.find({
    paidAt: days ? { $gte: start } : { $exists: true },
    ...(vendor ? { "parts.vendor": vendor } : {}),
  }).sort("paidAt");
  const parts = orders.flatMap((o) =>
    o.parts
      .filter((p) => !vendor || p.vendor === vendor)
      .map((p) => ({ part: p, date: o.paidAt!.toISOString(), order: o.id })),
  );
  const settled = new Set(
    await Ledger.distinct("part", {
      status: "Settled",
      ...(vendor ? { vendor } : {}),
    }),
  );
  const active = parts.filter((r) => !r.part.reversed);
  const products = await Listing.find({
    status: { $ne: "archived" },
    ...(vendor ? { vendor } : {}),
  }).select("stock threshold reserved sku");
  const low = products.filter(
    (p) => p.stock! - p.reserved <= (p.threshold ?? 0),
  );
  const shops = await Shop.find(vendor ? { vendor } : {}).select("status");
  const categories = await Category.find();
  const sales = new Map<string, number>(),
    best = new Map<string, number>(),
    stores = new Map<string, number>(),
    groups = new Map<string, number>();
  const add = (map: Map<string, number>, name: string, value: number) =>
    map.set(name, (map.get(name) || 0) + value);
  const rank = (map: Map<string, number>) =>
    Array.from(map, ([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 8);
  let gmv = 0,
    revenue = 0,
    discount = 0,
    commission = 0,
    delivery = 0;
  for (const { part: p, date } of active) {
    const returned = p.items.reduce((n, i) => n + i.unit * i.returned, 0);
    gmv += p.subtotal - returned;
    discount += p.discount - returned + p.returnedAmount - p.returnedDelivery;
    commission += p.commission - p.returnedCommission;
    delivery += p.delivery - p.returnedDelivery;
    revenue += p.total - p.returnedAmount;
    add(sales, date.slice(0, 10), p.total - p.returnedAmount);
    add(stores, p.name, p.total - p.returnedAmount);
    for (const line of p.items) {
      add(
        best,
        line.name + " " + (line.variant || ""),
        line.quantity - line.returned,
      );
      add(
        groups,
        categories.find((c) => c.id === line.category)?.name ||
          "Earlier listings",
        line.amount - line.unit * line.returned,
      );
    }
  }
  const refunds =
    active.reduce((n, r) => n + r.part.returnedAmount, 0) +
    parts
      .filter((r) => r.part.refundStatus === "Refunded")
      .reduce((n, r) => n + r.part.total, 0);
  const completed = active.filter((r) => r.part.status === "Completed");
  const growth = admin
    ? await User.aggregate([
        {
          $group: {
            _id: { $dateToString: { format: "%Y-%m", date: "$createdAt" } },
            count: { $sum: 1 },
          },
        },
        { $sort: { _id: -1 } },
        { $limit: 12 },
      ])
    : [];
  res.json({
    admin,
    users: admin ? await User.countDocuments() : undefined,
    shops: shops.length,
    approved: shops.filter((s) => s.status === "approved").length,
    pending: shops.filter((s) => s.status === "pending").length,
    orders: orders.length,
    completed: completed.length,
    cancelled: parts.length - active.length,
    open: active.length - completed.length,
    products: products.length,
    low: low.map((p) => ({ sku: p.sku, left: p.stock! - p.reserved })),
    gmv,
    discount,
    commission,
    revenue,
    delivery,
    refunds,
    net: revenue - commission,
    unsettled: completed
      .filter((r) => !settled.has(String(r.part._id)))
      .reduce(
        (n, r) =>
          n +
          r.part.earnings -
          r.part.returnedAmount +
          r.part.returnedCommission,
        0,
      ),
    average: active.length
      ? Math.round(revenue / new Set(active.map((r) => r.order)).size)
      : 0,
    refundsPending:
      (await ReturnCase.countDocuments({
        status: { $in: ["Refund pending", "Refund failed"] },
        ...(vendor ? { vendor } : {}),
      })) + parts.filter((r) => r.part.refundStatus === "Pending").length,
    flagged: admin
      ? await Order.countDocuments({ review: { $exists: true } })
      : undefined,
    trend: Array.from(sales, ([day, value]) => ({ day, value })),
    best: rank(best),
    stores: rank(stores),
    categories: rank(groups),
    growth: growth.reverse(),
    rows: parts.map(({ part: p, date, order }) => ({
      date,
      order,
      store: p.name,
      status: p.status,
      subtotal: p.subtotal,
      discount: p.discount,
      delivery: p.delivery,
      commission: p.reversed ? 0 : p.commission - p.returnedCommission,
      net: p.reversed
        ? 0
        : p.earnings - p.returnedAmount + p.returnedCommission,
      refunded: p.refundStatus === "Refunded" ? p.total : p.returnedAmount,
      refund: p.refundStatus || "",
    })),
  });
});
const stars = z.number().int().min(1).max(5);
const review = z.object({
  rating: stars,
  vendorRating: stars,
  body: z.string().trim().min(2).max(1500),
});
dashboard.post("/reviews", role("customer"), async (req, res) => {
  const user = res.locals.user;
  check(user.verified, "Verify your email before reviewing.", 403);
  const { order, listing, ...fields } = review
    .extend({ order: id, listing: id })
    .parse(req.body);
  const purchase = await Order.findOne({
    _id: order,
    customer: user.id,
    paidAt: { $exists: true },
  });
  const p = purchase?.parts.find(
    (p) => p.status === "Completed" && p.items.some((i) => i.item === listing),
  );
  check(p, "Only completed purchases can be reviewed.", 403);
  try {
    const result = await Review.create({
      ...fields,
      listing,
      order,
      customer: user.id,
      vendor: p.vendor,
      author: user.name.split(" ")[0],
    });
    await notify(
      p.vendor,
      "New review · " + fields.rating + "/5",
      "/vendor/reviews",
    );
    res.status(201).json(result);
  } catch (e) {
    if ((e as { code: number }).code === 11000)
      check(false, "You have already reviewed this item.");
    throw e;
  }
});
dashboard.patch("/reviews/:id", role("customer"), async (req, res) => {
  check(res.locals.user.verified, "Verify your email first.", 403);
  const result = await Review.findOneAndUpdate(
    {
      _id: id.parse(req.params.id),
      customer: res.locals.user.id,
      hidden: { $ne: true },
    },
    review.parse(req.body),
  );
  check(result, "Review unavailable.", 404);
  res.json({ ok: true });
});
dashboard.delete("/reviews/:id", role("customer"), async (req, res) => {
  await Review.deleteOne({
    _id: id.parse(req.params.id),
    customer: res.locals.user.id,
  });
  res.json({ ok: true });
});
dashboard.post("/reviews/:id/report", async (req, res) => {
  const result = await Review.updateOne(
    { _id: id.parse(req.params.id), hidden: { $ne: true } },
    { $addToSet: { reportedBy: res.locals.user.id } },
  );
  if (result.modifiedCount)
    await notifyAdmins("A review was reported", "/admin/reviews");
  res.json({ ok: true });
});
dashboard.get("/admin/reviews", role("admin"), async (_req, res) =>
  res.json(await Review.find().sort("-updatedAt")),
);
dashboard.patch("/admin/reviews/:id", role("admin"), async (req, res) => {
  await Review.updateOne(
    { _id: id.parse(req.params.id) },
    { hidden: z.boolean().parse(req.body.hidden), reportedBy: [] },
  );
  res.json({ ok: true });
});
const accountFields = "name role email phone verified suspended createdAt";
dashboard.get("/admin/people", role("admin"), async (req, res) => {
  const kind = z
    .enum(["customer", "vendor", "all"])
    .parse(req.query.role ?? "all");
  const people = await User.find({
    role: kind === "all" ? { $in: ["customer", "vendor"] } : kind,
  })
    .select(accountFields)
    .sort("-createdAt")
    .lean();
  const counts = await Order.aggregate<{ _id: string; count: number }>([
    { $group: { _id: "$customer", count: { $sum: 1 } } },
  ]);
  const byCustomer = new Map(counts.map((c) => [c._id, c.count]));
  res.json(
    people.map((p) => ({
      ...p,
      orderCount: byCustomer.get(String(p._id)) ?? 0,
    })),
  );
});
dashboard.patch("/admin/people/:id", role("admin"), async (req, res) => {
  const fields = z
    .object({
      name: z.string().trim().min(2).max(60),
      phone: z.union([z.literal(""), z.string().regex(/^\+?[0-9]{7,15}$/)]),
    })
    .strict()
    .parse(req.body);
  const person = await User.findOneAndUpdate(
    { _id: id.parse(req.params.id), role: { $in: ["vendor", "customer"] } },
    { $set: fields },
    { returnDocument: "after" },
  ).select(accountFields);
  check(person, "Account not found.", 404);
  res.json(person);
});
dashboard.get(
  "/admin/customers/:id/orders",
  role("admin"),
  async (req, res) => {
    const customer = id.parse(req.params.id);
    check(
      await User.exists({ _id: customer, role: "customer" }),
      "Customer not found.",
      404,
    );
    const orders = await Order.find({ customer }).sort("-createdAt");
    res.json(
      orders.map((o) => ({
        id: o.id,
        createdAt: o.createdAt,
        status: status(o),
        paymentStatus: o.paymentStatus,
        paid: !!o.paidAt,
        total: o.total,
        discount: o.discount,
        delivery: o.delivery,
        refunded: o.refunded,
        parts: o.parts.map((p) => ({
          name: p.name,
          status: p.status,
          method: p.method,
          total: p.total,
          items: p.items.map((i) => ({
            name: i.name,
            variant: i.variant,
            quantity: i.quantity,
            amount: i.amount,
            returned: i.returned,
          })),
        })),
      })),
    );
  },
);
dashboard.get("/admin/customers", role("admin"), async (_req, res) => {
  const people = await User.find({ role: "customer" })
    .select(accountFields)
    .sort("name");
  const orders = await Order.find({
    customer: { $in: people.map((p) => p.id) },
  })
    .select("customer createdAt total paymentStatus")
    .sort("-createdAt");
  res.json(
    people.map((p) => ({
      ...p.toObject(),
      orders: orders.filter((o) => o.customer === p.id),
    })),
  );
});
dashboard.get(
  ["/admin/coupons", "/vendor/coupons", "/coupons"],
  async (req, res) => {
    const v = req.path === "/vendor/coupons";
    if (req.path !== "/coupons")
      check(
        res.locals.user.role === (v ? "vendor" : "admin"),
        "Access denied.",
        403,
      );
    const offers = await Offer.find(
      v
        ? { vendor: res.locals.user.id }
        : req.path === "/coupons"
          ? { disabled: { $ne: true }, expires: { $gt: new Date() } }
          : {},
    ).sort("-_id");
    res.json(offers);
  },
);
const amount = z.number().min(0).max(10000000).multipleOf(0.01);
dashboard.post(["/admin/coupons", "/vendor/coupons"], async (req, res) => {
  const v = req.path.startsWith("/vendor");
  check(
    res.locals.user.role === (v ? "vendor" : "admin"),
    "Access denied.",
    403,
  );
  const dto = z
    .object({
      code: z
        .string()
        .trim()
        .toUpperCase()
        .regex(/^[A-Z0-9_-]{3,25}$/),
      vendor: id.optional(),
      fixed: amount.positive().optional(),
      percent: z.number().positive().max(100).optional(),
      cap: amount.positive(),
      minimum: amount,
      expires: z.coerce.date().min(new Date()),
      limit: z.number().int().positive().max(1000000),
      perCustomer: z.number().int().positive().max(1000000),
    })
    .parse(req.body);
  check(
    !!dto.fixed !== !!dto.percent && dto.perCustomer <= dto.limit,
    "Check discount type and usage limits.",
    400,
  );
  if (v) dto.vendor = res.locals.user.id;
  if (dto.vendor)
    check(
      await Shop.exists({ vendor: dto.vendor, status: "approved" }),
      "Approved store required.",
      403,
    );
  check(
    !(await Offer.exists({ code: dto.code })),
    "Coupon code already exists.",
  );
  res.status(201).json(await Offer.create(dto));
});
dashboard.patch(
  ["/admin/coupons/:id", "/vendor/coupons/:id"],
  async (req, res) => {
    const v = req.path.startsWith("/vendor");
    check(
      res.locals.user.role === (v ? "vendor" : "admin"),
      "Access denied.",
      403,
    );
    const result = await Offer.updateOne(
      {
        _id: id.parse(req.params.id),
        ...(v ? { vendor: res.locals.user.id } : {}),
      },
      { disabled: true },
    );
    check(result.matchedCount, "Coupon unavailable.", 404);
    res.json({ ok: true });
  },
);
