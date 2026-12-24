import { env } from "./config.js";
import { User } from "./models.js";
import { Shop, Category, Catalog, Listing, Photo } from "./marketModels.js";
import { Review, Offer } from "./shopping.js";
import mongoose from "mongoose";
import sharp from "sharp";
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
const products: [string, string, string, string, number, string, string][] = [
  [
    "Wireless headphones",
    "Wavecraft",
    "Electronics",
    "Midnight",
    1799,
    "#e3e5ff",
    '<path d="M99 149V115a81 81 0 0 1 162 0v34" fill="none" stroke="#272745" stroke-width="19"/><rect x="75" y="108" width="56" height="91" rx="24" fill="#393961"/><rect x="229" y="108" width="56" height="91" rx="24" fill="#393961"/><path d="M121 125v56m118-56v56" stroke="#a5a4e9" stroke-width="9" stroke-linecap="round"/>',
  ],
  [
    "Everyday tote",
    "Threadmill",
    "Clothing",
    "Natural cotton",
    499,
    "#ffead1",
    '<path d="M142 98V73a38 38 0 0 1 76 0v25" fill="none" stroke="#a36939" stroke-width="12"/><path d="M105 80h150l10 126H95z" fill="#cd8d52"/><path d="M105 80h133l9 126H95z" fill="#fff6dd"/><path d="M163 171q-35-84 43-57-4 65-43 57" fill="#41826b"/>',
  ],
  [
    "Cold brew coffee",
    "Ridge",
    "Groceries",
    "250 ml",
    155,
    "#f5e4d8",
    "bottle",
  ],
  ["Trail bottle", "Summit", "Sports", "750 ml", 799, "#d8f2ed", "bottle"],
  ["Dotted journal", "Paperlane", "Stationery", "A5", 320, "#eee4ff", "book"],
  [
    "Citrus hand wash",
    "Mellow",
    "Personal care",
    "300 ml",
    245,
    "#fff0c8",
    "bottle",
  ],
  ["Slow Sundays", "Blue Door", "Books", "Paperback", 450, "#fbe1df", "book"],
  [
    "Ceramic mug",
    "Hearth",
    "Home & kitchen",
    "350 ml",
    380,
    "#dff1fc",
    '<circle cx="246" cy="126" r="44" fill="none" stroke="#277eac" stroke-width="19"/><path d="M86 71h153v92q0 39-39 39h-75q-39 0-39-39z" fill="#379bc8"/><ellipse cx="162" cy="71" rx="77" ry="15" fill="#b9e7ff"/><ellipse cx="162" cy="72" rx="65" ry="10" fill="#306889"/><path d="M106 99v62" stroke="#7accf0" stroke-width="12" stroke-linecap="round"/>',
  ],
  ["Roasted almonds", "Terra", "Groceries", "200 g", 349, "#ffe4d9", "pack"],
  [
    "Pocket speaker",
    "Wavecraft",
    "Electronics",
    "Coral",
    1299,
    "#fce0e7",
    '<rect x="71" y="64" width="218" height="129" rx="40" fill="#af3951"/><rect x="71" y="54" width="218" height="129" rx="40" fill="#ef7182"/><circle cx="135" cy="118" r="47" fill="#712844"/><circle cx="226" cy="118" r="32" fill="#712844"/><circle cx="135" cy="118" r="26" fill="#441f34"/><circle cx="226" cy="118" r="16" fill="#441f34"/>',
  ],
  ["Herbal green tea", "Fern", "Groceries", "25 bags", 240, "#d9f4d9", "pack"],
  ["Daily planner", "Paperlane", "Stationery", "A4", 520, "#d9ebff", "book"],
  [
    "Body lotion",
    "Mellow",
    "Personal care",
    "250 ml",
    399,
    "#fde1eb",
    "bottle",
  ],
  ["Granola clusters", "Terra", "Groceries", "400 g", 450, "#fbe9ca", "pack"],
  ["Travel notes", "Blue Door", "Books", "Hardcover", 699, "#d7f0ed", "book"],
];
const colors = [
  "#5951bc",
  "#318470",
  "#70412a",
  "#177f81",
  "#7453a5",
  "#e88927",
  "#bf5367",
  "#5989be",
  "#ac5636",
  "#ac374d",
  "#338465",
  "#2a639e",
  "#c05384",
  "#bc7224",
  "#277979",
];
async function art(n: number) {
  const [, brand, , , , bg, shape] = products[n],
    color = colors[n];
  const body =
    shape === "bottle"
      ? '<rect x="152" y="20" width="56" height="33" rx="6" fill="#272745"/><rect x="126" y="48" width="108" height="164" rx="28" fill="' +
        color +
        '"/><rect x="126" y="95" width="108" height="71" fill="#fff9e9"/>'
      : shape === "book"
        ? '<rect x="115" y="34" width="139" height="177" rx="7" fill="#313249"/><rect x="118" y="38" width="131" height="169" rx="6" fill="white"/><rect x="105" y="25" width="138" height="176" rx="6" fill="' +
          color +
          '"/><path stroke="#ffffff55" stroke-width="3" d="M119 25v176"/><circle cx="180" cy="83" r="23" fill="#ffdf87"/>'
        : shape === "pack"
          ? '<path d="M112 28h136l-6 104 12 74H106l12-74z" fill="' +
            color +
            '"/><path d="M113 42h134" stroke="white" opacity=".5" stroke-width="3"/><circle cx="180" cy="122" r="49" fill="#fff3d9"/>'
          : shape;
  const label =
    shape.length < 10
      ? '<text x="180" y="134" text-anchor="middle" font-family="Arial" font-weight="bold" font-size="17" fill="' +
        (shape === "book" ? "white" : color) +
        '">' +
        brand +
        "</text>"
      : "";
  return sharp(
    Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 240" width="720" height="480"><rect width="360" height="240" fill="' +
        bg +
        '"/><ellipse cx="185" cy="211" rx="96" ry="9" fill="#232249" opacity=".13"/><g transform="rotate(-7 180 120)">' +
        body +
        label +
        "</g></svg>",
    ),
  )
    .webp()
    .toBuffer();
}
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
    const bytes = await art(n);
    for (let j = 0; j < (n < 5 ? 4 : 3); j++) {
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
