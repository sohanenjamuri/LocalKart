import mongoose, { Schema, model } from "mongoose";
mongoose.set("transactionAsyncLocalStorage", true);
const str = { type: String, required: true } as const;
const num = { type: Number, required: true } as const;
const destination = new Schema(
  {
    label: String,
    name: str,
    phone: str,
    address: str,
    pin: str,
    latitude: num,
    longitude: num,
  },
  { _id: false },
);
export const Address = model(
  "Address",
  new Schema({
    customer: { ...str, index: true },
    details: { type: destination, required: true },
  }),
);
export const Rate = model(
  "CommissionRate",
  new Schema(
    { vendor: { ...str, unique: true }, bps: num },
    { timestamps: true },
  ),
);
const line = new Schema(
  {
    item: str,
    sku: str,
    category: String,
    name: str,
    variant: String,
    unit: num,
    quantity: num,
    returned: { type: Number, default: 0 },
    amount: num,
  },
  { _id: false },
);
const child = new Schema({
  vendor: str,
  name: str,
  distanceKm: Number,
  storeAddress: str,
  method: str,
  items: [line],
  subtotal: num,
  discount: num,
  delivery: num,
  total: num,
  rateBps: num,
  commission: num,
  earnings: num,
  status: str,
  history: [
    {
      _id: false,
      status: str,
      actor: str,
      at: { type: Date, default: Date.now },
    },
  ],
  expectedAt: Date,
  refundId: String,
  refundStatus: String,
  returnedAmount: { type: Number, default: 0 },
  returnedCommission: { type: Number, default: 0 },
  returnedDelivery: { type: Number, default: 0 },
  returnRevision: { type: Number, default: 0 },
  reversed: { type: Boolean, default: false },
});
const order = new Schema(
  {
    customer: str,
    key: str,
    quoteId: str,
    active: { type: Boolean, default: true },
    expiresAt: { type: Date, required: true },
    basketVersion: num,
    address: destination,
    coupon: String,
    subtotal: num,
    discount: num,
    delivery: num,
    total: num,
    parts: [child],
    mode: str,
    simulationMethod: String,
    paymentStatus: str,
    gatewayOrder: String,
    paymentId: String,
    paidAt: Date,
    refunded: { type: Number, default: 0 },
    events: [String],
    review: String,
    extraPayments: [String],
    notifiedAt: Date,
  },
  { timestamps: true, optimisticConcurrency: true },
);
order.index({ customer: 1, key: 1 }, { unique: true });
order.index(
  { customer: 1, active: 1 },
  { unique: true, partialFilterExpression: { active: true } },
);
order.index({ gatewayOrder: 1 }, { unique: true, sparse: true });
order.index({ active: 1, expiresAt: 1 });
order.index({ "parts.vendor": 1, createdAt: -1 });
export const Order = model("Order", order);
// Simulations never enter inventory, vendor fulfillment, invoicing or payout queries.
export const Simulation = model("Simulation", order);
export type Purchase = InstanceType<typeof Order>;
export const Notice = model(
  "OrderNotice",
  new Schema({ vendor: str, order: str, at: Date }).index(
    { vendor: 1, order: 1 },
    { unique: true },
  ),
);
export function status(o: Purchase) {
  if (o.active) return "Awaiting payment";
  if (o.review && !o.paidAt) return "Payment review";
  if (!o.paidAt) return o.paymentStatus;
  const states = new Set(o.parts.map((p) => p.status));
  if (states.size === 1) return o.parts[0].status;
  if (states.has("Cancelled")) return "Partially cancelled";
  return "Partially fulfilled";
}
