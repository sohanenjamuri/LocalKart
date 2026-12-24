import { env } from "./config.js";
import { User } from "./models.js";
import { Category } from "./marketModels.js";
import mongoose from "mongoose";
import { randomBytes } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import bcrypt from "bcrypt";
if (
  env.NODE_ENV !== "development" ||
  ![
    "mongodb://127.0.0.1:27017/localkart",
    "mongodb://127.0.0.1:27018/localkart?replicaSet=rs0",
  ].includes(env.MONGODB_URI)
)
  throw Error("Local development only");
await mongoose.connect("mongodb://127.0.0.1:27018/localkart?replicaSet=rs0");
try {
  const email = "admin@localkart.test";
  if (!(await User.exists({ email }))) {
    const password = randomBytes(20).toString("base64url");
    const dir = new URL("../../.local/", import.meta.url);
    await mkdir(dir, { recursive: true });
    await writeFile(
      new URL("demo-admin.json", dir),
      JSON.stringify({ email, password }, null, 2),
      { mode: 0o600, flag: "wx" },
    );
    await User.create({
      email,
      name: "Local Admin",
      role: "admin",
      password: await bcrypt.hash(password, 12),
      verified: true,
    });
  }
  for (const name of [
    "Groceries",
    "Electronics",
    "Home & kitchen",
    "Clothing",
    "Books",
    "Personal care",
  ])
    await Category.updateOne(
      { key: name.toLowerCase() },
      { $setOnInsert: { name, active: true } },
      { upsert: true },
    );
  console.log("Local categories and admin ready");
} finally {
  await mongoose.disconnect();
}
