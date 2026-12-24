import { env } from "./config.js";
import { User } from "./models.js";
import mongoose from "mongoose";
import { z } from "zod";
import bcrypt from "bcrypt";
import { password } from "./auth.js";
const email = z.email().parse(process.env.ADMIN_EMAIL).toLowerCase();
const hash = await bcrypt.hash(password.parse(process.env.ADMIN_PASSWORD), 12);
await mongoose.connect(
  process.argv.includes("--local")
    ? "mongodb://127.0.0.1:27018/localkart?replicaSet=rs0"
    : env.MONGODB_URI,
);
try {
  await User.create({
    name: "Administrator",
    email,
    password: hash,
    role: "admin",
    verified: true,
  });
} finally {
  await mongoose.disconnect();
}
