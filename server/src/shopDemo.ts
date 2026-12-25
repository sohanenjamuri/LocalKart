import { env } from "./config.js";
import { User } from "./models.js";
import { Shop, Category, Catalog, Listing, Photo } from "./marketModels.js";
import { Review, Offer } from "./shopping.js";
import mongoose from "mongoose";

import bcrypt from "bcrypt";
import { randomBytes } from "node:crypto";
import { writeFile, mkdir, readFile } from "node:fs/promises";
if (
  env.NODE_ENV !== "development" ||
  ![
    "mongodb://127.0.0.1:27017/localkart",
    "mongodb://127.0.0.1:27018/localkart?replicaSet=rs0",
  ].includes(env.MONGODB_URI)
)
  throw Error("Local demo only");
const dir = new URL("../../.local/", import.meta.url);
await mkdir(dir, { recursive: true });
const file = new URL("demo-shoppers.json", dir);
const accounts: Record<string, string> = await readFile(file, "utf8")
  .then(JSON.parse.bind(JSON) as (s: string) => Record<string, string>)
  .catch(() => ({}));
const products: [string, string, string, string, number][] = [
  ["Wireless headphones", "Wavecraft", "Electronics", "Midnight", 1799],
  ["Everyday tote", "Threadmill", "Clothing", "Natural cotton", 499],
  ["Cold brew coffee", "Ridge", "Groceries", "250 ml", 155],
  ["Trail bottle", "Summit", "Sports", "750 ml", 799],
  ["Dotted journal", "Paperlane", "Stationery", "A5", 320],
  ["Citrus hand wash", "Mellow", "Personal care", "300 ml", 245],
  ["Slow Sundays", "Blue Door", "Books", "Paperback", 450],
  ["Ceramic mug", "Hearth", "Home & kitchen", "350 ml", 380],
  ["Roasted almonds", "Terra", "Groceries", "200 g", 349],
  ["Pocket speaker", "Wavecraft", "Electronics", "Coral", 1299],
  ["Herbal green tea", "Fern", "Groceries", "25 bags", 240],
  ["Daily planner", "Paperlane", "Stationery", "A4", 520],
  ["Body lotion", "Mellow", "Personal care", "250 ml", 399],
  ["Granola clusters", "Terra", "Groceries", "400 g", 450],
  ["Travel notes", "Blue Door", "Books", "Hardcover", 699],
  ["Wireless headphones", "Auralis", "Electronics", "Ivory gold", 2051],
  ["Everyday tote", "Daisy Loom", "Clothing", "Denim", 569],
  ["Cold brew coffee", "North Pier", "Groceries", "250 ml", 177],
  ["Trail bottle", "Trailrock", "Sports", "750 ml", 911],
  ["Dotted journal", "Stellar", "Stationery", "A5", 365],
  ["Citrus hand wash", "Zest", "Personal care", "300 ml", 279],
  ["Slow Sundays", "Morning Press", "Books", "Paperback", 513],
  ["Ceramic mug", "Kiln Studio", "Home & kitchen", "350 ml", 433],
  ["Roasted almonds", "Orchard", "Groceries", "200 g", 398],
  ["Pocket speaker", "Soner", "Electronics", "Navy", 1481],
  ["Herbal green tea", "Mist Leaf", "Groceries", "25 bags", 274],
  ["Daily planner", "Daymark", "Stationery", "A4", 593],
  ["Body lotion", "Iris", "Personal care", "250 ml", 455],
  ["Granola clusters", "Sunmill", "Groceries", "400 g", 513],
  ["Travel notes", "Wander", "Books", "Hardcover", 797],
  ["Wireless mouse", "Clickline", "Electronics", "Navy", 799],
  ["Wireless mouse", "Palm Curve", "Electronics", "Blush vertical", 1499],
  ["Wireless earbuds", "Echo Bay", "Electronics", "Pearl white", 1899],
  ["Wireless earbuds", "Pulse Loop", "Electronics", "Black sport", 2199],
  ["Cotton T-shirt", "Field Loom", "Clothing", "Forest green M", 599],
  ["Cotton T-shirt", "Sunny Stripe", "Clothing", "Mustard stripe M", 749],
  ["Baseball cap", "Night Arc", "Clothing", "Navy", 459],
  ["Baseball cap", "Petal Club", "Clothing", "Terracotta", 529],
  ["Wildflower honey", "Hive Hill", "Groceries", "250 g", 319],
  ["Wildflower honey", "Amber Grove", "Groceries", "250 g", 389],
  ["Roasted coffee beans", "Roast Yard", "Groceries", "250 g", 499],
  ["Roasted coffee beans", "Blue Peak", "Groceries", "250 g", 549],
  ["Yoga mat", "Flex Path", "Sports", "Purple 6 mm", 999],
  ["Yoga mat", "Calm Step", "Sports", "Teal 8 mm", 1399],
  ["Basketball", "Court Rise", "Sports", "Orange size 7", 899],
  ["Basketball", "Hoop City", "Sports", "Blue and white size 7", 1149],
  ["Sketchbook", "Poppy Press", "Stationery", "Spiral A5", 299],
  ["Sketchbook", "Inkwing", "Stationery", "Hardcover A5", 449],
  ["Colour pencils", "Spectrum Studio", "Stationery", "12 colours in tin", 349],
  ["Colour pencils", "Red Kite", "Stationery", "12 colours", 199],
  ["Shampoo", "Grove", "Personal care", "250 ml", 299],
  ["Shampoo", "Ember", "Personal care", "300 ml", 449],
  ["Face cream", "Rosy", "Personal care", "50 g", 379],
  ["Face cream", "Tide", "Personal care", "50 g", 469],
  ["Moon Harbor", "Coastline Books", "Books", "Paperback", 399],
  ["Moon Harbor", "Beacon Press", "Books", "Hardcover", 629],
  ["Garden Table", "Sprout Books", "Books", "Paperback", 499],
  ["Garden Table", "Olive Editions", "Books", "Hardcover", 799],
  ["Ceramic bowl", "Sandstone", "Home & kitchen", "Speckled cream 500 ml", 349],
  ["Ceramic bowl", "Azure Clay", "Home & kitchen", "Cobalt floral 500 ml", 479],
  ["Desk lamp", "Luma Works", "Home & kitchen", "Sunflower yellow", 1199],
  ["Desk lamp", "Pivot House", "Home & kitchen", "Black with wood base", 1699],
];
await mongoose.connect("mongodb://127.0.0.1:27018/localkart?replicaSet=rs0");
try {
  const ids: string[] = [];
  for (let n = 0; n < 15; n++) {
    const role = n < 5 ? "vendor" : "customer",
      email = role + (n < 5 ? n + 1 : n - 4) + "@demo.localkart.test";
    let u = await User.findOne({ email });
    if (!u) {
      accounts[email] = randomBytes(18).toString("base64url");
      await writeFile(file, JSON.stringify(accounts, null, 2), { mode: 0o600 });
      u = await User.create({
        email,
        name:
          role === "vendor"
            ? "Demo Seller " + (n + 1)
            : "Demo Shopper " + (n - 4),
        role,
        verified: true,
        password: await bcrypt.hash(accounts[email], 12),
      });
    }
    if (
      !accounts[email] ||
      !(await bcrypt.compare(
        accounts[email],
        u.password ||
          (await User.findById(u.id).select("+password").orFail()).password,
      ))
    )
      throw Error("Demo account conflict");
    ids.push(u.id);
  }
  const shops = [
    "Cedar & Co",
    "Lakeview Market",
    "Sunday Supply",
    "Mint Street",
    "Corner Collective",
  ];
  for (let n = 0; n < products.length; n++) {
    const [name, brand, category, variant, original] = products[n];
    const c = await Category.findOneAndUpdate(
      { key: category.toLowerCase() },
      { $setOnInsert: { name: category } },
      { upsert: true, returnDocument: "after" },
    );
    const p = await Catalog.findOneAndUpdate(
      { slug: "demo-product-" + n },
      { $setOnInsert: { name, brand, category: c.id } },
      { upsert: true, returnDocument: "after" },
    );
    const slug = (name + "-" + brand).toLowerCase().replaceAll(" ", "-");
    const bytes = await readFile(
      new URL("../demo-images/" + slug + ".webp", import.meta.url),
    );
    for (let j = 0; j < (n < 5 ? 4 : n < 15 ? 3 : 2); j++) {
      const k = (j + n) % 5,
        vendor = ids[k],
        sku = "LOCAL-" + n;
      await Shop.updateOne(
        { vendor },
        {
          $setOnInsert: {
            name: shops[k],
            owner: "Demo Seller " + (k + 1),
            email: "vendor" + (k + 1) + "@demo.localkart.test",
            phone: "0000000000",
            category: c.id,
            slug: "demo-shop-" + k,
            description:
              "A demonstration store for everyday essentials, gifts and home goods.",
            hours: "9 am – 8 pm",
            address: [
              "Abids, Hyderabad 500001",
              "Nampally, Hyderabad 500001",
              "Koti, Hyderabad 500095",
              "Himayatnagar, Hyderabad 500029",
              "Banjara Hills, Hyderabad 500034",
            ][k],
            location: {
              type: "Point",
              coordinates: [
                [78.475, 17.389],
                [78.466, 17.392],
                [78.484, 17.385],
                [78.487, 17.401],
                [78.444, 17.416],
              ][k],
            },
            radius: 3 + k,
            pickup: true,
            status: "approved",
          },
        },
        { upsert: true },
      );
      if (await Listing.exists({ vendor, sku })) continue;
      const photo = await Photo.create({ vendor, bytes });
      const stock = 6 + ((n + j) % 19);
      const item = await Listing.create({
        vendor,
        sku,
        catalog: p.id,
        variant,
        description:
          name +
          " from " +
          brand +
          ". " +
          variant +
          ". Available at " +
          shops[k] +
          ".",
        specs: variant,
        images: [photo.id],
        original,
        price: Math.round(original * (0.72 + ((n + 3 * j) % 14) / 100)),
        stock,
        threshold: 5,
        delivery: true,
        pickup: true,
        status: "published",
        movements: [{ at: new Date(), delta: stock, reason: "Demo stock" }],
      });
      await Review.create({
        listing: item.id,
        author: "Demo shopper",
        rating: 3 + ((n + j) % 3),
        body: [
          "Ready for pickup when I arrived.",
          "Matched the description.",
          "The shop packed this carefully.",
        ][(n + j) % 3],
      });
    }
  }
  await Offer.updateOne(
    { code: "LOCAL10" },
    {
      $setOnInsert: {
        percent: 10,
        minimum: 500,
        cap: 150,
        expires: new Date(Date.now() + 31536000000),
      },
    },
    { upsert: true },
  );
  console.log("Demo catalog ready");
} finally {
  await mongoose.disconnect();
}
