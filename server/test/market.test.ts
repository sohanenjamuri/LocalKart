import test from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server-core";
import sharp from "sharp";
import { randomUUID } from "node:crypto";
Object.assign(process.env, { NODE_ENV: "test", SMTP_HOST: "", REDIS_URL: "" });
const { createApp } = await import("../src/app.js");
const { User } = await import("../src/models.js");
const { Listing } = await import("../src/marketModels.js");
test("approval, ownership, inventory and storefront visibility", async (t) => {
  const mongo = await MongoMemoryServer.create({
    binary: { downloadDir: process.cwd() + "/../.local/bin" },
  });
  t.after(async () => {
    await mongoose.disconnect();
    await mongo.stop();
  });
  await mongoose.connect(mongo.getUri());
  const api = request(createApp());
  const root = "/api/v1";
  async function create(role: string) {
    const email = randomUUID() + "@example.test";
    const r = await api
      .post(root + "/auth/register")
      .send({
        email,
        name: "Demo User",
        password: randomUUID(),
        role: "vendor",
      })
      .expect(201);
    if (role === "admin") await User.updateOne({ email }, { role });
    return "Bearer " + r.body.accessToken;
  }
  const a = await create("admin"),
    v = await create("vendor"),
    other = await create("vendor");
  const post = (u: string, p: string) =>
    api.post(root + p).set("Authorization", u);
  const patch = (u: string, p: string) =>
    api.patch(root + p).set("Authorization", u);
  const c = await post(a, "/admin/categories")
    .send({ name: "Coffee" })
    .expect(201);
  const category = c.body._id;
  const apply = {
    owner: "Owner",
    name: "Beans",
    email: "shop@example.test",
    phone: "9999999999",
    address: "Main street",
    description: "Local coffee",
    hours: "9-5",
    category,
    latitude: 17,
    longitude: 78,
    radius: 3,
    pickup: true,
  };
  const orders = () => api.get(root + "/vendor/orders").set("Authorization", v);
  assert.equal((await orders().expect(403)).body.storeStatus, "missing");
  const s = await post(v, "/vendors/apply").send(apply).expect(201);
  assert.equal((await orders().expect(403)).body.storeStatus, "pending");
  const url = "/admin/vendors/" + s.body._id + "/status";
  const store = root + "/vendors/" + s.body.slug + "/store";
  await api.get(store).expect(404);
  await post(v, "/vendor/products").send({}).expect(403);
  const directory = (token: string) =>
    api.get(root + "/admin/people?role=vendor").set("Authorization", token);
  await directory(v).expect(403);
  const people = (await directory(a).expect(200)).body;
  assert.equal(people.length, 2);
  assert.equal(people[0].password, undefined);
  const edit = "/admin/people/" + people[0]._id;
  await patch(a, edit)
    .send({ name: "Vendor", phone: "1234567890", role: "admin" })
    .expect(400);
  await patch(a, edit)
    .send({ name: "Vendor", phone: "1234567890" })
    .expect(200);
  assert.equal((await directory(a)).body[0].phone, "1234567890");
  await patch(a, url).send({ status: "rejected", reason: " " }).expect(400);
  await patch(v, url).send({ status: "approved" }).expect(403);
  await patch(a, url)
    .send({ status: "rejected", reason: "Check hours" })
    .expect(200);
  assert.equal((await orders().expect(403)).body.storeStatus, "rejected");
  await post(v, "/vendors/apply").send(apply).expect(200);
  await patch(a, url).send({ status: "approved" }).expect(200);
  const history = (
    await api
      .get(root + "/admin/vendors")
      .set("Authorization", a)
      .expect(200)
  ).body[0].decisions;
  assert.equal(history[0].reason, "Check hours");
  assert.equal(history[1].status, "approved");
  const visible = (await api.get(root + "/stores").expect(200)).body[0];
  assert.equal(visible.decisions, undefined);
  assert.equal(visible.reason, undefined);
  await orders().expect(200, []);
  await post(v, "/photos")
    .type("image/png")
    .send(Buffer.from("invalid"))
    .expect(415);
  const png = await sharp({
    create: { width: 12, height: 12, channels: 3, background: "red" },
  })
    .png()
    .toBuffer();
  const photo = await post(v, "/photos")
    .type("image/png")
    .send(png)
    .expect(201);
  await api
    .get(root + "/photos/" + photo.body.id)
    .expect("Content-Type", /webp/)
    .expect(200);
  const item = {
    name: "Arabica",
    sku: "coffee",
    category,
    description: "Dark roast",
    price: 100.5,
    original: 150,
    stock: 3,
    threshold: 2,
    status: "published",
    pickup: true,
    delivery: true,
    images: [photo.body.id],
  };
  const created = await post(v, "/vendor/products").send(item).expect(201);
  const key = created.body._id;
  await api
    .get(root + "/catalog")
    .set("Authorization", other)
    .expect(403);
  const second = await post(other, "/vendors/apply").send(apply).expect(201);
  await patch(a, "/admin/vendors/" + second.body._id + "/status")
    .send({ status: "approved" })
    .expect(200);
  await patch(other, "/vendor/products/" + key)
    .send(item)
    .expect(404);
  await post(other, "/vendor/products").send(item).expect(400);
  await post(other, "/vendor/products")
    .send({ ...item, images: [], catalog: created.body.catalog, price: 99 })
    .expect(201);
  const page = await api.get(store).expect(200);
  assert.equal(page.body.items.length, 1);
  assert.equal(page.body.shop.phone, undefined);
  await patch(v, "/vendor/products/" + key)
    .send({ ...item, catalog: created.body.catalog, images: [], stock: 999 })
    .expect(200);
  await api.get(root + "/photos/" + photo.body.id).expect(404);
  await Listing.updateOne({ _id: key }, { reserved: 1 });
  const results = await Promise.all(
    [1, 2].map(() =>
      patch(v, "/vendor/inventory/" + key).send({
        delta: -2,
        reason: "Damaged",
      }),
    ),
  );
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  const updated = await Listing.findById(key).orFail();
  assert.equal(updated.stock, 1);
  assert.equal(updated.movements.length, 2);
  await patch(a, "/admin/products/" + key + "/status")
    .send({ blocked: true })
    .expect(200);
  assert.equal((await api.get(store)).body.items.length, 0);
  await patch(a, url)
    .send({ status: "suspended", reason: "Review" })
    .expect(200);
  assert.equal((await orders().expect(403)).body.storeStatus, "suspended");
  await api.get(store).expect(404);
  await api
    .get(root + "/vendor/products")
    .set("Authorization", v)
    .expect(403);
});
