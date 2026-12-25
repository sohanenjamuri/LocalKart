import { Router } from "express";
import { model, Schema } from "mongoose";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { Shop } from "./marketModels.js";
import { User } from "./models.js";
import { check, id } from "./quote.js";
import { notify, Message } from "./notifications.js";

const Chat = model(
  "Chat",
  new Schema(
    {
      customer: { type: String, required: true },
      vendor: { type: String, required: true },
      sender: String,
      body: String,
    },
    { timestamps: true },
  )
    .index({ customer: 1, vendor: 1, _id: -1 })
    .index({ vendor: 1, _id: -1 }),
);
export const chat = Router();
chat.use(async (_req, res, next) => {
  const u = res.locals.user;
  check(["customer", "vendor"].includes(u.role), "Access denied.", 403);
  if (u.role === "vendor")
    check(
      await Shop.exists({ vendor: u.id, status: "approved" }),
      "Store approval required.",
      403,
    );
  next();
});
chat.get("/", async (_req, res) => {
  const u = res.locals.user,
    customer = u.role === "customer";
  const threads = await Chat.aggregate<{
    _id: string;
    body: string;
    createdAt: Date;
  }>([
    { $match: { [u.role]: u.id } },
    { $sort: { _id: -1 } },
    {
      $group: {
        _id: customer ? "$vendor" : "$customer",
        body: { $first: "$body" },
        createdAt: { $first: "$createdAt" },
      },
    },
    { $sort: { createdAt: -1 } },
  ]);
  const ids = threads.map((t) => t._id);
  const names = new Map<string, string>();
  if (customer)
    for (const s of await Shop.find({ vendor: { $in: ids } }).select(
      "vendor name",
    ))
      names.set(s.vendor, s.name);
  else
    for (const c of await User.find({ _id: { $in: ids } }).select("name"))
      names.set(c.id, c.name.split(" ")[0]);
  res.json(
    threads.map((t) => ({ ...t, name: names.get(t._id) || "Unavailable" })),
  );
});
chat.use("/:peer", async (req, res, next) => {
  const u = res.locals.user,
    peer = id.parse(req.params.peer),
    customer = u.role === "customer";
  const pair = {
    customer: customer ? u.id : peer,
    vendor: customer ? peer : u.id,
  };
  if (!customer) check(await Chat.exists(pair), "Conversation not found.", 404);
  const other = await User.findOne({
    _id: peer,
    role: customer ? "vendor" : "customer",
    suspended: false,
  }).select("name");
  const shop = await Shop.findOne({
    vendor: pair.vendor,
    status: "approved",
  }).select("name");
  check(other && shop, "Conversation unavailable.", 404);
  res.locals.pair = pair;
  res.locals.peer = peer;
  res.locals.title = customer ? shop.name : other.name.split(" ")[0];
  next();
});
chat.get("/:peer", async (req, res) => {
  const before = req.query.before ? id.parse(req.query.before) : undefined;
  const rows = await Chat.find({
    ...res.locals.pair,
    ...(before ? { _id: { $lt: before } } : {}),
  })
    .select("sender body createdAt")
    .sort("-_id")
    .limit(51);
  res.json({
    title: res.locals.title,
    more: rows.length > 50,
    rows: rows.slice(0, 50).reverse(),
  });
});
chat.patch("/:peer/read", async (_req, res) => {
  await Message.updateMany(
    {
      recipient: res.locals.user.id,
      link: "/messages?with=" + res.locals.peer,
      read: false,
    },
    { read: true },
  );
  res.sendStatus(204);
});
chat.post(
  "/:peer",
  rateLimit({
    windowMs: 60000,
    limit: 30,
    keyGenerator: (_req, res) => res.locals.user.id,
  }),
  async (req, res) => {
    const body = z.string().trim().min(1).max(1500).parse(req.body?.body);
    const sender = res.locals.user.id;
    const row = await Chat.create({ ...res.locals.pair, sender, body });
    await notify(
      res.locals.peer,
      "New chat message",
      "/messages?with=" + sender,
    );
    res
      .status(201)
      .json({ _id: row.id, sender, body, createdAt: row.createdAt });
  },
);
