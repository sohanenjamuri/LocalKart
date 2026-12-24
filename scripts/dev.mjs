import "./setup.mjs";
import { spawn } from "node:child_process";
import { localMongo } from "./local-mongo.mjs";
import { existsSync } from "node:fs";
import { createConnection } from "node:net";
let mongo, redis;
async function ready() {
  return new Promise((resolve) => {
    const s = createConnection(6381, "127.0.0.1");
    const end = (ok) => {
      s.destroy();
      resolve(ok);
    };
    s.setTimeout(1200, () => end(false));
    s.on("error", () => end(false));
    s.on("connect", () => s.write("PING\r\n"));
    s.on("data", (data) => end(data.toString().startsWith("+PONG")));
  });
}
if (process.argv.includes("--local")) {
  mongo = await localMongo();
  process.env.REDIS_URL = "";
  if (existsSync(".local/redis") && process.platform === "win32") {
    if (!(await ready())) {
      redis = spawn(
        "wsl.exe",
        ["-d", "Ubuntu", "--exec", "bash", "scripts/redis-local.sh"],
        { stdio: "inherit", windowsHide: true },
      );
      for (let i = 0; i < 20 && !(await ready()); i++)
        await new Promise((r) => setTimeout(r, 500));
    }
    if (await ready()) process.env.REDIS_URL = "redis://127.0.0.1:6381";
  }
  if (!process.env.REDIS_URL)
    console.warn("Development fallback: Redis disabled");
}
const children = (
  process.argv.includes("--api-only") ? ["server"] : ["client", "server"]
).map((name) =>
  spawn(
    process.execPath,
    [process.env.npm_execpath, "run", "dev", "-w", name],
    { stdio: "inherit" },
  ),
);
async function stop() {
  for (const child of children) child.kill();
  redis?.kill();
  await mongo?.stop({ doCleanup: false });
  process.exit();
}
children.forEach((child) => child.once("exit", stop));
process.once("SIGINT", stop);
process.once("SIGTERM", stop);
