import { performance } from "node:perf_hooks";
const base = "http://127.0.0.1:4000/api/v1/";
for (const path of ["health", "categories", "products"]) {
  async function request() {
    const start = performance.now();
    const res = await fetch(base + path, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) throw Error(path + " returned " + res.status);
    const data = await res.json();
    if (path === "products" && !data.items?.length)
      throw Error("Seed products before testing");
    return performance.now() - start;
  }
  await request();
  const times = [];
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      for (let i = 0; i < 10; i++) times.push(await request());
    }),
  );
  times.sort((a, b) => a - b);
  console.log(
    path,
    "40 requests, concurrency 4, median",
    Math.round(times[19]),
    "ms, p95",
    Math.round(times[37]),
    "ms",
  );
}
