import { Router, type RequestHandler } from "express";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { protect, role } from "./auth.js";
import { User } from "./models.js";
import { activeCategories, invalidate } from "./cache.js";
import { notify, notifyAdmins } from "./notifications.js";
import { Basket, Review } from "./shopping.js";
import { Category, Shop, Catalog, Listing, Photo } from "./marketModels.js";
import { photos, discardUnused } from "./photos.js";

export const market = Router();
market.use("/photos", photos);
const id = z.string().regex(/^[a-f0-9]{24}$/);
const short = z.string().trim().min(1).max(100);
const detail = z.string().trim().min(1).max(1500);
const slug = (name: string) =>
  (name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "local") +
  "-" +
  randomUUID().slice(0, 8);
function check(
  value: unknown,
  message = "Record not found.",
  status = 404,
): asserts value {
  if (!value) throw Object.assign(Error(message), { status });
}
async function ownedPhotos(vendor: string, ids: string[]) {
  const unique = [...new Set(ids.filter(Boolean))];
  check(
    (await Photo.countDocuments({ _id: { $in: unique }, vendor })) ===
      unique.length,
    "Invalid image selection.",
    400,
  );
}
async function category(key: string) {
  check(
    await Category.exists({ _id: key, active: true }),
    "Choose an active category.",
    400,
  );
}
market.get("/categories", async (_req, res) =>
  res.json(await activeCategories()),
);
const admin = Router();
admin.use(protect, role("admin"));
market.use("/admin", admin);
admin.get("/categories", async (_req, res) =>
  res.json(await Category.find().sort("name")),
);
admin.post("/categories", async (req, res) => {
  const name = short.parse(req.body.name);
  const entry = await Category.create({ name, key: name.toLowerCase() });
  await invalidate();
  res.status(201).json(entry);
});
admin.patch("/categories/:id", async (req, res) => {
  const { name, active } = z
    .object({ name: short, active: z.boolean() })
    .parse(req.body);
  const updated = await Category.findByIdAndUpdate(
    id.parse(req.params.id),
    { name, active, key: name.toLowerCase() },
    { returnDocument: "after" },
  );
  check(updated);
  await invalidate();
  res.json(updated);
});
admin.get("/vendors", async (_req, res) =>
  res.json(await Shop.find().select("+decisions").sort("-updatedAt")),
);
admin.patch("/vendors/:id/status", async (req, res) => {
  const { status, reason } = z
    .object({
      status: z.enum(["approved", "rejected", "suspended"]),
      reason: z.string().trim().max(500).default(""),
    })
    .parse(req.body);
  check(status === "approved" || reason, "Provide a reason.", 400);
  const shop = await Shop.findOneAndUpdate(
    {
      _id: id.parse(req.params.id),
      status: {
        $in:
          status === "approved"
            ? ["pending", "suspended"]
            : status === "rejected"
              ? ["pending"]
              : ["approved"],
      },
    },
    {
      status,
      reason,
      $push: { decisions: { status, reason, at: new Date() } },
    },
    { returnDocument: "after" },
  );
  check(shop, "Application changed. Reload and retry.", 409);
  await notify(
    shop.vendor,
    shop.name + " · " + shop.status,
    "/vendor/application-status",
  );
  res.json(shop);
});
admin.get("/products", async (_req, res) =>
  res.json(
    await Listing.find({ status: { $ne: "archived" } }).sort("-updatedAt"),
  ),
);
admin.patch("/products/:id/status", async (req, res) => {
  const item = await Listing.findByIdAndUpdate(
    id.parse(req.params.id),
    { blocked: z.boolean().parse(req.body.blocked) },
    { returnDocument: "after" },
  );
  check(item);
  res.json(item);
});
const application = z.object({
  owner: short,
  tagline: z.string().trim().max(90).default(""),
  accent: z
    .enum(["#5046df", "#106b61", "#983b54", "#254d82"])
    .default("#5046df"),
  name: short,
  category: id,
  email: z.email(),
  phone: z.string().regex(/^\+?[0-9 ()-]{7,20}$/),
  address: detail,
  description: detail,
  hours: short,
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  radius: z.number().min(0).max(500),
  pickup: z.boolean(),
  logo: id.or(z.literal("")).default(""),
  banner: id.or(z.literal("")).default(""),
});
const apply: RequestHandler = async (req, res) => {
  const vendor = res.locals.user.id;
  const { latitude, longitude, ...data } = application.parse(req.body);
  check(
    data.radius || data.pickup,
    "Enable pickup or set a delivery radius.",
    400,
  );
  await category(data.category);
  await ownedPhotos(vendor, [data.logo, data.banner]);
  const values = {
    ...data,
    location: { type: "Point", coordinates: [longitude, latitude] },
    status: "pending",
    reason: "",
  };
  const existing = await Shop.findOne({ vendor });
  if (!existing) {
    const created = await Shop.create({
      ...values,
      vendor,
      slug: slug(data.name),
    });
    await notifyAdmins("New application · " + data.name, "/admin/vendors");
    return res.status(201).json(created);
  }
  const shop = await Shop.findOneAndUpdate(
    { vendor, status: { $in: ["rejected", "approved"] } },
    values,
    { returnDocument: "after" },
  );
  check(shop, "Your application cannot be edited in its current state.", 409);
  await discardUnused(vendor, [existing.logo || "", existing.banner || ""]);
  await notifyAdmins("Updated application · " + data.name, "/admin/vendors");
  res.json(shop);
};
market.post("/vendors/apply", protect, role("vendor"), apply);
const vendorRoutes = Router();
market.use("/vendor", vendorRoutes);
vendorRoutes.use(protect, role("vendor"));
vendorRoutes.get("/profile", async (_req, res) =>
  res.json(await Shop.findOne({ vendor: res.locals.user.id })),
);
vendorRoutes.patch("/profile", apply);
vendorRoutes.use(async (_req, res, next) => {
  const shop = await Shop.findOne({
    vendor: res.locals.user.id,
  });
  if (shop?.status !== "approved") {
    const message = !shop
      ? "This vendor account has no store application. Apply for a store or sign in with the account that owns your store."
      : shop.status === "pending"
        ? shop.name + " is awaiting admin approval."
        : shop.status === "rejected"
          ? "The application for " +
            shop.name +
            " was rejected. Review the reason and resubmit."
          : shop.name + " is suspended. Contact support to request a review.";
    return res
      .status(403)
      .json({ message, storeStatus: shop?.status ?? "missing" });
  }
  res.locals.shop = shop;
  next();
});
async function accessibleCatalog(vendor: string) {
  const sellers = (await visible()).map((s) => s.vendor);
  return Listing.distinct("catalog", {
    $or: [
      { vendor },
      { vendor: { $in: sellers }, status: "published", blocked: false },
    ],
  });
}
market.get("/catalog", protect, async (_req, res) => {
  const user = res.locals.user;
  if (user.role === "admin") return res.json(await Catalog.find().sort("name"));
  check(
    user.role === "vendor" &&
      (await Shop.exists({ vendor: user.id, status: "approved" })),
    "Store approval required.",
    403,
  );
  res.json(
    await Catalog.find({ _id: { $in: await accessibleCatalog(user.id) } }).sort(
      "name",
    ),
  );
});
const units = z.number().int().min(0).max(10000000);
const price = z.number().positive().max(100000000).multipleOf(0.01);
const fields = z.object({
  catalog: id.optional(),
  name: short.optional(),
  category: id.optional(),
  brand: z.string().trim().max(100).default(""),
  description: detail,
  sku: short.toUpperCase(),
  variant: z.string().trim().max(100).default(""),
  specs: z.string().max(1500).default(""),
  tags: z.string().max(300).default(""),
  images: z.array(id).max(6),
  price,
  original: price,
  threshold: units,
  status: z.enum(["draft", "published", "archived"]),
  pickup: z.boolean(),
  delivery: z.boolean(),
});
async function listing(
  body: unknown,
  vendor: string,
  shop: InstanceType<typeof Shop>,
) {
  const { catalog, name, category: key, brand, ...data } = fields.parse(body);
  check(
    data.price <= data.original,
    "Selling price exceeds original price.",
    400,
  );
  check(
    (data.pickup && shop.pickup) || (data.delivery && shop.radius),
    "Select an available fulfillment method.",
    400,
  );
  await ownedPhotos(vendor, data.images);
  let product;
  if (catalog) {
    check((await accessibleCatalog(vendor)).includes(catalog));
    product = await Catalog.findById(catalog);
    check(product);
    await category(product.category);
  } else {
    check(name && key, "Enter a product name and category.", 400);
    await category(key);
    product = await Catalog.create({
      name,
      category: key,
      brand,
      slug: slug(name),
    });
  }
  return {
    ...data,
    catalog: product.id,
    vendor,
    pickup: data.pickup && !!shop.pickup,
    delivery: data.delivery && !!shop.radius,
  };
}
vendorRoutes.get("/reviews", async (_req, res) => {
  const vendor = res.locals.user.id;
  const listings = await Listing.distinct("_id", { vendor });
  res.json(
    await Review.find({
      listing: { $in: listings.map(String) },
      hidden: { $ne: true },
      $or: [{ vendor }, { vendor: { $exists: false } }],
    })
      .select("listing author rating vendorRating body createdAt")
      .sort("-createdAt"),
  );
});
async function stockAlert(item: {
  vendor: string;
  sku: string;
  stock?: number | null;
  reserved: number;
  threshold?: number | null;
  status: string;
}) {
  if (
    item.status !== "archived" &&
    item.stock! - item.reserved <= (item.threshold ?? 0)
  )
    await notify(
      item.vendor,
      "Low stock · " + item.sku,
      "/vendor/inventory?stock=restock",
    );
}
vendorRoutes.get(["/products", "/inventory"], async (_req, res) =>
  res.json(
    await Listing.find({ vendor: res.locals.user.id }).sort("-updatedAt"),
  ),
);
vendorRoutes.post("/products", async (req, res) => {
  const stock = units.parse(req.body.stock);
  const data = await listing(req.body, res.locals.user.id, res.locals.shop);
  const created = await Listing.create({
    ...data,
    stock,
    movements: [{ at: new Date(), reason: "Opening stock", delta: stock }],
  });
  await stockAlert(created);
  res.status(201).json(created);
});
vendorRoutes.patch("/products/:id", async (req, res) => {
  const filter = { _id: id.parse(req.params.id), vendor: res.locals.user.id };
  const previous = await Listing.findOne(filter);
  check(previous);
  const data = await listing(req.body, filter.vendor, res.locals.shop);
  const updated = await Listing.findOneAndUpdate(
    {
      ...filter,
      updatedAt: previous.updatedAt,
      ...(data.status === "archived" ? { reserved: 0 } : {}),
    },
    { $set: data },
    { returnDocument: "after" },
  );
  check(updated, "Listing missing or stock is reserved.", 409);
  if (
    previous.status === "published" &&
    updated.status === "published" &&
    !updated.blocked &&
    updated.catalog === previous.catalog &&
    updated.price! < previous.price!
  ) {
    const ids = await Basket.distinct("customer", { saved: updated.id });
    if (ids.length) {
      const recipients = await User.find({
        _id: { $in: ids },
        role: "customer",
        suspended: false,
        priceAlerts: { $ne: false },
      }).distinct("_id");
      const product = await Catalog.findById(updated.catalog);
      await Promise.all(
        recipients.map((uid) =>
          notify(
            String(uid),
            "Price drop · " +
              product?.name +
              " · ₹" +
              previous.price +
              " → ₹" +
              updated.price,
            "/products/" + updated.id,
          ),
        ),
      );
    }
  }
  await discardUnused(filter.vendor, previous.images);
  if (
    previous.status === "archived" ||
    previous.threshold !== updated.threshold
  )
    await stockAlert(updated);
  res.json(updated);
});
vendorRoutes.delete("/products/:id", async (req, res) => {
  const result = await Listing.findOneAndUpdate(
    { _id: id.parse(req.params.id), vendor: res.locals.user.id, reserved: 0 },
    { status: "archived" },
    { returnDocument: "after" },
  );
  check(result, "Listing missing or stock is reserved.", 409);
  res.json(result);
});
vendorRoutes.patch("/inventory/:id", async (req, res) => {
  const { delta, reason } = z
    .object({
      delta: z
        .number()
        .int()
        .min(-10000000)
        .max(10000000)
        .refine((n) => n !== 0),
      reason: short,
    })
    .parse(req.body);
  const result = await Listing.findOneAndUpdate(
    {
      _id: id.parse(req.params.id),
      vendor: res.locals.user.id,
      status: { $ne: "archived" },
      stock: { $lte: 10000000 - delta },
      $expr: { $gte: [{ $add: ["$stock", delta] }, "$reserved"] },
    },
    {
      $inc: { stock: delta },
      $push: { movements: { delta, reason, at: new Date() } },
    },
    { returnDocument: "after" },
  );
  check(result, "Invalid stock adjustment or unavailable listing.", 409);
  await stockAlert(result);
  res.json(result);
});
async function visible(storeSlug?: string) {
  const suspended = await User.find({ suspended: true }).distinct("_id");
  return Shop.find({
    ...(storeSlug ? { slug: storeSlug } : {}),
    status: "approved",
    vendor: { $nin: suspended.map(String) },
  })
    .select("-email -phone -owner -reason -decisions")
    .lean();
}
market.get("/stores", async (_req, res) => res.json(await visible()));
market.get("/vendors/:slug/store", async (req, res) => {
  const [shop] = await visible(req.params.slug);
  check(shop);
  const categories = await Category.find({ active: true });
  const products = await Catalog.find({
    _id: {
      $in: await Listing.distinct("catalog", {
        vendor: shop.vendor,
        status: "published",
        blocked: false,
      }),
    },
    category: { $in: categories.map((c) => c.id) },
  });
  const listings = await Listing.find({
    vendor: shop.vendor,
    status: "published",
    blocked: false,
    catalog: { $in: products.map((p) => p.id) },
  })
    .select("-movements -threshold -sku")
    .lean();
  const items = listings
    .map((i) => ({
      ...i,
      pickup: i.pickup && shop.pickup,
      delivery: i.delivery && !!shop.radius,
      available: i.stock! - i.reserved,
    }))
    .filter((i) => i.delivery || i.pickup);
  const [ratings] = await Review.aggregate([
    {
      $match: {
        vendor: shop.vendor,
        hidden: { $ne: true },
        vendorRating: { $exists: true },
      },
    },
    {
      $group: {
        _id: null,
        average: { $avg: "$vendorRating" },
        count: { $sum: 1 },
      },
    },
  ]);
  res.json({
    shop: { ...shop, ratings },
    categories,
    items,
    catalog: products.filter((p) => items.some((i) => i.catalog === p.id)),
  });
});
