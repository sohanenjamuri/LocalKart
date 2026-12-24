import { Router } from "express";
import { z } from "zod";
import { protect, role } from "./auth.js";
import { check, id } from "./quote.js";
import { Order } from "./orderModels.js";
import { transaction } from "./orders.js";
import {
  Ticket,
  Audit,
  Ledger,
  ReturnCase,
  audit,
} from "./operationsModels.js";
import {
  deadline,
  days,
  requestReturn,
  decideReturn,
  payLedger,
} from "./returns.js";
import { invoice } from "./invoice.js";
import { notify, notifyAdmins } from "./notifications.js";
import { User } from "./models.js";
export const operations = Router();
const admin = role("admin");
operations.use(
  ["/admin/refunds", "/admin/returns", "/admin/settlements"],
  protect,
  admin,
);
operations.use("/vendor/settlements", protect, role("vendor"));
operations.get("/orders/:id/invoice", protect, async (req, res) => {
  const u = res.locals.user,
    order = id.parse(req.params.id);
  check(
    u.role === "admin" ||
      (u.role === "customer" &&
        (await Order.exists({ _id: order, customer: u.id }))),
    "Invoice unavailable.",
    404,
  );
  res.attachment("LocalKart-" + order + ".pdf").send(await invoice(order));
});
operations.get(["/returns", "/admin/refunds"], protect, async (_, res) => {
  const u = res.locals.user;
  const rows = await ReturnCase.find(
    u.role === "admin" ? {} : { [u.role]: u.id },
  )
    .sort("-updatedAt")
    .select("-history.actor -refundId -customer -vendor");
  const orders =
    u.role === "customer"
      ? await Order.find({
          customer: u.id,
          paidAt: { $exists: true },
          "parts.status": "Completed",
        }).sort("-paidAt")
      : [];
  const options = orders.flatMap((o) =>
    o.parts.flatMap((p) => {
      const end = deadline(p);
      if (
        !end ||
        end <= new Date() ||
        p.status !== "Completed" ||
        rows.some(
          (r) =>
            r.part === String(p._id) &&
            !["Refunded", "Declined"].includes(r.status),
        )
      )
        return [];
      return p.items
        .filter((i) => i.quantity > i.returned)
        .map((i) => ({
          order: o.id,
          part: String(p._id),
          item: i.item,
          name: i.name + " · " + i.sku + " · " + p.name,
          max: i.quantity - i.returned,
          end,
        }));
    }),
  );
  res.json({ rows, options, days });
});
operations.post("/returns", protect, role("customer"), async (req, res) => {
  res.status(201).json(await requestReturn(res.locals.user.id, req.body));
});
operations.patch(
  ["/returns/:id", "/admin/returns/:id/status"],
  protect,
  async (req, res) => {
    const u = res.locals.user;
    await decideReturn(id.parse(req.params.id), u.id, u.role, req.body);
    res.sendStatus(204);
  },
);
operations.get(
  ["/settlements", "/admin/settlements", "/vendor/settlements"],
  protect,
  async (_, res) => {
    const u = res.locals.user;
    check(["vendor", "admin"].includes(u.role), "Access denied.", 403);
    res.json({
      rows: await Ledger.find(u.role === "admin" ? {} : { vendor: u.id })
        .select("-history.actor")
        .sort("-updatedAt"),
    });
  },
);
operations.post("/settlements/:id", protect, admin, async (req, res) => {
  res.json(await payLedger(id.parse(req.params.id), res.locals.user.id));
});
operations.get("/admin/audit-logs", protect, admin, async (_, res) => {
  res.json({ rows: await Audit.find().sort("-at").limit(200) });
});
const body = z.string().trim().min(1).max(2000);
operations.get("/support/tickets", protect, async (_, res) => {
  const u = res.locals.user;
  res.json({
    rows: await Ticket.find(u.role === "admin" ? {} : { owner: u.id }).sort(
      "-updatedAt",
    ),
  });
});
operations.post("/support/tickets", protect, async (req, res) => {
  const u = res.locals.user;
  check(
    u.role !== "admin",
    "Only customers and vendors can open tickets.",
    403,
  );
  const dto = z
    .object({ subject: z.string().trim().min(3).max(120), body })
    .parse(req.body);
  res.status(201).json(
    await transaction(async () => {
      const ticket = await Ticket.create({
        owner: u.id,
        subject: dto.subject,
        status: "Open",
        messages: [{ sender: u.role, body: dto.body }],
      });
      await notifyAdmins("New support ticket", "/admin/support");
      return ticket;
    }),
  );
});
operations.patch("/support/tickets/:id", protect, async (req, res) => {
  const u = res.locals.user;
  const dto = z
    .union([z.object({ close: z.literal(true) }), z.object({ body })])
    .parse(req.body);
  await transaction(async () => {
    const ticket = await Ticket.findById(id.parse(req.params.id));
    check(
      ticket && (u.role === "admin" || ticket.owner === u.id),
      "Ticket not found.",
      404,
    );
    check(ticket.status !== "Closed", "Ticket already closed.");
    if ("close" in dto) ticket.status = "Closed";
    else {
      ticket.messages.push({ sender: u.role, body: dto.body });
      ticket.status = u.role === "admin" ? "Answered" : "Open";
    }
    await ticket.save();
    if (u.role === "admin") {
      const owner = await User.findById(ticket.owner).orFail();
      await notify(
        ticket.owner,
        "Support · " + ticket.status,
        owner.role === "vendor" ? "/vendor/support" : "/account/support",
      );
      await audit(u.id, "Support · " + ticket.status, ticket.id);
    } else await notifyAdmins("Support · " + ticket.status, "/admin/support");
  });
  res.sendStatus(204);
});
