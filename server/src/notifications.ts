import { model, Schema } from "mongoose";
import { Server } from "socket.io";
import type { Server as HttpServer } from "node:http";
import { env } from "./config.js";
import { authenticate } from "./auth.js";
import { User } from "./models.js";
import { enqueue } from "./operationsModels.js";

export const Message = model(
  "Notification",
  new Schema(
    {
      recipient: { type: String, required: true },
      title: String,
      link: String,
      read: { type: Boolean, default: false },
    },
    { timestamps: true },
  ).index({ recipient: 1, createdAt: -1 }),
);
export async function notify(recipient: string, title: string, link: string) {
  const message = await Message.create({ recipient, title, link });
  if (
    title.startsWith("Low stock") ||
    title.includes("Refunded") ||
    link.endsWith("/support") ||
    title.includes("Ready for pickup")
  )
    await enqueue("notification", message.id);
}
export async function notifyAdmins(title: string, link: string) {
  const admins = await User.find({ role: "admin", suspended: false }).select(
    "_id",
  );
  for (const a of admins) await notify(a.id, title, link);
}
export async function attachNotifications(server: HttpServer) {
  const io = new Server(server, {
    cors: { origin: env.CLIENT_URL, credentials: true },
  });
  io.use(async (socket, next) => {
    try {
      const user = await authenticate(socket.handshake.auth.token);
      socket.data.uid = user.id;
      next();
    } catch {
      next(new Error("Sign in required"));
    }
  });
  io.on("connection", (socket) => {
    socket.join("account:" + socket.data.uid);
  });
  // A committed change triggers a private invalidation. Data stays behind the session-checked API.
  await Message.init();
  const stream = Message.watch([{ $match: { operationType: "insert" } }]);
  stream.on("change", (change) => {
    if (change.operationType === "insert")
      io.to("account:" + change.fullDocument.recipient).emit(
        "notifications:changed",
      );
  });
  stream.on("error", () =>
    console.warn(
      "Notification stream unavailable. HTTP refresh remains available.",
    ),
  );
  return async () => {
    await stream.close();
    io.close();
  };
}
