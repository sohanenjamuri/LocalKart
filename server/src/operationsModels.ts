import { model, Schema } from "mongoose";
const text = { type: String, required: true } as const;
const number = { type: Number, required: true } as const;
const history = new Schema(
  {
    action: text,
    actor: text,
    reason: String,
    at: { type: Date, default: Date.now },
  },
  { _id: false },
);
const options = { timestamps: true, optimisticConcurrency: true } as const;
export const Audit = model(
  "AuditLog",
  new Schema({
    actor: text,
    action: text,
    target: text,
    at: { type: Date, default: Date.now, index: true },
  }),
);
export async function audit(actor: string, action: string, target: string) {
  await Audit.create({ actor, action, target });
}
export const ReturnCase = model(
  "ReturnCase",
  new Schema(
    {
      order: text,
      part: text,
      vendor: text,
      customer: text,
      item: text,
      name: text,
      quantity: number,
      amount: number,
      commission: number,
      merchandise: number,
      delivery: number,
      status: text,
      reason: text,
      history: [history],
      restocked: Boolean,
      refundId: String,
    },
    options,
  )
    .index({ part: 1, status: 1 })
    .index({ customer: 1, createdAt: -1 })
    .index({ vendor: 1, createdAt: -1 }),
);
export const Ledger = model(
  "Settlement",
  new Schema(
    {
      order: text,
      part: { ...text, unique: true },
      vendor: text,
      name: text,
      status: text,
      gross: number,
      commission: number,
      net: number,
      eligibleAt: Date,
      paidAt: Date,
      history: [history],
    },
    options,
  ),
);
export const Ticket = model(
  "Ticket",
  new Schema(
    {
      owner: text,
      subject: text,
      status: text,
      messages: [
        { sender: text, body: text, at: { type: Date, default: Date.now } },
      ],
    },
    options,
  ).index({ owner: 1, updatedAt: -1 }),
);
export const Invoice = model(
  "Invoice",
  new Schema(
    {
      order: { ...text, unique: true },
      bytes: { type: Buffer, required: true },
    },
    options,
  ),
);
export const Task = model(
  "BackgroundTask",
  new Schema(
    {
      key: { ...text, unique: true },
      kind: text,
      reference: text,
      state: { type: String, default: "waiting" },
      attempts: { type: Number, default: 0 },
      after: { type: Date, default: Date.now },
      completedAt: Date,
    },
    options,
  ).index({ state: 1, after: 1 }),
);
export async function enqueue(kind: string, reference: string) {
  if (
    process.env.NODE_ENV === "production" &&
    process.env.HOSTED_PROFILE === "limited" &&
    ["notification", "confirmation", "verify", "reset"].includes(kind)
  )
    return;
  const key = kind + "-" + reference;
  await Task.updateOne(
    { key },
    { $setOnInsert: { key, kind, reference } },
    { upsert: true },
  );
}
