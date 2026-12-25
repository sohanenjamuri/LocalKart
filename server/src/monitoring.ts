import type { Express } from "express";
import { timingSafeEqual } from "node:crypto";
import mongoose from "mongoose";
import { Task } from "./operationsModels.js";
import { production, env } from "./config.js";
import { storageReady } from "./cloud.js";

export async function mongoReady() {
  if (!mongoose.connection.db || mongoose.connection.readyState !== 1)
    return false;
  try {
    await mongoose.connection.db.command({ ping: 1 }, { timeoutMS: 2500 });
    return true;
  } catch {
    return false;
  }
}
export function monitoring(app: Express, redisReady: () => boolean) {
  const windowMs = 15 * 60_000;
  const buckets = new Map<
    number,
    { requests: number; errors: number; slow: number }
  >();
  app.use((req, res, next) => {
    const start = performance.now();
    if (!["/api/v1/health", "/api/v1/monitor"].includes(req.path))
      res.once("finish", () => {
        const minute = Math.floor(Date.now() / 60000);
        for (const key of buckets.keys())
          if (key <= minute - 15) buckets.delete(key);
        const bucket = buckets.get(minute) ?? {
          requests: 0,
          errors: 0,
          slow: 0,
        };
        const ms = Math.round(performance.now() - start);
        bucket.requests++;
        if (ms >= 2000) bucket.slow++;
        if (res.statusCode >= 500) bucket.errors++;
        buckets.set(minute, bucket);
        if (production && (ms >= 2000 || res.statusCode >= 500))
          console.warn(
            JSON.stringify({
              event: "api_request",
              method: req.method,
              status: res.statusCode,
              ms,
              route: req.route?.path || "unknown",
            }),
          );
      });
    next();
  });
  app.get("/api/v1/monitor", async (req, res) => {
    res.set("Cache-Control", "no-store");
    const token = env.MONITOR_TOKEN;
    if (!token) return res.sendStatus(404);
    const provided = Buffer.from(req.get("Authorization") || ""),
      expected = Buffer.from("Bearer " + token);
    if (
      provided.length !== expected.length ||
      !timingSafeEqual(provided, expected)
    )
      return res.sendStatus(401);
    const now = Date.now(),
      traffic = { requests: 0, errors: 0, slow: 0 };
    for (const [minute, b] of buckets)
      if (minute > Math.floor(now / 60000) - 15) {
        traffic.requests += b.requests;
        traffic.errors += b.errors;
        traffic.slow += b.slow;
      }
    const mongo = await mongoReady(),
      redis = redisReady();
    const [cloudinary, failed, overdue] = await Promise.all([
      storageReady(),
      mongo
        ? Task.countDocuments({
            state: "failed",
            after: { $gte: new Date(now - windowMs) },
          }).maxTimeMS(2500)
        : null,
      mongo
        ? Task.countDocuments({
            state: { $in: ["waiting", "running"] },
            after: { $lt: new Date(now - 5 * 60000) },
          }).maxTimeMS(2500)
        : null,
    ]);
    const ok =
      mongo &&
      (!env.REDIS_URL || redis) &&
      cloudinary &&
      failed === 0 &&
      overdue === 0 &&
      traffic.errors < Math.max(3, traffic.requests * 0.05) &&
      traffic.slow < Math.max(5, traffic.requests * 0.2);
    res.status(ok ? 200 : 503).json({
      ok,
      mongo,
      redis,
      cloudinary,
      failed,
      overdue,
      traffic,
      uptimeSeconds: Math.floor(process.uptime()),
    });
  });
}
