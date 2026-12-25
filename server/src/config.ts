import { fileURLToPath } from "node:url";
import { checkHosted } from "./production.js";
import dotenv from "dotenv";
import { z } from "zod";
dotenv.config({
  path: fileURLToPath(new URL("../../.env", import.meta.url)),
  quiet: true,
});
import { existsSync } from "node:fs";
if (
  process.env.NODE_ENV === "development" &&
  process.env.MONGODB_URI?.includes("127.0.0.1:27018/") &&
  !process.env.REDIS_URL &&
  existsSync(new URL("../../.local/redis/runtime/", import.meta.url))
)
  process.env.REDIS_URL = "redis://127.0.0.1:6381";
const duration = z
  .string()
  .regex(/^[1-9]\d*[smhd]$/)
  .transform(
    (v) =>
      Number(v.slice(0, -1)) * { s: 1, m: 60, h: 3600, d: 86400 }[v.slice(-1)]!,
  );
export const env = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]),
    PORT: z.coerce.number().int().positive(),
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
    MONGODB_URI: z.string().regex(/^mongodb(\+srv)?:\/\//),
    REDIS_URL: z.string().default(""),
    CLIENT_URL: z.url(),
    JWT_ACCESS_SECRET: z.string().min(32),
    JWT_REFRESH_SECRET: z.string().min(32),
    JWT_ACCESS_EXPIRY: duration,
    JWT_REFRESH_EXPIRY: duration,
    COOKIE_DOMAIN: z.string().optional(),
    SMTP_HOST: z.string().optional(),
    SMTP_PORT: z.coerce.number().default(587),
    SMTP_USER: z.string().optional(),
    SMTP_PASS: z.string().optional(),
    MONITOR_TOKEN: z.string().optional(),
    SMTP_FROM: z.string().optional(),
    EMAIL_TEST_RECIPIENT: z.email().toLowerCase().optional(),
  })
  .parse(process.env);
if (new URL(env.CLIENT_URL).origin !== env.CLIENT_URL)
  throw Error("CLIENT_URL must be an origin without a path or trailing slash");
export const production = env.NODE_ENV === "production";
export const limited = production && process.env.HOSTED_PROFILE === "limited";
export const emailDisabled =
  limited && !process.env.RESEND_API_KEY && !env.SMTP_HOST;
if (production) checkHosted(process.env);
if (
  env.JWT_ACCESS_SECRET === env.JWT_REFRESH_SECRET ||
  (production && !env.CLIENT_URL.startsWith("https://"))
)
  throw Error("Check secrets, HTTPS, Redis and email settings");
