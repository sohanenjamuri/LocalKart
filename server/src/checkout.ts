import { Router, type RequestHandler } from "express";
import { createHmac } from "node:crypto";
import { rateLimit } from "express-rate-limit";
import { env } from "./config.js";
import { notify } from "./notifications.js";
import { enqueue } from "./operationsModels.js";
const pickupCode = (key: string) =>
  String(
    createHmac("sha256", env.JWT_ACCESS_SECRET)
      .update("pickup:" + key)
      .digest()
      .readUInt32BE(0) % 1000000,
  ).padStart(6, "0");
import { z } from "zod";
import { protect, role } from "./auth.js";
import {
  Address,
  Simulation,
  Order,
  Rate,
  Notice,
  status,
  type Purchase,
} from "./orderModels.js";
import {
  checkout,
  settle,
  verifyCapture,
  reconcile,
  cancelPart,
  transaction,
} from "./orders.js";
import {
  id,
  addressInput,
  quote,
  check,
  defaultBps,
  minutes,
} from "./quote.js";
import { signed, publicKey, gatewayMode } from "./gateway.js";
export const commerce = Router();
const buyer = Router(),
  seller = Router(),
  admin = Router();
function present(o: Purchase) {
  const {
    parts,
    subtotal,
    coupon,
    discount,
    delivery,
    total,
    address,
    paymentStatus,
    expiresAt,
    mode,
    refunded,
    active,
    review,
    gatewayOrder,
  } = o;
  return {
    id: o.id,
    simulationMethod: o.simulationMethod,
    createdAt: o.createdAt,
    parts,
    subtotal,
    coupon,
    discount,
    delivery,
    total,
    address,
    paymentStatus,
    expiresAt,
    mode,
    refunded,
    active,
    review,
    gatewayOrder,
    status: status(o),
    publicKey: mode === "razorpay" ? publicKey : undefined,
  };
}
async function owned(customer: string, key: unknown) {
  const query = { _id: id.parse(key), customer };
  const order =
    (await Simulation.findOne(query)) ?? (await Order.findOne(query));
  check(order, "Order not found.", 404);
  return order;
}
commerce.use(
  ["/addresses", "/checkout", "/orders", "/payments"],
  protect,
  role("customer"),
);
commerce.use(buyer);
buyer.get("/addresses", async (_req, res) =>
  res.json(await Address.find({ customer: res.locals.user.id }).sort("-_id")),
);
buyer.post("/addresses", async (req, res) =>
  res.status(201).json(
    await Address.create({
      customer: res.locals.user.id,
      details: addressInput.parse(req.body),
    }),
  ),
);
buyer.patch("/addresses/:id", async (req, res) => {
  const row = await Address.findOneAndUpdate(
    { _id: id.parse(req.params.id), customer: res.locals.user.id },
    { details: addressInput.parse(req.body) },
    { returnDocument: "after" },
  );
  check(row, "Address not found.", 404);
  res.json(row);
});
buyer.delete("/addresses/:id", async (req, res) => {
  await Address.deleteOne({
    _id: id.parse(req.params.id),
    customer: res.locals.user.id,
  });
  res.json({ ok: true });
});
buyer.post("/checkout/quote", async (req, res) => {
  const q = await quote(res.locals.user.id, req.body);
  res.json({ ...q, minutes, mode: gatewayMode });
});
buyer.post("/checkout", async (req, res) => {
  const key = z.string().uuid().parse(req.get("idempotency-key"));
  const digest = z.string().length(64).parse(req.body?.quoteId);
  if (gatewayMode === "simulation") {
    const customer = res.locals.user.id;
    const previous = await Simulation.findOne({ customer, key });
    if (previous) {
      check(previous.quoteId === digest, "Checkout key already used.");
      return res.json(present(previous));
    }
    const q = await quote(customer, req.body);
    check(
      q.quoteId === digest && !q.parts.some((p) => p.issue),
      "Refresh checkout and check delivery options.",
    );
    await Simulation.updateMany(
      { customer, active: true, expiresAt: { $lte: new Date() } },
      {
        $set: {
          active: false,
          paymentStatus: "Expired",
          "parts.$[].status": "Cancelled",
        },
      },
    );
    const demo = await Simulation.create({
      ...q,
      address: undefined,
      key,
      mode: "simulation",
      paymentStatus: "Pending",
      expiresAt: new Date(Date.now() + minutes * 60000),
      parts: q.parts.map((p) => ({
        ...p,
        status: "Reserved",
        history: [{ status: "Reserved", actor: "simulation" }],
      })),
    }).catch(async (e) => {
      if (e.code !== 11000) throw e;
      const retry = await Simulation.findOne({
        customer,
        key,
        quoteId: digest,
      });
      check(retry, "Finish or cancel your pending simulation in My orders.");
      return retry;
    });
    return res.json(present(demo));
  }
  res.json(present(await checkout(res.locals.user.id, key, digest, req.body)));
});
buyer.get("/orders", async (_req, res) => {
  const filter = { customer: res.locals.user.id };
  const [real, demos] = await Promise.all([
    Order.find(filter),
    Simulation.find(filter),
  ]);
  res.json(
    [...real, ...demos]
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .map(present),
  );
});
buyer.post(
  "/payments/simulation",
  rateLimit({ limit: 60, windowMs: 60000 }),
  async (req, res) => {
    check(gatewayMode === "simulation", "Simulation disabled.", 403);
    const data = z
      .object({
        order: id,
        result: z.enum(["Paid", "Failed", "Cancelled", "Refunded", "Advance"]),
        method: z.enum(["UPI", "Credit card", "Debit card"]).optional(),
      })
      .strict()
      .parse(req.body);
    const o = await Simulation.findOne({
      _id: data.order,
      customer: res.locals.user.id,
    });
    check(o, "Order not found.", 404);
    if (o.active) {
      check(
        ["Paid", "Failed", "Cancelled"].includes(data.result),
        "Complete the simulation first.",
      );
      if (data.result !== "Cancelled")
        check(data.method, "Choose a test method.");
      o.active = false;
      o.simulationMethod = data.method;
      o.paymentStatus =
        o.expiresAt.getTime() <= Date.now() ? "Expired" : data.result;
      if (o.paymentStatus === "Paid") o.paidAt = new Date();
      for (const p of o.parts) p.status = o.paidAt ? "Confirmed" : "Cancelled";
    } else if (o.paymentStatus === "Paid" && data.result === "Refunded") {
      o.paymentStatus = "Refunded";
      o.refunded = o.total;
      for (const p of o.parts) {
        p.status = "Cancelled";
        p.refundStatus = "Simulated";
      }
    } else if (o.paymentStatus === "Paid" && data.result === "Advance") {
      for (const p of o.parts) {
        const steps = [
          "Confirmed",
          "Preparing",
          ...(p.method === "Pickup"
            ? ["Ready for pickup"]
            : ["Packed", "Out for delivery"]),
          "Completed",
        ];
        p.status = steps[steps.indexOf(p.status) + 1] ?? p.status;
      }
    } else return res.json(present(o));
    for (const p of o.parts)
      if (p.history.at(-1)?.status !== p.status)
        p.history.push({ status: p.status, actor: "simulation" });
    await o.save();
    res.json(present(o));
  },
);
buyer.get("/orders/:id", async (req, res) => {
  const o = await owned(res.locals.user.id, req.params.id);
  res.json({
    ...present(o),
    parts: o.parts.map((p) => ({
      ...p.toObject(),
      pickupCode:
        o.mode !== "simulation" && p.status === "Ready for pickup"
          ? pickupCode(String(p._id))
          : undefined,
    })),
  });
});
buyer.post("/orders/:id/cancel", async (req, res) => {
  const o = await owned(res.locals.user.id, req.params.id);
  check(o.mode !== "simulation", "Use the simulation controls.", 400);
  if (o.active) {
    if (o.gatewayOrder) await reconcile(o);
    const cancelled = await settle(o.id, "Cancelled");
    check(!cancelled.paidAt, "Payment completed. Review the paid order.");
    return res.json(present(cancelled));
  }
  if (!o.paidAt) return res.json(present(o));
  res.json(
    present(await cancelPart(o.id, id.parse(req.body?.partId), o.customer)),
  );
});
buyer.post("/payments/mock", async (req, res) => {
  const o = await owned(res.locals.user.id, req.body?.order);
  check(
    o.mode === "mock" && gatewayMode === "mock",
    "Mock payment disabled.",
    403,
  );
  const result = z.enum(["Paid", "Failed"]).parse(req.body?.result);
  if (!o.active) return res.json(present(o));
  res.json(present(await settle(o.id, result, "mock_" + o.id)));
});
buyer.post("/payments/verify", async (req, res) => {
  const o = await owned(res.locals.user.id, req.body?.order);
  const payment = z
    .string()
    .regex(/^pay_\w+$/)
    .parse(req.body?.razorpay_payment_id);
  check(
    o.mode === "razorpay" &&
      o.gatewayOrder &&
      o.gatewayOrder === req.body.razorpay_order_id &&
      signed(
        o.gatewayOrder + "|" + payment,
        String(req.body.razorpay_signature),
      ),
    "Invalid payment signature.",
    400,
  );
  res.json(present(await verifyCapture(o, payment)));
});
export const webhook: RequestHandler = async (req, res) => {
  check(
    Buffer.isBuffer(req.body) &&
      signed(req.body, req.get("x-razorpay-signature") || "", true),
    "Invalid webhook signature.",
    400,
  );
  const payload = JSON.parse(req.body.toString("utf8"));
  const p = payload.payload?.payment?.entity;
  if (
    !p?.order_id ||
    ![
      "payment.captured",
      "payment.authorized",
      "payment.failed",
      "order.paid",
    ].includes(payload.event)
  )
    return res.sendStatus(204);
  const o = await Order.findOne({ gatewayOrder: p.order_id, mode: "razorpay" });
  check(o, "Payment order not found.", 404);
  const event = req.get("x-razorpay-event-id") || payload.event + ":" + p.id;
  if (!o.events.includes(event))
    await verifyCapture(
      o,
      z
        .string()
        .regex(/^pay_\w+$/)
        .parse(p.id),
      event,
    );
  res.sendStatus(204);
};
commerce.use("/vendor/orders", seller);
seller.use(protect, role("vendor"));
seller.get("/", async (_req, res) => {
  const vendor = res.locals.user.id;
  const orders = await Order.find({
    "parts.vendor": vendor,
    paidAt: { $exists: true },
  }).sort("-createdAt");
  const notifications = await Notice.find({ vendor });
  res.json(
    orders.map((o) => {
      const part = o.parts.find((p) => p.vendor === vendor)!;
      return {
        id: o.id,
        createdAt: o.createdAt,
        parts: [part],
        total: part.total,
        status: part.status,
        notice: notifications.find((n) => n.order === o.id)?.at,
        address:
          part.method === "Delivery" && part.status !== "Cancelled"
            ? o.address
            : undefined,
      };
    }),
  );
});
seller.patch(
  "/:id/status",
  rateLimit({
    windowMs: 60000,
    limit: 10,
    skip: (req) => !req.body?.code,
    keyGenerator: (_req, res) => res.locals.user.id,
  }),
  async (req, res) => {
    const vendor = res.locals.user.id,
      key = id.parse(req.params.id);
    const o = await Order.findOne({
      _id: key,
      "parts.vendor": vendor,
      paidAt: { $exists: true },
    });
    check(o, "Order not found.", 404);
    const p = o.parts.find((p) => p.vendor === vendor)!;
    if (req.body?.status === "Cancelled")
      await cancelPart(key, String(p._id), vendor, true);
    else
      await transaction(async () => {
        const current = await Order.findById(key).orFail();
        const part = current.parts.id(String(p._id))!;
        const states = [
          "Confirmed",
          "Preparing",
          ...(p.method === "Delivery" ? ["Packed"] : []),
          p.method === "Delivery" ? "Out for delivery" : "Ready for pickup",
          "Completed",
        ];
        check(
          states.includes(part.status) &&
            part.status !== "Completed" &&
            req.body?.status === states[states.indexOf(part.status) + 1],
          "Invalid fulfillment transition.",
        );
        if (part.status === "Ready for pickup")
          check(
            req.body.code === pickupCode(String(part._id)),
            "Enter the customer’s six-digit pickup code.",
            400,
          );
        part.status = req.body.status;
        part.history.push({ status: part.status, actor: vendor });
        await notify(
          current.customer,
          part.name + " · " + part.status,
          "/account/orders/" + current.id,
        );
        await current.save();
        if (part.status === "Completed")
          await enqueue("settlement", current.id + "-" + part._id);
      });
    res.json({ ok: true });
  },
);
commerce.use("/admin", admin);
admin.use(protect, role("admin"));
admin.get(["/orders", "/payments"], async (_req, res) => {
  const orders = await Order.find().sort("-createdAt");
  res.json(orders.map((o) => ({ ...o.toObject(), status: status(o) })));
});
admin.get("/commissions", async (_req, res) =>
  res.json({ defaultBps, rates: await Rate.find() }),
);
admin.post("/commissions", async (req, res) => {
  const { vendor, bps } = z
    .object({
      vendor: id.or(z.literal("global")),
      bps: z.number().int().min(0).max(10000),
    })
    .parse(req.body);
  res.json(
    await Rate.findOneAndUpdate(
      { vendor },
      { bps },
      { upsert: true, returnDocument: "after" },
    ),
  );
});
admin.post("/payments/:id/reconcile", async (req, res) => {
  const o = await Order.findById(id.parse(req.params.id));
  check(o, "Order not found.", 404);
  res.json(present(await reconcile(o)));
});
