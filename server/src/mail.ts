import { randomBytes, createHash, createHmac } from "node:crypto";
import { enqueue } from "./operationsModels.js";
import nodemailer from "nodemailer";
import { env, limited } from "./config.js";
import { User } from "./models.js";
import { mkdir, writeFile } from "node:fs/promises";
export const digest = (token: string) =>
  createHash("sha256").update(token).digest("hex");
export async function sendLink(
  email: string,
  type: "verify" | "reset",
  pendingEmail?: string,
  version?: number,
) {
  if (limited) return;
  const seed = randomBytes(32).toString("hex");
  const token = linkToken(seed);
  const result = await User.updateOne(
    {
      email,
      suspended: false,
      ...(pendingEmail
        ? { version }
        : type === "verify"
          ? { verified: false, pendingEmail: { $exists: false } }
          : {}),
    },
    {
      [type + "Hash"]: digest(token),
      ...(pendingEmail ? { pendingEmail } : {}),
      [type + "Until"]: new Date(
        Date.now() + (type === "verify" ? 86400000 : 1800000),
      ),
    },
  );
  if (!result.matchedCount) return;
  if (env.SMTP_HOST) {
    const user = await User.findOne({ email }).select("_id").orFail();
    await enqueue(type, user.id + "-" + seed);
    return;
  }
  await deliverLink(pendingEmail || email, type, token);
}
function linkToken(seed: string) {
  return createHmac("sha256", env.JWT_REFRESH_SECRET)
    .update("email-link:" + seed)
    .digest("hex");
}
export async function queuedLink(type: "verify" | "reset", reference: string) {
  const [id, seed] = reference.split("-");
  const token = linkToken(seed);
  const user = await User.findOne({
    _id: id,
    [type + "Hash"]: digest(token),
    [type + "Until"]: { $gt: new Date() },
    suspended: false,
  });
  if (user)
    await deliverLink(
      (type === "verify" && user.pendingEmail) || user.email,
      type,
      token,
    );
}
async function deliverLink(
  email: string,
  type: "verify" | "reset",
  token: string,
) {
  const text =
    env.CLIENT_URL +
    "/" +
    (type === "verify" ? "verify-email" : "reset-password") +
    "#" +
    token;
  const subject =
    type === "verify"
      ? "Verify your LocalKart email"
      : "Reset your LocalKart password";
  return deliver(email, subject, text, type);
}
export async function deliver(
  email: string,
  subject: string,
  text: string,
  type: string,
) {
  if (limited) throw Error("Email delivery disabled");
  if (!env.SMTP_HOST) {
    const dir = new URL("../../.local/mail/", import.meta.url);
    await mkdir(dir, { recursive: true });
    await writeFile(new URL(digest(email) + "-" + type + ".txt", dir), text, {
      mode: 0o600,
    });
    return;
  }
  await nodemailer
    .createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_PORT === 465,
      auth: env.SMTP_USER
        ? { user: env.SMTP_USER, pass: env.SMTP_PASS }
        : undefined,
    })
    .sendMail({
      from: env.SMTP_FROM,
      to: email,
      subject,
      text,
      messageId: "<" + digest(email + text) + "@localkart.local>",
    });
}
