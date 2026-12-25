import { env } from "./config.js";
import { createApp } from "./app.js";
import mongoose from "mongoose";

import pino from "pino";
import { startJobs } from "./jobs.js";
import { attachNotifications } from "./notifications.js";
import { Order, Notice, Simulation } from "./orderModels.js";
const log = pino();
await mongoose.connect(env.MONGODB_URI, { serverSelectionTimeoutMS: 6000 });
await Promise.all([Order.init(), Notice.init(), Simulation.init()]);
const jobs = await startJobs();
const server = createApp(jobs.ready).listen(env.PORT, () =>
  log.info(
    { port: env.PORT, redisConfigured: !!env.REDIS_URL },
    "LocalKart API ready",
  ),
);
const stopNotifications = await attachNotifications(server);
async function shutdown() {
  await stopNotifications();
  await jobs.close();
  server.close();

  await mongoose.disconnect();
}
process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);
