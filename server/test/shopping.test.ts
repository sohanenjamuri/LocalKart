import test from "node:test";
import assert from "node:assert/strict";
import { MongoMemoryServer } from "mongodb-memory-server-core";
import mongoose from "mongoose";
import request from "supertest";
import { randomUUID } from "node:crypto";
Object.assign(process.env, {
  NODE_ENV: "test",
  SMTP_HOST: "",
  REDIS_URL: "",
  DELIVERY_FEE_INR: "35",
});
const { createApp } = await import("../src/app.js");
const { Shop, Catalog, Listing, Category } =
  await import("../src/marketModels.js");
const { Offer } = await import("../src/shopping.js");
test("shopping quotes, distance, stock and customer isolation", async (t) => {
  const db = await MongoMemoryServer.create({
    binary: { downloadDir: process.cwd() + "/../.local/bin" },
  });
  t.after(async () => {
    await mongoose.disconnect();
    await db.stop();
  });
  await mongoose.connect(db.getUri());
  await Shop.init();
  const api = request(createApp()),
    root = "/api/v1";
  async function login(role = "customer") {
    const r = await api
      .post(root + "/auth/register")
      .send({
        role,
        name: "Shopper",
        email: randomUUID() + "@example.test",
        password: randomUUID(),
      })
      .expect(201);
    return {
      authorization: "Bearer " + r.body.accessToken,
      "x-position": "78,17",
    };
  }
  const user = await login(),
    other = await login(),
    vendor = await login("vendor");
  const category = (await Category.create({ name: "Local", key: "local" })).id;
  const product = await Catalog.create({
    category,
    name: "Apples",
    slug: "apples",
  });
  const ids = [];
  for (let n = 0; n < 2; n++) {
    const seller = new mongoose.Types.ObjectId().toString();
    await Shop.create({
      name: "Store",
      slug: "shop" + n,
      vendor: seller,
      owner: "Owner",
      email: "demo@example.test",
      phone: "0000000000",
      address: "Local",
      description: "Test",
      hours: "9-6",
      status: "approved",
      category,
      radius: 5,
      pickup: true,
      location: { type: "Point", coordinates: [78 + n * 0.02, 17] },
    });
    const i = await Listing.create({
      vendor: seller,
      catalog: product.id,
      sku: "SKU",
      description: "Fresh",
      delivery: true,
      pickup: true,
      price: 10.05 + n,
      original: 15,
      stock: 4,
      reserved: 1,
      status: "published",
    });
    ids.push(i.id);
  }
  const nearby = await api
    .get(root + "/vendors/nearby?radius=1")
    .set(user)
    .expect(200);
  assert.equal(nearby.body.length, 1);
  const compare = await api
    .get(root + "/products/" + ids[0] + "/compare")
    .set(user)
    .expect(200);
  assert.equal(compare.body.length, 2);
  assert.equal(compare.body[1].deliverable, true);
  await api.get(root + "/cart").expect(401);
  await api
    .get(root + "/cart")
    .set(vendor)
    .expect(403);
  const post = (route: string) => api.post(root + route).set(user);
  await post("/cart/items").send({ item: ids[0], quantity: 4 }).expect(409);
  for (const item of ids)
    await post("/cart/items").send({ item, quantity: 2, price: 1 }).expect(200);
  const read = () => api.get(root + "/cart").set(user);
  const b = (await read()).body;
  assert.equal(b.lines.length, 2);
  assert.equal(b.subtotal, 42.2);
  assert.equal(b.delivery, 75);
  assert.equal(b.total, 117.2);
  await post("/wishlist/items").send({ item: ids[0] }).expect(200);
  assert.equal((await api.get(root + "/cart").set(other)).body.lines.length, 0);
  await Offer.create({
    code: "DEMO",
    percent: 10,
    minimum: 40,
    cap: 5,
    expires: new Date(Date.now() + 60000),
  });
  await post("/cart/quote").send({ coupon: "invalid" }).expect(409);
  const quote = await post("/cart/quote")
    .send({ coupon: "demo", pickup: [compare.body[0].store.vendor] })
    .expect(200);
  assert.equal(quote.body.discount, 4.22);
  assert.equal(quote.body.total, 77.98);
  await Listing.updateOne({ _id: ids[0] }, { price: 11, stock: 1 });
  const changed = (await read()).body;
  assert.equal(changed.valid, false);
  assert.equal(changed.subtotal, 44.1);
  await api
    .delete(root + "/cart/items/" + ids[0])
    .set(user)
    .expect(200);
  assert.equal((await read()).body.lines.length, 1);
  await api
    .delete(root + "/cart")
    .set(user)
    .expect(200);
  assert.equal((await read()).body.saved.length, 1);
});
