import { z } from "zod";
import { Order, type Purchase } from "./orderModels.js";
import { Ledger, ReturnCase, audit, enqueue } from "./operationsModels.js";
import { check, id } from "./quote.js";
import { transaction } from "./orders.js";
import { Listing } from "./marketModels.js";
import { notify, notifyAdmins } from "./notifications.js";
import { refund } from "./gateway.js";
export const days = z.coerce
  .number()
  .int()
  .min(1)
  .max(365)
  .parse(process.env.RETURN_WINDOW_DAYS || 7);
type Part = Purchase["parts"][number];
export function deadline(p: Part) {
  const date = p.history.find((h) => h.status === "Completed")?.at;
  return date ? new Date(date.getTime() + days * 86400000) : null;
}
const open = [
  "Requested",
  "Approved",
  "Disputed",
  "Refund pending",
  "Refund failed",
];
const share = (value: number, units: number, total: number) =>
  Number(
    (BigInt(value) * BigInt(units) + BigInt(Math.floor(total / 2))) /
      BigInt(total),
  );
export async function syncLedger(o: Purchase, p: Part) {
  const end = deadline(p);
  if (!end) return;
  const part = String(p._id);
  const held = await ReturnCase.exists({ part, status: { $in: open } });
  const net = p.earnings - p.returnedAmount + p.returnedCommission;
  const status =
    net <= 0
      ? "Reversed"
      : held
        ? "Held"
        : end.getTime() > Date.now()
          ? "Pending"
          : "Eligible";
  const row = await Ledger.findOne({ part });
  if (row && ["Settled", "Processing"].includes(row.status)) return;
  const values = {
    vendor: p.vendor,
    name: p.name,
    order: o.id,
    part,
    eligibleAt: end,
    status,
    net,
    gross: p.total - p.returnedAmount,
    commission: p.commission - p.returnedCommission,
  };
  const record = row || new Ledger(values);
  if (!row || row.status !== status || row.net !== net) {
    record.set(values);
    record.history.push({ action: status, actor: "system" });
    await record.save();
  }
}
export async function calculateLedger(order: string) {
  await transaction(async () => {
    const o = await Order.findById(order).orFail();
    for (const p of o.parts)
      if (p.status === "Completed") await syncLedger(o, p);
  });
}
export async function payLedger(key: string, actor: string) {
  return transaction(async () => {
    const row = await Ledger.findById(key);
    check(row, "Settlement not found.", 404);
    if (["Settled", "Processing"].includes(row.status)) return row;
    check(
      row.status === "Eligible" &&
        row.eligibleAt &&
        row.eligibleAt <= new Date() &&
        !(await ReturnCase.exists({ part: row.part, status: { $in: open } })),
      "This settlement is not eligible.",
    );
    row.status = "Processing";
    row.history.push({ action: "Processing", actor });
    await enqueue("payout", key);
    await audit(actor, "Settlement requested", key);
    return row.save();
  });
}
export async function finishPayout(key: string) {
  await transaction(async () => {
    const row = await Ledger.findById(key).orFail();
    if (row.status !== "Processing") return;
    const actor = row.history.at(-1)!.actor;
    row.status = "Settled";
    row.paidAt = new Date();
    row.history.push({ action: "Simulated payout", actor });
    await audit(actor, "Settlement simulated", row.id);
    await notify(
      row.vendor,
      "Simulated settlement recorded",
      "/vendor/settlements",
    );
    return row.save();
  });
}
const reason = z.string().trim().min(3).max(600);
export async function requestReturn(customer: string, body: unknown) {
  const dto = z
    .object({
      order: id,
      part: id,
      item: id,
      quantity: z.number().int().min(1).max(99),
      reason,
    })
    .parse(body);
  return transaction(async () => {
    const o = await Order.findOne({ _id: dto.order, customer });
    const p = o?.parts.id(dto.part);
    const line = p?.items.find((i) => i.item === dto.item);
    check(o && o.paidAt && p && line, "Purchase not found.", 404);
    const end = deadline(p);
    check(
      p.status === "Completed" && end && end > new Date(),
      "Return window closed or order incomplete.",
    );
    check(
      dto.quantity + line.returned <= line.quantity,
      "Quantity exceeds remaining units.",
    );
    check(
      !(await ReturnCase.exists({
        part: dto.part,
        status: { $in: [...open, "Rejected"] },
      })),
      "Resolve the existing return for this store first.",
    );
    check(
      !(await Ledger.exists({ part: dto.part, status: "Settled" })),
      "Already settled.",
    );
    // Proportional shares over stable invoice line offsets keep rounding deterministic, even for one-unit returns.
    const start =
      p.items
        .slice(0, p.items.indexOf(line))
        .reduce((n, i) => n + i.amount, 0) +
      line.unit * line.returned;
    const finish = start + line.unit * dto.quantity;
    const allocation = (n: number) =>
      share(n, finish, p.subtotal) - share(n, start, p.subtotal);
    const merchandise = allocation(p.subtotal - p.discount);
    const commissionAt = (value: number) =>
      p.subtotal === p.discount
        ? 0
        : share(
            p.commission,
            share(p.subtotal - p.discount, value, p.subtotal),
            p.subtotal - p.discount,
          );
    const delivery = p.items.every(
      (i) =>
        i.returned + (i.item === dto.item ? dto.quantity : 0) === i.quantity,
    )
      ? p.delivery
      : 0;
    const amount = merchandise + delivery;
    check(
      amount + p.returnedAmount <= p.total && o.refunded + amount <= o.total,
      "Refund exceeds paid amount.",
    );
    const r = await ReturnCase.create({
      ...dto,
      customer,
      vendor: p.vendor,
      name: line.name,
      amount,
      commission: commissionAt(finish) - commissionAt(start),
      merchandise,
      delivery,
      status: "Requested",
      history: [{ action: "Requested", actor: customer, reason: dto.reason }],
    });
    p.returnRevision++;
    await o.save();
    await syncLedger(o, p);
    await audit(customer, "Return requested", r.id);
    await notify(
      p.vendor,
      "Return requested · " + line.name,
      "/vendor/returns",
    );
    return r;
  });
}
export async function decideReturn(
  key: string,
  actor: string,
  role: string,
  body: unknown,
) {
  const dto = z
    .object({
      action: z.enum([
        "Approve",
        "Reject",
        "Dispute",
        "Accept",
        "Decline",
        "Receive",
        "Retry",
      ]),
      reason,
      restock: z.boolean().optional(),
    })
    .parse(body);
  return transaction(async () => {
    const r = await ReturnCase.findById(key);
    check(
      r &&
        (role === "admin" ||
          (role === "vendor" && r.vendor === actor) ||
          (role === "customer" && r.customer === actor)),
      "Return not found.",
      404,
    );
    const o = await Order.findById(r.order).orFail(),
      p = o.parts.id(r.part)!;
    const action = dto.action;
    if (
      role === "vendor" &&
      r.status === "Requested" &&
      ["Approve", "Reject"].includes(action)
    )
      r.status = action === "Approve" ? "Approved" : "Rejected";
    else if (
      role === "customer" &&
      r.status === "Rejected" &&
      action === "Accept"
    )
      r.status = "Declined";
    else if (
      role === "customer" &&
      r.status === "Rejected" &&
      action === "Dispute"
    ) {
      check(deadline(p)! > new Date(), "Dispute window has closed.");
      r.status = "Disputed";
      await notifyAdmins("Return disputed · " + r.name, "/admin/returns");
    } else if (
      role === "admin" &&
      r.status === "Disputed" &&
      ["Approve", "Decline"].includes(action)
    )
      r.status = action === "Approve" ? "Approved" : "Declined";
    else if (
      (role === "vendor" || role === "admin") &&
      r.status === "Approved" &&
      action === "Receive"
    ) {
      r.restocked = !!dto.restock;
      if (r.restocked) {
        const changed = await Listing.updateOne(
          { _id: r.item, vendor: r.vendor },
          {
            $inc: { stock: r.quantity },
            $push: {
              movements: {
                delta: r.quantity,
                at: new Date(),
                reason: "Return " + r.id,
              },
            },
          },
        );
        check(changed.modifiedCount, "Listing unavailable for restock.");
      }
      r.status = "Refund pending";
    } else if (
      role === "admin" &&
      r.status === "Refund failed" &&
      action === "Retry"
    )
      r.status = "Refund pending";
    else check(false, "This return action is not allowed.", 409);
    r.history.push({ actor, action: r.status, reason: dto.reason });
    await r.save();
    p.returnRevision++;
    await o.save();
    await syncLedger(o, p);
    await audit(actor, "Return · " + action, r.id);
    if (r.status === "Refund pending")
      await enqueue("return", r.id + "-" + r.history.length);
    if (actor !== r.customer)
      await notify(r.customer, r.name + " · " + r.status, "/account/returns");
    if (actor !== r.vendor)
      await notify(r.vendor, r.name + " · " + r.status, "/vendor/returns");
    return r;
  });
}
export async function refundReturn(key: string) {
  const r = await ReturnCase.findById(key).orFail();
  if (r.status !== "Refund pending") return;
  const order = await Order.findById(r.order).orFail();
  let reference = "mock_" + r.id;
  if (order.mode === "razorpay" && r.amount) {
    const result = await refund(
      order.paymentId!,
      r.amount,
      r.id,
      r.refundId || undefined,
    );
    check(
      result.payment_id === order.paymentId && result.amount === r.amount,
      "Refund mismatch.",
    );
    reference = result.id;
    if (result.status !== "processed") {
      await ReturnCase.updateOne(
        { _id: r.id, status: "Refund pending" },
        { refundId: reference },
      );
      throw Error("Provider refund not processed");
    }
  }
  await transaction(async () => {
    const current = await ReturnCase.findById(key).orFail();
    if (current.status !== "Refund pending") return;
    const o = await Order.findById(r.order).orFail(),
      p = o.parts.id(r.part)!,
      line = p.items.find((i) => i.item === r.item)!;
    check(
      o.refunded + r.amount <= o.total &&
        p.returnedAmount + r.amount <= p.total &&
        line.returned + r.quantity <= line.quantity,
      "Duplicate refund blocked.",
    );
    line.returned += r.quantity;
    p.returnedAmount += r.amount;
    p.returnedCommission += r.commission;
    p.returnedDelivery += r.delivery;
    o.refunded += r.amount;
    o.paymentStatus =
      o.refunded === o.total ? "Refunded" : "Partially refunded";
    current.status = "Refunded";
    current.refundId = reference;
    current.history.push({ action: "Refunded", actor: "system" });
    await current.save();
    await o.save();
    await syncLedger(o, p);
    await audit("system", "Return refunded", r.id);
    await notify(r.customer, r.name + " · Refunded", "/account/returns");
    await notify(r.vendor, "Refund complete · " + r.name, "/vendor/returns");
  });
}
