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
    expires: { type: Date, required: true, expires: 0 },
  }),
);
