import test from "node:test";
import assert from "node:assert/strict";
import { MongoMemoryReplSet } from "mongodb-memory-server-core";
import mongoose from "mongoose";
import request from "supertest";
import { randomUUID, createHmac } from "node:crypto";
const secret = randomUUID(),
  hook = randomUUID();
Object.assign(process.env, {
  NODE_ENV: "test",
  SMTP_HOST: "",
  REDIS_URL: "",
  PAYMENT_MODE: "test",
  RAZORPAY_KEY_ID: "rzp_test_fixture",
  RAZORPAY_KEY_SECRET: secret,
  RAZORPAY_WEBHOOK_SECRET: hook,
});
const { createApp } = await import("../src/app.js");
const { Order, Notice } = await import("../src/orderModels.js");
const { Listing } = await import("../src/marketModels.js");
const { settle } = await import("../src/orders.js");
const sign = (s: string, v: string) =>
  createHmac("sha256", s).update(v).digest("hex");
test("test gateway callback, raw signed webhook replay and late capture review", async (t) => {
  const db = await MongoMemoryReplSet.create({
    binary: { downloadDir: process.cwd() + "/../.local/bin" },
    replSet: { count: 1 },
  });
  t.after(async () => {
    await mongoose.disconnect();
    await db.stop();
  });
  await mongoose.connect(db.getUri());
  await Promise.all([Order.init(), Notice.init()]);
  const api = request(createApp()),
    root = "/api/v1";
  const r = await api
    .post(root + "/auth/register")
    .send({
      name: "Customer",
      password: randomUUID(),
      email: randomUUID() + "@example.test",
    })
    .expect(201);
  const auth = "Bearer " + r.body.accessToken;
  const listing = await Listing.create({
    catalog: "example",
    vendor: "store",
    description: "Test",
    sku: "x",
    stock: 2,
    reserved: 2,
    status: "published",
  });
  const create = (gatewayOrder: string) =>
    Order.create({
      customer: r.body.user.id,
      key: randomUUID(),
      quoteId: randomUUID(),
      basketVersion: 0,
      subtotal: 999,
      discount: 0,
      delivery: 0,
      total: 999,
      mode: "razorpay",
      gatewayOrder,
      expiresAt: new Date(Date.now() + 120000),
      paymentStatus: "Pending",
      parts: [
        {
          vendor: "store",
          name: "Test",
          storeAddress: "Main",
          method: "Pickup",
          items: [
            {
              item: listing.id,
              sku: "x",
              name: "Test",
              unit: 999,
              amount: 999,
              quantity: 1,
            },
          ],
          subtotal: 999,
          delivery: 0,
          discount: 0,
          total: 999,
          rateBps: 1000,
          commission: 100,
          earnings: 899,
          status: "Reserved",
        },
      ],
    });
  const o = await create("order_one");
  const original = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = original;
  });
  let amount = 999;
  globalThis.fetch = async (url) => {
    const id = String(url).split("/").pop()!;
    return Response.json({
      id,
      order_id: id === "pay_one" ? "order_one" : "order_two",
      currency: "INR",
      amount,
      captured: true,
      status: "captured",
    });
  };
  const callback = (signature: string) =>
    api
      .post(root + "/payments/verify")
      .set("Authorization", auth)
      .send({
        order: o.id,
        razorpay_order_id: "order_one",
        razorpay_payment_id: "pay_one",
        razorpay_signature: signature,
      });
  await callback("invalid").expect(400);
  await api
    .post(root + "/payments/mock")
    .set("Authorization", auth)
    .send({ order: o.id, result: "Paid" })
    .expect(403);
  const sig = sign(secret, "order_one|pay_one");
  amount = 1;
  await callback(sig).expect(400);
  amount = 999;
  await callback(sig).expect(200);
  const send = (order: string, payment: string, alter = false) => {
    const raw = JSON.stringify(
      {
        event: "payment.captured",
        payload: { payment: { entity: { order_id: order, id: payment } } },
      },
      null,
      2,
    );
    return api
      .post(root + "/payments/webhook")
      .type("application/json")
      .set("x-razorpay-signature", sign(hook, raw))
      .set("x-razorpay-event-id", payment)
      .send(raw + (alter ? " " : ""));
  };
  await send("order_one", "pay_one", true).expect(400);
  await send("order_one", "pay_one").expect(204);
  await send("order_one", "pay_one").expect(204);
  assert.equal(await Notice.countDocuments(), 1);
  const late = await create("order_two");
  await settle(late.id, "Expired");
  await send("order_two", "pay_two").expect(204);
  const after = await Order.findById(late.id).orFail();
  assert.equal(after.paymentStatus, "Expired");
  assert.equal(after.extraPayments[0], "pay_two");
  assert.equal((await Listing.findById(listing.id).orFail()).stock, 1);
});
