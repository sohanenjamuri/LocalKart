import { Queue, Worker } from "bullmq";
import { env, emailDisabled } from "./config.js";
import {
  Task,
  Ledger,
  ReturnCase,
  audit,
  Invoice,
  Audit,
} from "./operationsModels.js";
import { Order } from "./orderModels.js";
import { User } from "./models.js";
import { Message } from "./notifications.js";
import { invoice } from "./invoice.js";
import { queuedLink, deliver } from "./mail.js";
import { calculateLedger, refundReturn, finishPayout } from "./returns.js";
import { sweep, transaction } from "./orders.js";
import { useCache } from "./cache.js";
async function execute(kind: string, reference: string) {
  if (kind === "payout") return finishPayout(reference);
  if (kind === "invoice") {
    await invoice(reference);
    return;
  }
  if (kind === "return") {
    await refundReturn(reference.split("-")[0]);
    return;
  }
  if (kind === "settlement") {
    await calculateLedger(reference.split("-")[0]);
    return;
  }
  if (kind === "verify" || kind === "reset") return queuedLink(kind, reference);
  if (kind === "confirmation") {
    const o = await Order.findById(reference).orFail();
    const customer = await User.findById(o.customer).orFail();
    await deliver(
      customer.email,
      "LocalKart order confirmation",
      "Payment received for order " +
        o.id +
        " · INR " +
        (o.total / 100).toFixed(2) +
        "\n" +
        env.CLIENT_URL +
        "/account/orders/" +
        o.id,
      "order-" + o.id,
    );
    return;
  }
  if (kind === "notification") {
    const n = await Message.findById(reference).orFail();
    const user = await User.findById(n.recipient);
    if (user && !user.suspended && user.emailUpdates !== false)
      await deliver(
        user.email,
        "LocalKart update",
        n.title + "\n" + env.CLIENT_URL + n.link,
        "notice-" + n.id,
      );
    return;
  }
  throw Error("Unknown job");
}
export async function runTask(key: string) {
  const task = await Task.findOneAndUpdate(
    {
      key,
      state: { $in: ["waiting", "running"] },
      after: { $lte: new Date() },
    },
    {
      $set: { state: "running", after: new Date(Date.now() + 120000) },
      $inc: { attempts: 1 },
    },
    { returnDocument: "after" },
  );
  if (!task) return;
  try {
    await execute(task.kind, task.reference);
    await Task.updateOne(
      { _id: task.id },
      { state: "done", completedAt: new Date() },
    );
  } catch (e) {
    const failed = task.attempts >= 5;
    await transaction(async () => {
      await Task.updateOne(
        { _id: task.id },
        {
          state: failed ? "failed" : "waiting",
          after: new Date(Date.now() + 1000 * 2 ** task.attempts),
        },
      );
      if (failed && task.kind === "return") {
        const id = task.reference.split("-")[0];
        const updated = await ReturnCase.updateOne(
          { _id: id, status: "Refund pending" },
          {
            $set: { status: "Refund failed" },
            $push: {
              history: {
                action: "Refund failed",
                actor: "system",
                at: new Date(),
              },
            },
          },
        );
        if (updated.modifiedCount)
          await audit("system", "Refund needs reconciliation", id);
      }
    });
    console.warn("Background task retry", task.kind, task.id, task.attempts);
    throw new Error((e as Error).name + " in " + task.kind);
  }
}
export async function maintenance() {
  await sweep();
  const due = await Ledger.distinct("order", {
    status: "Pending",
    eligibleAt: { $lte: new Date() },
  });
  for (const key of due) await calculateLedger(key);
  const missing = await Order.aggregate<{ _id: unknown }>([
    { $match: { "parts.status": "Completed" } },
    { $unwind: "$parts" },
    { $match: { "parts.status": "Completed" } },
    { $addFields: { partId: { $toString: "$parts._id" } } },
    {
      $lookup: {
        from: Ledger.collection.name,
        localField: "partId",
        foreignField: "part",
        as: "ledger",
      },
    },
    { $match: { ledger: { $size: 0 } } },
    { $limit: 50 },
  ]);
  for (const row of missing) await calculateLedger(String(row._id));
}
export async function startJobs() {
  await Promise.all([
    Invoice.init(),
    Audit.init(),
    Task.init(),
    Ledger.init(),
    ReturnCase.init(),
  ]);
  const cache = env.REDIS_URL ? useCache(env.REDIS_URL) : null;
  const connection = { url: env.REDIS_URL };
  const queue = cache
    ? new Queue("localkart", {
        connection,
        defaultJobOptions: {
          attempts: 5,
          backoff: { type: "exponential", delay: 2500 },
          removeOnComplete: true,
          removeOnFail: 50,
        },
      })
    : null;
  const worker = queue
    ? new Worker(
        "localkart",
        async (job) =>
          job.name === "maintenance" ? maintenance() : runTask(job.data.key),
        { connection, concurrency: 3 },
      )
    : null;
  queue?.on("error", () => console.warn("Queue unavailable"));
  worker?.on("error", () => console.warn("Worker unavailable"));
  worker?.on("failed", (job) => console.warn("Job failed", job?.id));
  let busy = false,
    last = 0;
  async function tick() {
    if (busy) return;
    busy = true;
    try {
      if (Date.now() - last >= 30000) {
        if (queue && cache?.status === "ready")
          await queue.add(
            "maintenance",
            {},
            { jobId: "maintenance-" + Math.floor(Date.now() / 30000) },
          );
        else await maintenance();
        last = Date.now();
      }
      const jobs = await Task.find({
        ...(emailDisabled
          ? {
              kind: {
                $nin: ["verify", "reset", "notification", "confirmation"],
              },
            }
          : {}),
        state: { $in: ["waiting", "running"] },
        after: { $lte: new Date() },
      })
        .sort("after")
        .limit(50);
      for (const job of jobs) {
        if (queue && cache?.status === "ready")
          await queue.add(job.kind, { key: job.key }, { jobId: job.id });
        else await runTask(job.key).catch(() => undefined);
      }
    } catch {
      console.warn("Background dispatch delayed");
    } finally {
      busy = false;
    }
  }
  const timer = setInterval(tick, 2000);
  void tick();
  return {
    ready: () => cache?.status === "ready",
    close: async () => {
      clearInterval(timer);
      await worker?.close();
      await queue?.close();
      cache?.disconnect();
    },
  };
}
