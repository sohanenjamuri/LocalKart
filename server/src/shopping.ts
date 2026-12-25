import { Router } from "express";
import { Schema, model } from "mongoose";
import { z } from "zod";
import { protect, role } from "./auth.js";
import { Shop, Listing, Catalog } from "./marketModels.js";
import { activeCategories } from "./cache.js";
import { User } from "./models.js";
import { Order } from "./orderModels.js";
import { discountFor } from "./discounts.js";
export { Offer } from "./discounts.js";
export const shopping = Router();
const text = { type: String, required: true } as const;
export const Review = model(
  "Review",
  new Schema(
    {
      listing: text,
      author: text,
      rating: { type: Number, required: true, min: 1, max: 5 },
      body: text,
      customer: String,
      order: String,
      vendor: String,
      vendorRating: Number,
      hidden: { type: Boolean, default: false },
      reportedBy: [String],
    },
    { timestamps: true },
  )
    .index({ listing: 1 })
    .index(
      { order: 1, listing: 1 },
      { unique: true, partialFilterExpression: { order: { $exists: true } } },
    ),
);
export const Basket = model(
  "Basket",
  new Schema(
    {
      customer: { ...text, unique: true },
      saved: [String],
      pickup: [String],
      lines: [
        { _id: false, item: text, quantity: { type: Number, required: true } },
      ],
      coupon: String,
    },
    { optimisticConcurrency: true },
  ),
);
const id = z.string().regex(/^[a-f0-9]{24}$/);
const position = z.tuple([
  z.number().min(-180).max(180),
  z.number().min(-90).max(90),
]);
function point(raw?: string) {
  if (!raw) return;
  return position.parse(raw.split(",").map(Number));
}
function requireValue(v: unknown, message: string, status = 409): asserts v {
  if (!v) throw Object.assign(Error(message), { status });
}
export const fee = z.coerce
  .number()
  .int()
  .min(0)
  .max(10000)
  .parse(process.env.DELIVERY_FEE_INR ?? 35);
const extraKmRate = z.coerce
  .number()
  .int()
  .min(0)
  .max(10000)
  .parse(process.env.DELIVERY_EXTRA_KM_INR ?? 5);
export const deliveryCost = (km: number) =>
  fee + Math.max(0, Math.ceil(km - 2)) * extraKmRate;
export const paise = (n: number) => Math.round(n * 100);
async function browse(raw?: string) {
  const coords = point(raw);
  const suspended = (await User.distinct("_id", { suspended: true })).map(
    String,
  );
  const query = { status: "approved", vendor: { $nin: suspended } };
  const stores = await Shop.aggregate<{
    vendor: string;
    name: string;
    slug: string;
    address: string;
    distance?: number;
    radius: number;
    pickup: boolean;
    location: { coordinates: number[] };
  }>([
    ...(coords
      ? [
          {
            $geoNear: {
              near: { type: "Point" as const, coordinates: coords },
              distanceField: "distance",
              spherical: true,
              query,
              distanceMultiplier: 0.001,
            },
          },
        ]
      : [{ $match: query }]),
    {
      $project: {
        vendor: 1,
        name: 1,
        slug: 1,
        address: 1,
        location: 1,
        radius: 1,
        pickup: 1,
        distance: 1,
      },
    },
  ]);
  const categories = await activeCategories();
  const products = await Catalog.find({
    category: { $in: categories.map((c) => String(c._id)) },
  }).lean();
  const listings = await Listing.find({
    vendor: { $in: stores.map((s) => s.vendor) },
    catalog: { $in: products.map((p) => String(p._id)) },
    status: "published",
    blocked: false,
  })
    .select("-movements -sku -threshold")
    .sort("-createdAt")
    .lean();
  const reviews = await Review.find({
    hidden: { $ne: true },
    listing: { $in: listings.map((i) => String(i._id)) },
  })
    .select("listing author rating body vendorRating")
    .lean();
  const items = listings.flatMap((i) => {
    const store = stores.find((s) => s.vendor === i.vendor)!;
    const product = products.find((p) => String(p._id) === i.catalog)!;
    const pickup = !!i.pickup && !!store.pickup,
      delivery = !!i.delivery && store.radius > 0;
    if (!pickup && !delivery) return [];
    const feedback = reviews.filter((r) => r.listing === String(i._id));
    return [
      {
        id: String(i._id),
        catalog: i.catalog,
        productKey: JSON.stringify(
          [
            product.category,
            product.name,
            product.brand || "",
            i.variant || "",
          ].map((value) => value.trim().replace(/\s+/g, " ").toLowerCase()),
        ),
        name: product.name,
        brand: product.brand || "",
        category: product.category,
        store,
        variant: i.variant || "",
        description: i.description,
        specs: i.specs,
        tags: i.tags,
        images: i.images,
        price: i.price!,
        original: i.original!,
        available: i.stock! - i.reserved,
        pickup,
        delivery,
        deliveryCost:
          delivery &&
          store.distance !== undefined &&
          store.distance <= store.radius
            ? deliveryCost(store.distance)
            : undefined,
        deliverable:
          delivery &&
          store.distance !== undefined &&
          store.distance <= store.radius,
        feedback,
        rating: feedback.length
          ? feedback.reduce((n, r) => n + r.rating, 0) / feedback.length
          : 0,
      },
    ];
  });
  const popular = await Basket.aggregate<{ _id: string }>([
    { $unwind: "$lines" },
    { $group: { _id: "$lines.item", customers: { $sum: 1 } } },
    { $match: { customers: { $gte: 3 } } },
    { $sort: { customers: -1 } },
    { $limit: 12 },
  ]);
  return { items, stores, categories, trending: popular.map((p) => p._id) };
}
shopping.get(
  ["/products", "/products/search", "/vendors/nearby"],
  async (req, res) => {
    const data = await browse(req.get("x-position"));
    const best = await Order.aggregate<{ _id: string }>([
      { $match: { paidAt: { $exists: true } } },
      { $unwind: "$parts" },
      { $match: { "parts.status": "Completed" } },
      { $unwind: "$parts.items" },
      {
        $group: {
          _id: "$parts.items.item",
          units: { $sum: "$parts.items.quantity" },
        },
      },
      { $sort: { units: -1 } },
      { $limit: 16 },
    ]);
    const q = z
      .string()
      .max(100)
      .parse(req.query.q ?? "")
      .trim()
      .toLowerCase();
    const radius = z.coerce
      .number()
      .positive()
      .optional()
      .parse(req.query.radius);
    if (radius) {
      data.stores = data.stores.filter(
        (s) => s.distance !== undefined && s.distance <= radius,
      );
      data.items = data.items.filter((i) => data.stores.includes(i.store));
    }
    if (q)
      data.items = data.items.filter((i) =>
        [i.name, i.brand, i.tags, i.store.name, i.description]
          .join(" ")
          .toLowerCase()
          .includes(q),
      );
    if (req.path === "/vendors/nearby") return res.json(data.stores);
    res.json({ ...data, best: best.map((row) => row._id) });
  },
);
shopping.get(
  ["/products/:id", "/products/:id/compare", "/products/:id/recommendations"],
  async (req, res) => {
    const { items } = await browse(req.get("x-position"));
    const item = items.find((i) => i.id === req.params.id);
    requireValue(item, "Product unavailable.", 404);
    res.json(
      req.path.endsWith("/compare")
        ? items
            .filter((i) => i.productKey === item.productKey)
            .sort((a, b) => a.price - b.price)
            .filter(
              (offer, index, all) =>
                all.findIndex((x) => x.store.vendor === offer.store.vendor) ===
                index,
            )
        : req.path.endsWith("/recommendations")
          ? items
              .filter(
                (i) =>
                  i.category === item.category && i.catalog !== item.catalog,
              )
              .slice(0, 6)
          : item,
    );
  },
);
const customer = Router();
shopping.use(["/cart", "/wishlist"], customer);
customer.use(protect, role("customer"));
customer.all(["/", "/items", "/items/:id", "/quote"], async (req, res) => {
  const uid = res.locals.user.id;
  const cart = req.baseUrl.endsWith("/cart");
  const basket = await Basket.findOneAndUpdate(
    { customer: uid },
    { $setOnInsert: { customer: uid } },
    { upsert: true, returnDocument: "after" },
  );
  const { items } = await browse(req.get("x-position"));
  const lookup = (key: string) => items.find((i) => i.id === key);
  const quote = req.path === "/quote" && cart && req.method === "POST";
  if (quote)
    basket.coupon = z
      .string()
      .trim()
      .toUpperCase()
      .max(40)
      .parse(req.body?.coupon ?? "");
  else if (req.method === "DELETE" && req.path === "/" && cart) {
    basket.lines.splice(0);
    basket.coupon = "";
  } else if (
    (req.method === "POST" && req.path === "/items") ||
    (["PATCH", "DELETE"].includes(req.method) && req.params.id)
  ) {
    const key = id.parse(req.params.id ?? req.body?.item);
    const item = lookup(key);
    if (req.method !== "DELETE")
      requireValue(item, "Product is no longer listed.");
    if (cart) {
      const existing = basket.lines.find((l) => l.item === key);
      if (req.method === "DELETE")
        basket.lines.splice(
          0,
          basket.lines.length,
          ...basket.lines.filter((l) => l.item !== key),
        );
      else {
        const quantity = z
          .number()
          .int()
          .min(1)
          .max(99)
          .parse(req.body?.quantity ?? 1);
        const count =
          quantity + (req.method === "POST" ? existing?.quantity || 0 : 0);
        requireValue(
          count <= item!.available && count <= 99,
          "Not enough available stock or quantity exceeds 99.",
        );
        if (existing) existing.quantity = count;
        else basket.lines.push({ item: key, quantity: count });
      }
      basket.coupon = "";
    } else if (req.method === "DELETE")
      basket.saved.splice(
        0,
        basket.saved.length,
        ...basket.saved.filter(
          (k) =>
            k !== key && (!item || lookup(k)?.productKey !== item.productKey),
        ),
      );
    else if (
      !basket.saved.some((k) => lookup(k)?.productKey === item!.productKey)
    )
      basket.saved.push(key);
  } else if (req.method !== "GET" || req.path !== "/")
    return res.sendStatus(405);
  const pickup = z
    .array(id)
    .max(200)
    .parse(req.body?.pickup ?? basket.pickup);
  if (quote) basket.set("pickup", pickup);
  const vendors = new Map<string, number>();
  let subtotal = 0,
    original = 0,
    valid = true;
  const lines = basket.lines.map((l) => {
    const i = lookup(l.item);
    const amount = i ? paise(i.price) * l.quantity : 0;
    const collect =
      i?.pickup && (pickup.includes(i.store.vendor) || !i.deliverable);
    if (!i || i.available < l.quantity || (!collect && !i.deliverable))
      valid = false;
    if (i && !collect && i.deliverable)
      vendors.set(i.store.vendor, i.deliveryCost!);
    subtotal += amount;
    original += i ? paise(i.original) * l.quantity : 0;
    return {
      item: l.item,
      quantity: l.quantity,
      amount: amount / 100,
      pickup: !!collect,
    };
  });
  const delivery = Array.from(vendors.values()).reduce(
    (sum, cost) => sum + cost,
    0,
  );
  const eligible = await discountFor(
    basket.coupon,
    uid,
    lines.map((l) => ({
      vendor: lookup(l.item)?.store.vendor || "",
      subtotal: paise(l.amount),
    })),
  );
  if (quote && basket.coupon)
    requireValue(eligible, "Coupon expired, unknown or minimum spend not met.");
  const discount = eligible?.discount || 0;
  if (req.method !== "GET") {
    try {
      basket.markModified("lines");
      await basket.save();
    } catch (err) {
      if ((err as Error).name === "VersionError")
        throw Object.assign(Error("Basket changed. Refresh and retry."), {
          status: 409,
        });
      throw err;
    }
  }
  res.json({
    lines,
    saved: basket.saved,
    subtotal: subtotal / 100,
    savings: (original - subtotal) / 100,
    delivery,
    discount: discount / 100,
    coupon: eligible ? basket.coupon : "",
    total: (subtotal - discount + paise(delivery)) / 100,
    valid: valid && !!lines.length,
  });
});
