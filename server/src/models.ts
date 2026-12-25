import { Schema, model } from "mongoose";
export const User = model(
  "User",
  new Schema(
    {
      name: { type: String, required: true },
      email: { type: String, required: true, unique: true },
      password: { type: String, required: true, select: false },
      role: {
        type: String,
        enum: ["customer", "vendor", "admin"],
        required: true,
      },
      verified: { type: Boolean, default: false },
      phone: String,
      gender: String,
      pendingEmail: String,
      avatarCloudId: { type: String, select: false },
      avatar: { type: Buffer, select: false },
      priceAlerts: { type: Boolean, default: true },
      dark: { type: Boolean, default: false },
      language: { type: String, default: "en" },
      emailUpdates: { type: Boolean, default: true },
      suspended: { type: Boolean, default: false },
      version: { type: Number, default: 0 },
      verifyHash: String,
      verifyUntil: Date,
      resetHash: String,
      resetUntil: Date,
    },
    { timestamps: true },
  ),
);
export const Session = model(
  "Session",
  new Schema({
    user: { type: Schema.Types.ObjectId, required: true, index: true },
    hash: { type: String, required: true, unique: true },
    device: String,
    started: { type: Date, default: Date.now },
    expires: { type: Date, required: true, expires: 0 },
  }),
);
