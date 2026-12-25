import test from "node:test";
import assert from "node:assert/strict";
import { MongoMemoryReplSet } from "mongodb-memory-server-core";
import mongoose from "mongoose";
import request from "supertest";
import { randomUUID } from "node:crypto";
Object.assign(process.env, {
  NODE_ENV: "test",
  SMTP_HOST: "",
  REDIS_URL: "",
  PAYMENT_MODE: process.env.TEST_SIMULATION === "1" ? "simulation" : "mock",
  DELIVERY_FEE_INR: "35",
  DEFAULT_COMMISSION_RATE: "10",
});
const { createApp } = await import("../src/app.js");
const { Shop, Catalog, Listing, Category } =
  await import("../src/marketModels.js");
const { Order, Notice } = await import("../src/orderModels.js");
const { Basket, Offer } = await import("../src/shopping.js");
const { sweep } = await import("../src/orders.js");
test("checkout transactions on a replica set", async (t) => {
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
    base = "/api/v1";
  async function login(role = "customer") {
    const r = await api
      .post(base + "/auth/register")
      .send({
        role,
        name: "Checkout user",
        email: randomUUID() + "@example.test",
        password: randomUUID(),
      })
      .expect(201);
    return { id: r.body.user.id, auth: "Bearer " + r.body.accessToken };
  }
  const a = await login(),
    b = await login(),
    s = await login("vendor"),
    v = await login("vendor");
  const category = (await Category.create({ name: "C", key: "c" })).id;
  const catalog = (
    await Catalog.create({ name: "Coffee", slug: "coffee", category })
  ).id;
  const ids: string[] = [];
  for (const vendor of [s.id, v.id]) {
    await Shop.create({
      vendor,
      owner: "Merchant",
      email: "shop@example.test",
      phone: "0000000000",
      address: "Hyderabad",
      name: "Shop",
      slug: vendor,
      description: "Demo",
      category,
      hours: "9 to 5",
      status: "approved",
      pickup: true,
      radius: 5,
      location: { type: "Point", coordinates: [78, 17] },
    });
    const i = await Listing.create({
      vendor,
      catalog,
      sku: "COFFEE",
      price: 50.05,
      stock: 1,
      original: 60,
      description: "Test",
      status: "published",
      pickup: true,
      delivery: true,
    });
    ids.push(i.id);
  }
  await t.test(
    "chat belongs to the customer and the approved store",
    async () => {
      const send = (who: typeof a, peer: string) =>
        api
          .post(base + "/chat/" + peer)
          .set("Authorization", who.auth)
          .send({ body: "Hello" });
      const read = (who: typeof a, peer: string) =>
        api.get(base + "/chat/" + peer).set("Authorization", who.auth);
      await send(v, a.id).expect(404);
      await send(a, v.id).expect(201);
      await send(v, a.id).expect(201);
      assert.equal((await read(a, v.id).expect(200)).body.rows.length, 2);
      assert.equal((await read(b, v.id).expect(200)).body.rows.length, 0);
      await read(s, a.id).expect(404);
      await send(a, b.id).expect(404);
    },
  );
  await Offer.create({
    code: "SAVE",
    minimum: 50,
    percent: 10,
    cap: 200,
    expires: new Date(Date.now() + 600000),
  });
  for (const buyer of [a, b])
    await Basket.create({
      customer: buyer.id,
      lines: ids.map((item) => ({ item, quantity: 1 })),
      coupon: "SAVE",
    });
  const post = (path: string, who = a) =>
    api.post(base + path).set("Authorization", who.auth);
  const q = async (who = a) =>
    (await post("/checkout/quote", who).send({}).expect(200)).body;
  const start = (who: typeof a, digest: string, key = randomUUID()) =>
    post("/checkout", who)
      .set("Idempotency-Key", key)
      .send({ quoteId: digest });
  const payment = (order: string, result = "Paid", who = a) =>
    post("/payments/mock", who).send({ order, result });
  if (process.env.TEST_SIMULATION === "1") {
    await t.test(
      "simulations never touch stock, cart, vendor orders or other customers",
      async () => {
        const quote = await q();
        assert.equal(quote.mode, "simulation");
        const key = randomUUID();
        const order = (await start(a, quote.quoteId, key).expect(200)).body.id;
        assert.equal(
          (await start(a, quote.quoteId, key).expect(200)).body.id,
          order,
        );
        const act = (order: string, result: string, method = "UPI", who = a) =>
          post("/payments/simulation", who).send({ order, result, method });
        await act(order, "Paid", "UPI", b).expect(404);
        await act(order, "Paid", "wrong").expect(400);
        await payment(order).expect(403);
        assert.equal(
          (await act(order, "Paid").expect(200)).body.paymentStatus,
          "Paid",
        );
        assert.equal(
          (await act(order, "Advance").expect(200)).body.status,
          "Preparing",
        );
        assert.equal(
          (await act(order, "Refunded").expect(200)).body.refunded,
          quote.total,
        );
        for (const [result, method] of [
          ["Failed", "Credit card"],
          ["Cancelled", "Debit card"],
        ]) {
          const next = (await start(a, quote.quoteId).expect(200)).body.id;
          assert.equal(
            (await act(next, result, method).expect(200)).body.paymentStatus,
            result,
          );
        }
        assert.equal(await Order.countDocuments(), 0);
        assert.equal(await Notice.countDocuments(), 0);
        assert.equal(
          await Listing.countDocuments({ stock: 1, reserved: 0 }),
          2,
        );
        assert.equal((await q()).quoteId, quote.quoteId);
      },
    );
    return;
  }
  await t.test(
    "delivery eligibility, stale quotes and unauthorized requests",
    async () => {
      const address = (
        await post("/addresses")
          .send({
            name: "Local User",
            phone: "9999999999",
            address: "Local Road",
            pin: "500001",
            latitude: 17,
            longitude: 78,
          })
          .expect(201)
      ).body;
      const delivery = (
        await post("/checkout/quote")
          .send({ addressId: address._id, pickup: [s.id] })
          .expect(200)
      ).body;
      assert.equal(delivery.delivery, 3500);
      const remote = await post("/addresses")
        .send({ ...address.details, label: "Office", latitude: 17.025 })
        .expect(201);
      assert.equal(remote.body.details.label, "Office");
      const farther = (
        await post("/checkout/quote")
          .send({ addressId: remote.body._id, pickup: [s.id] })
          .expect(200)
      ).body;
      assert.equal(farther.delivery, 4000);
      assert.equal(farther.total - delivery.total, 500);
      assert.ok(
        farther.parts.find((p: { vendor: string }) => p.vendor === v.id)
          .distanceKm > 2,
      );
      await post("/checkout")
        .set("Idempotency-Key", randomUUID())
        .send({
          addressId: remote.body._id,
          pickup: [s.id],
          quoteId: delivery.quoteId,
        })
        .expect(409);
      await post("/checkout/quote", b)
        .send({ addressId: address._id })
        .expect(404);
      await start(a, delivery.quoteId).expect(409);
      await post("/checkout/quote", s).send({}).expect(403);
      await api
        .post(base + "/payments/webhook")
        .send({ event: "payment.captured" })
        .expect(400);
    },
  );
  await t.test("duplicate checkout, failure and expiry release", async () => {
    const digest = (await q()).quoteId,
      key = randomUUID();
    const first = (await start(a, digest, key).expect(200)).body;
    assert.equal((await start(a, digest, key)).body.id, first.id);
    assert.equal(first.parts.length, 2);
    assert.equal(first.total, 9009);
    assert.equal(first.parts[0].total + first.parts[1].total, 9009);
    await payment(first.id, "Paid", b).expect(404);
    await payment(first.id, "Failed").expect(200);
    const second = (await start(a, digest).expect(200)).body;
    await Order.updateOne({ _id: second.id }, { expiresAt: new Date(0) });
    await sweep();
    assert.equal((await payment(second.id)).body.paymentStatus, "Expired");
    assert.equal((await Listing.findById(ids[0]).orFail()).reserved, 0);
  });
  await t.test(
    "last unit race, duplicate confirmation, commission reversal and isolation",
    async (t) => {
      const results = await Promise.all([
        start(a, (await q(a)).quoteId),
        start(b, (await q(b)).quoteId),
      ]);
      assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
      const winner = results[0].status === 200 ? a : b;
      const order = results.find((r) => r.status === 200)!.body;
      const pay = await Promise.all([
        payment(order.id, "Paid", winner),
        payment(order.id, "Paid", winner),
      ]);
      assert.deepEqual(
        pay.map((r) => r.status),
        [200, 200],
      );
      assert.equal((await Listing.findById(ids[0]).orFail()).stock, 0);
      assert.equal(await Notice.countDocuments(), 2);
      const own = (
        await api
          .get(base + "/vendor/orders")
          .set("Authorization", s.auth)
          .expect(200)
      ).body[0];
      assert.equal(own.parts.length, 1);
      assert.equal(own.parts[0].commission, 450);
      const url = "/orders/" + order.id + "/cancel";
      for (let n = 0; n < 2; n++) {
        const cancelled = (
          await post(url, winner).send({ partId: own.parts[0]._id }).expect(200)
        ).body;
        assert.equal(cancelled.paymentStatus, "Partially refunded");
        assert.equal(cancelled.refunded, own.total);
      }
      assert.equal((await Listing.findById(ids[0]).orFail()).stock, 1);
      await t.test(
        "pickup code, review rights, notifications and seller analytics",
        async () => {
          const { User } = await import("../src/models.js");
          const loser = winner === a ? b : a;
          const get = (path: string, who = winner) =>
            api.get(base + path).set("Authorization", who.auth);
          const transition = (status: string, code?: string) =>
            api
              .patch(base + "/vendor/orders/" + order.id + "/status")
              .set("Authorization", v.auth)
              .send({ status, code });
          const details = "/orders/" + order.id;
          const review = {
            order: order.id,
            listing: ids[1],
            rating: 4,
            vendorRating: 5,
            body: "Great pickup",
          };
          await post("/reviews", winner).send(review).expect(403);
          await transition("Completed").expect(409);
          await transition("Preparing").expect(200);
          await transition("Ready for pickup").expect(200);
          const secret = (await get(details)).body.parts.find(
            (p: { vendor: string }) => p.vendor === v.id,
          ).pickupCode;
          assert.match(secret, /^\d{6}$/);
          await get(details, loser).expect(404);
          const seller = (await get("/vendor/orders", v)).body[0];
          assert.equal(seller.parts[0].pickupCode, undefined);
          await transition("Completed", "invalid").expect(400);
          await transition("Completed", secret).expect(200);
          const summary = (await get("/vendor/analytics", v).expect(200)).body;
          assert.equal(summary.completed, 1);
          assert.equal(summary.net, seller.parts[0].earnings);
          assert.equal(summary.rows.length, 1);
          await get("/admin/analytics", v).expect(403);
          assert.equal(
            (await get("/vendor/analytics?days=7", v).expect(200)).body.net,
            summary.net,
          );
          await get("/vendor/analytics?days=-1", v).expect(400);
          const inbox = (await get("/notifications")).body;
          assert.ok(inbox.unread >= 4);
          const read = "/notifications/" + inbox.messages[0]._id + "/read";
          await api
            .patch(base + read)
            .set("Authorization", loser.auth)
            .send({})
            .expect(200);
          assert.equal((await get("/notifications")).body.unread, inbox.unread);
          await api
            .patch(base + read)
            .set("Authorization", winner.auth)
            .send({})
            .expect(200);
          assert.equal(
            (await get("/notifications")).body.unread,
            inbox.unread - 1,
          );
          await post("/reviews", winner).send(review).expect(403);
          await User.updateMany(
            { _id: { $in: [winner.id, loser.id] } },
            { verified: true },
          );
          await post("/reviews", loser).send(review).expect(403);
          const saved = (
            await post("/reviews", winner).send(review).expect(201)
          ).body;
          await post("/reviews", winner).send(review).expect(409);
          const feedback = (await get("/vendor/reviews", v).expect(200)).body;
          assert.equal(feedback.length, 1);
          assert.equal(feedback[0].vendorRating, 5);
          assert.equal(feedback[0].customer, undefined);
          await get("/vendor/reviews", s).expect(200, []);
          await get("/vendor/reviews", winner).expect(403);
          await api
            .patch(base + "/reviews/" + saved._id)
            .set("Authorization", winner.auth)
            .send({ ...review, rating: 5 })
            .expect(200);
          await post("/reviews/" + saved._id + "/report", loser)
            .send({})
            .expect(200);
          await User.updateOne({ _id: loser.id }, { role: "admin" });
          const historyPath = "/admin/customers/" + winner.id + "/orders";
          await get(historyPath, v).expect(403);
          const history = (await get(historyPath, loser).expect(200)).body;
          assert.equal(history[0].id, order.id);
          assert.equal(history[0].parts[0].pickupCode, undefined);
          assert.ok(history[0].parts[0].items.length);
          await api
            .patch(base + "/admin/reviews/" + saved._id)
            .set("Authorization", loser.auth)
            .send({ hidden: true })
            .expect(200);
          await get("/vendor/reviews", v).expect(200, []);
          assert.equal(
            (await api.get(base + "/products/" + ids[1])).body.feedback.length,
            0,
          );
          await api
            .delete(base + "/reviews/" + saved._id)
            .set("Authorization", winner.auth)
            .expect(200);
        },
      );
    },
  );
  await t.test(
    "limited fixed coupon is isolated to its vendor and cannot be overbooked",
    async () => {
      await Listing.updateMany({}, { $set: { stock: 10 } });
      const buyer1 = await login(),
        buyer2 = await login();
      const dto = {
        code: "STORE5",
        fixed: 5,
        minimum: 20,
        cap: 5,
        limit: 1,
        perCustomer: 1,
        expires: new Date(Date.now() + 600000),
      };
      await post("/vendor/coupons", s).send(dto).expect(201);
      for (const u of [buyer1, buyer2])
        await Basket.create({
          customer: u.id,
          lines: ids.map((item) => ({ item, quantity: 1 })),
          coupon: dto.code,
        });
      const q1 = await q(buyer1),
        q2 = await q(buyer2);
      assert.equal(
        q1.parts.find((p: { vendor: string }) => p.vendor === s.id).discount,
        500,
      );
      assert.equal(
        q1.parts.find((p: { vendor: string }) => p.vendor === v.id).discount,
        0,
      );
      const attempts = await Promise.all([
        start(buyer1, q1.quoteId),
        start(buyer2, q2.quoteId),
      ]);
      assert.deepEqual(attempts.map((r) => r.status).sort(), [200, 409]);
      const winner = attempts[0].status === 200 ? buyer1 : buyer2;
      await payment(
        attempts.find((r) => r.status === 200)!.body.id,
        "Failed",
        winner,
      ).expect(200);
      assert.equal((await q(buyer1)).discount, 500);
    },
  );
  await t.test(
    "delivery must be packed before dispatch and can only be completed by its vendor",
    async () => {
      const buyer = await login();
      await Basket.create({
        customer: buyer.id,
        lines: [{ item: ids[0], quantity: 1 }],
      });
      const address = await post("/addresses", buyer)
        .send({
          name: "Delivery customer",
          address: "Central Hyderabad",
          phone: "9999999999",
          pin: "500001",
          latitude: 17,
          longitude: 78,
        })
        .expect(201);
      const selection = { addressId: address.body._id, pickup: [] };
      const quote = (
        await post("/checkout/quote", buyer).send(selection).expect(200)
      ).body;
      const order = (
        await post("/checkout", buyer)
          .set("Idempotency-Key", randomUUID())
          .send({ ...selection, quoteId: quote.quoteId })
          .expect(200)
      ).body;
      await payment(order.id, "Paid", buyer).expect(200);
      const move = (status: string, seller = s) =>
        api
          .patch(base + "/vendor/orders/" + order.id + "/status")
          .set("Authorization", seller.auth)
          .send({ status });
      await move("Preparing", v).expect(404);
      await move("Preparing").expect(200);
      await move("Out for delivery").expect(409);
      for (const state of ["Packed", "Out for delivery", "Completed"])
        await move(state).expect(200);
      const done = await api
        .get(base + "/orders/" + order.id)
        .set("Authorization", buyer.auth)
        .expect(200);
      assert.equal(done.body.status, "Completed");
      assert.deepEqual(
        done.body.parts[0].history.map((h: { status: string }) => h.status),
        [
          "Reserved",
          "Confirmed",
          "Preparing",
          "Packed",
          "Out for delivery",
          "Completed",
        ],
      );
      assert.equal(done.body.parts[0].history.at(-1).actor, s.id);
      const { refundReturn } = await import("../src/returns.js");
      const { Ledger } = await import("../src/operationsModels.js");
      const pdf = "/orders/" + order.id + "/invoice";
      await api
        .get(base + pdf)
        .set("Authorization", a.auth)
        .expect(404);
      const doc = await api
        .get(base + pdf)
        .set("Authorization", buyer.auth)
        .expect(200);
      assert.equal(doc.body.subarray(0, 4).toString(), "%PDF");
      const data = {
        order: order.id,
        part: done.body.parts[0]._id,
        item: ids[0],
        quantity: 1,
        reason: "Incorrect size",
      };
      await post("/returns", a).send(data).expect(404);
      await post("/returns", buyer)
        .send({ ...data, quantity: 2 })
        .expect(409);
      const r = await post("/returns", buyer).send(data).expect(201);
      await post("/returns", buyer).send(data).expect(409);
      const change = (action: string, user = s) =>
        api
          .patch(base + "/returns/" + r.body._id)
          .set("Authorization", user.auth)
          .send({ action, reason: "Checked item", restock: true });
      await change("Approve", v).expect(404);
      await change("Approve").expect(204);
      const stock = (await Listing.findById(ids[0]).orFail()).stock;
      await change("Receive").expect(204);
      await change("Receive").expect(409);
      await refundReturn(r.body._id);
      await refundReturn(r.body._id);
      assert.equal((await Listing.findById(ids[0]).orFail()).stock, stock! + 1);
      assert.equal(
        (await Order.findById(order.id).orFail()).refunded,
        order.total,
      );
      assert.equal(
        (await Ledger.findOne({ part: data.part }).orFail()).status,
        "Reversed",
      );
      const ticket = await post("/support/tickets", buyer)
        .send({ subject: "Delivery", body: "Help please" })
        .expect(201);
      await api
        .patch(base + "/support/tickets/" + ticket.body._id)
        .set("Authorization", a.auth)
        .send({ close: true })
        .expect(404);
      await api
        .get(base + "/admin/audit-logs")
        .set("Authorization", buyer.auth)
        .expect(403);
    },
  );
});
