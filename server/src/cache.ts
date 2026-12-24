import { Redis } from "ioredis";
import { Category } from "./marketModels.js";
let cache: Redis | undefined;
const key = "lk:v1:categories";
export function useCache(url: string) {
  cache = new Redis(url, {
    enableOfflineQueue: false,
    maxRetriesPerRequest: 1,
    commandTimeout: 1000,
  });
  cache.on("error", () => {});
  return cache;
}
export async function invalidate() {
  if (cache?.status === "ready") await cache.del(key).catch(() => undefined);
}
export async function activeCategories() {
  const raw =
    cache?.status === "ready" ? await cache.get(key).catch(() => null) : null;
  const load = () => Category.find({ active: true }).sort("name").lean().exec();
  if (raw) return JSON.parse(raw) as Awaited<ReturnType<typeof load>>;
  const rows = await load();
  if (cache?.status === "ready")
    await cache.set(key, JSON.stringify(rows), "EX", 60).catch(() => undefined);
  return rows;
}
