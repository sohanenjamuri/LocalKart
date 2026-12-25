import mongoose from "mongoose";
import { Listing } from "./marketModels.js";
import { Order, Notice, type Purchase } from "./orderModels.js";
import { Basket } from "./shopping.js";
import { quote, check, minutes } from "./quote.js";
import * as gateway from "./gateway.js";
import { Offer } from "./discounts.js";
import { notify } from "./notifications.js";
import { enqueue, audit } from "./operationsModels.js";
export const transaction = <T>(fn: () => Promise<T>) =>
  mongoose.connection.transaction(fn, { readPreference: "primary" });
export async function checkout(
  customer: string,
  key: string,
  quoteId: string,
  input: unknown,
) {
  const previous = await Order.findOne({ customer, key });
  if (previous) {
    check(previous.quoteId === quoteId, "Checkout key already used.");
    return previous;
  }
  let order: Purchase;
  try {
    order = await transaction(async () => {
      const q = await quote(customer, input);
      // Serialize competing uses of a limited code so transaction retries recheck both limits.
      if (q.coupon)
        check(
          (await Offer.updateOne({ code: q.coupon }, { $inc: { revision: 1 } }))
            .modifiedCount,
          "Offer no longer available.",
        );
      check(
        q.quoteId === quoteId,
        "Cart or prices changed. Refresh the quote.",
      );
      check(
        !q.parts.some((p) => p.issue),
        "Check delivery and pickup options.",
      );
      const o = await Order.create({
        ...q,
        parts: q.parts.map((p) => ({
          ...p,
          history: [{ status: "Reserved", actor: customer }],
        })),
        key,
        mode: gateway.gatewayMode,
        expiresAt: new Date(Date.now() + minutes * 60000),
        paymentStatus: "Pending",
      });
      for (const p of o.parts)
        for (const i of p.items) {
          const updated = await Listing.updateOne(
            {
              _id: i.item,
              vendor: p.vendor,
              status: "published",
              blocked: false,
              $expr: {
                $gte: [{ $subtract: ["$stock", "$reserved"] }, i.quantity],
              },
            },
            { $inc: { reserved: i.quantity } },
          );
          check(
            updated.modifiedCount,
            "Stock changed. Please check your cart.",
          );
        }
      return o;
    });
  } catch (err) {
    const duplicate = await Order.findOne({ customer, key });
    if (duplicate) {
      check(duplicate.quoteId === quoteId, "Checkout key already used.");
      return duplicate;
    }
    if ((err as { code: number }).code === 11000)
      check(false, "Finish or cancel your existing pending order first.");
    throw err;
  }
  if (order.mode === "razorpay") {
    try {
      const intent = await gateway.createIntent(order.total, order.id);
      check(
        intent.amount === order.total &&
          intent.currency === "INR" &&
          /^order_\w+$/.test(intent.id),
        "Invalid payment intent.",
      );
      await Order.updateOne(
        { _id: order.id },
        { $set: { gatewayOrder: intent.id } },
      );
    } catch {
      await settle(order.id, "Failed");
      check(false, "Unable to start test payment. Reservations released.", 502);
    }
    return Order.findById(order.id).orFail();
  }
  return order;
}
export async function settle(
  orderId: string,
  outcome: "Paid" | "Failed" | "Expired" | "Cancelled" | "Authorized",
  paymentId?: string,
  event?: string,
) {
  return transaction(async () => {
    const order = await Order.findById(orderId).orFail();
    if (event && order.events.includes(event)) return order;
    if (event) order.events.push(event);
    if (outcome === "Paid" && order.paymentId === paymentId && order.paidAt)
      return event ? order.save() : order;
    const expired = order.expiresAt.getTime() <= Date.now();
    if (!order.active || (expired && outcome === "Paid")) {
      if (outcome === "Paid" && paymentId && paymentId !== order.paymentId) {
        order.review = "Unallocated capture. Review and refund manually.";
        if (!order.extraPayments.includes(paymentId))
          order.extraPayments.push(paymentId);
      }
      if (!order.active) return order.save();
    }
    if (outcome === "Authorized" && !expired) {
      order.paymentStatus = outcome;
      return order.save();
    }
    const paid = outcome === "Paid" && !expired;
    for (const part of order.parts) {
      for (const line of part.items) {
        const result = await Listing.updateOne(
          {
            _id: line.item,
            reserved: { $gte: line.quantity },
            stock: { $gte: line.quantity },
          },
          {
            $inc: {
              reserved: -line.quantity,
              stock: paid ? -line.quantity : 0,
            },
            ...(paid
              ? {
                  $push: {
                    movements: {
                      at: new Date(),
                      reason: "Order " + order.id,
                      delta: -line.quantity,
                    },
                  },
                }
              : {}),
          },
        );
        check(result.modifiedCount, "Reservation mismatch.");
      }
      part.status = paid ? "Confirmed" : "Cancelled";
      part.history.push({ status: part.status, actor: "system" });
      if (paid) {
        part.expectedAt = new Date(
          Date.now() + (part.method === "Pickup" ? 30 : 60) * 60000,
        );
        await notify(
          part.vendor,
          "New paid order · " + part.name,
          "/vendor/orders",
        );
        for (const line of part.items) {
          const listing = await Listing.findById(line.item);
          if (
            listing &&
            listing.stock! - listing.reserved <= (listing.threshold ?? 0)
          )
            await notify(
              part.vendor,
              "Low stock · " + line.sku,
              "/vendor/inventory?stock=restock",
            );
        }
      }
      part.reversed = !paid;
      if (paid)
        await Notice.create({
          vendor: part.vendor,
          order: order.id,
          at: new Date(),
        });
    }
    order.active = false;
    order.paymentStatus = expired ? "Expired" : outcome;
    await notify(
      order.customer,
      "Payment · " + order.paymentStatus,
      "/account/orders/" + order.id,
    );
    if (paid) {
      order.paymentId = paymentId;
      order.paidAt = new Date();
      await enqueue("invoice", order.id);
      await enqueue("confirmation", order.id);
      await Basket.updateOne(
        { customer: order.customer, __v: order.basketVersion },
        { $set: { lines: [], coupon: "", pickup: [] }, $inc: { __v: 1 } },
      );
    }
    return order.save();
  });
}
export async function verifyCapture(
  o: Purchase,
  payment: string,
  event?: string,
) {
  const p = await gateway.fetchPayment(payment);
  check(
    p.id === payment &&
      p.order_id === o.gatewayOrder &&
      p.currency === "INR" &&
      p.amount === o.total,
    "Payment details mismatch.",
    400,
  );
  if (p.status === "captured" && p.captured)
    return settle(o.id, "Paid", payment, event);
  if (p.status === "authorized")
    return settle(o.id, "Authorized", payment, event);
  if (p.status === "failed") return settle(o.id, "Failed", payment, event);
  return o;
}
export async function reconcile(order: Purchase) {
  if (!order.gatewayOrder || order.mode !== "razorpay") return order;
  const result = await gateway.payments(order.gatewayOrder);
  const best =
    result.items.find((p) => p.status === "captured") ||
    result.items.find((p) => p.status === "authorized");
  if (best) return verifyCapture(order, best.id);
  return order;
}
export async function cancelPart(
  id: string,
  partId: string,
  owner: string,
  isVendor = false,
) {
  const order = await transaction(async () => {
    const o = await Order.findById(id);
    const part = o?.parts.id(partId);
    check(
      o && part && (isVendor ? part.vendor === owner : o.customer === owner),
      "Order not found.",
      404,
    );
    if (part.status === "Cancelled") return o;
    check(
      !!o.paidAt && part.status === "Confirmed",
      "Only confirmed, unprepared orders can be cancelled.",
    );
    for (const i of part.items)
      await Listing.updateOne(
        { _id: i.item },
        {
          $inc: { stock: i.quantity },
          $push: {
            movements: {
              at: new Date(),
              delta: i.quantity,
              reason: "Cancellation " + id,
            },
          },
        },
      );
    part.status = "Cancelled";
    await audit(owner, "Cancellation requested", String(part._id));
    part.history.push({ status: part.status, actor: owner });
    await notify(
      o.customer,
      part.name + " · Cancelled",
      "/account/orders/" + o.id,
    );
    await notify(
      part.vendor,
      "Order cancelled · " + part.name,
      "/vendor/orders",
    );
    part.reversed = true;
    part.refundStatus = "Pending";
    return o.save();
  });
  return processRefund(order, partId);
}
async function processRefund(o: Purchase, partId: string) {
  const p = o.parts.id(partId)!;
  if (p.refundStatus !== "Pending") return o;
  let refundId = "mock_" + partId,
    processed = true;
  if (o.mode === "razorpay" && p.total) {
    const r = await gateway.refund(
      o.paymentId!,
      p.total,
      partId,
      p.refundId || undefined,
    );
    check(
      r.payment_id === o.paymentId && r.amount === p.total,
      "Refund mismatch.",
    );
    refundId = r.id;
    processed = r.status === "processed";
    if (r.status === "failed") {
      await Order.updateOne(
        { _id: o.id, "parts._id": partId },
        {
          $set: {
            "parts.$.refundStatus": "Failed",
            review: "Refund needs review",
          },
        },
      );
      return Order.findById(o.id).orFail();
    }
  }
  return transaction(async () => {
    const current = await Order.findById(o.id).orFail();
    const part = current.parts.id(partId)!;
    if (part.refundStatus !== "Pending") return current;
    part.refundId = refundId;
    if (processed) {
      part.refundStatus = "Refunded";
      await notify(
        current.customer,
        part.name + " · Refunded",
        "/account/orders/" + current.id,
      );
      current.refunded += part.total;
      await audit("system", "Cancellation refunded", partId);
      current.paymentStatus =
        current.refunded === current.total ? "Refunded" : "Partially refunded";
    }
    return current.save();
  });
}
export async function sweep() {
  const pending = await Order.find({
    $or: [{ active: true }, { "parts.refundStatus": "Pending" }],
  }).sort("expiresAt");
  for (const o of pending) {
    try {
      if (o.active) {
        if (o.gatewayOrder) await reconcile(o).catch(() => undefined);
        if (o.expiresAt.getTime() <= Date.now()) await settle(o.id, "Expired");
      } else
        for (const p of o.parts)
          if (p.refundStatus === "Pending")
            await processRefund(o, String(p._id));
    } catch {
      console.warn("Order requires retry", o.id);
    }
  }
}
