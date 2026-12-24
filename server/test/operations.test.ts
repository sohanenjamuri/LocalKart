import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server-core";
Object.assign(process.env, {
  NODE_ENV: "test",
  SMTP_HOST: "",
  REDIS_URL: "",
  PAYMENT_MODE: "mock",
  RETURN_WINDOW_DAYS: "7",
});
const { Order } = await import("../src/orderModels.js");
const { Ledger, Task, Audit, ReturnCase } =
  await import("../src/operationsModels.js");
const {
  requestReturn,
  decideReturn,
  calculateLedger,
  payLedger,
  refundReturn,
} = await import("../src/returns.js");
const { runTask } = await import("../src/jobs.js");
test("discounted partial refund, dispute, expiry and one simulated settlement per store", async (t) => {
  const db = await MongoMemoryReplSet.create({
    binary: { downloadDir: process.cwd() + "/../.local/bin" },
    replSet: { count: 1 },
  });
  t.after(async () => {
    await mongoose.disconnect();
    await db.stop();
  });
  await mongoose.connect(db.getUri());
  await Promise.all([
    Ledger.init(),
    Task.init(),
    Audit.init(),
    ReturnCase.init(),
    Order.init(),
  ]);
  const key = () => String(new mongoose.Types.ObjectId());
  const customer = key(),
    vendor = key(),
    admin = key(),
    item = key();
  const price = { subtotal: 3000, discount: 101, total: 3249, delivery: 350 };
  const o = await Order.create({
    ...price,
    customer,
    key: key(),
    quoteId: key(),
    active: false,
    expiresAt: new Date(),
    basketVersion: 1,
    mode: "mock",
    paidAt: new Date(),
    paymentStatus: "Paid",
    parts: [
      {
        ...price,
        name: "Shop",
        storeAddress: "Here",
        vendor,
        method: "Delivery",
        status: "Completed",
        history: [{ status: "Completed", actor: vendor }],
        rateBps: 1000,
        commission: 290,
        earnings: 2959,
        items: [
          {
            item,
            sku: "A",
            name: "Coffee",
            unit: 1000,
            quantity: 3,
            amount: 3000,
          },
        ],
      },
    ],
  });
  const part = String(o.parts[0]._id);
  const input = { order: o.id, part, item, quantity: 1, reason: "Damaged" };
  const r = await requestReturn(customer, input);
  assert.equal(r.amount, 966);
  const decide = (actor: string, role: string, action: string) =>
    decideReturn(r.id, actor, role, { action, reason: "Checked photos" });
  await decide(vendor, "vendor", "Reject");
  await decide(customer, "customer", "Dispute");
  await assert.rejects(decide(vendor, "vendor", "Approve"));
  await decide(admin, "admin", "Approve");
  await decide(vendor, "vendor", "Receive");
  await refundReturn(r.id);
  const row = await Ledger.findOne({ part }).orFail();
  assert.equal(row.net, 2090);
  assert.equal(row.status, "Pending");
  await assert.rejects(payLedger(row.id, admin));
  await Order.updateOne(
    { _id: o.id },
    { "parts.0.history.0.at": new Date(Date.now() - 8 * 86400000) },
  );
  await assert.rejects(requestReturn(customer, input), /window closed/);
  await calculateLedger(o.id);
  await calculateLedger(o.id);
  assert.equal(await Ledger.countDocuments({ part }), 1);
  await payLedger(row.id, admin);
  await payLedger(row.id, admin);
  await runTask("payout-" + row.id);
  await runTask("payout-" + row.id);
  assert.equal((await Ledger.findById(row.id).orFail()).status, "Settled");
  assert.equal(
    await Audit.countDocuments({
      target: row.id,
      action: "Settlement simulated",
    }),
    1,
  );
});
