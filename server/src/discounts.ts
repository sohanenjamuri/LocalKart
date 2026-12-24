import { Schema, model } from "mongoose";
import { Order } from "./orderModels.js";
export const Offer = model(
  "Offer",
  new Schema({
    code: { type: String, required: true, unique: true },
    percent: Number,
    fixed: Number,
    minimum: Number,
    cap: Number,
    expires: Date,
    vendor: String,
    limit: Number,
    perCustomer: Number,
    disabled: { type: Boolean, default: false },
    revision: { type: Number, default: 0 },
  }),
);
export async function discountFor(
  code: string | null | undefined,
  customer: string,
  amounts: { vendor: string; subtotal: number }[],
) {
  if (!code) return null;
  const o = await Offer.findOne({
    code,
    disabled: { $ne: true },
    expires: { $gt: new Date() },
  });
  if (!o) return null;
  const eligible = amounts
    .filter((p) => !o.vendor || p.vendor === o.vendor)
    .reduce((sum, p) => sum + p.subtotal, 0);
  if (!eligible || eligible < Math.round((o.minimum || 0) * 100)) return null;
  const where = {
    coupon: code,
    $or: [{ active: true }, { paidAt: { $exists: true } }],
  };
  if (o.limit && (await Order.countDocuments(where)) >= o.limit) return null;
  if (
    o.perCustomer &&
    (await Order.countDocuments({ ...where, customer })) >= o.perCustomer
  )
    return null;
  const value = o.fixed
    ? Math.round(o.fixed * 100)
    : Math.round((eligible * (o.percent || 0)) / 100);
  const discount = Math.min(
    value,
    Math.round((o.cap ?? Infinity) * 100),
    eligible,
  );
  if (!discount) return null;
  return { discount, eligible, vendor: o.vendor };
}
