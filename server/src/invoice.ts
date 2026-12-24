import PDFDocument from "pdfkit";
import { createRequire } from "node:module";
import { Invoice } from "./operationsModels.js";
import { Order } from "./orderModels.js";
import { check } from "./quote.js";
const font = createRequire(import.meta.url).resolve(
  "@fontsource/noto-sans/files/noto-sans-latin-400-normal.woff",
);
const money = (n: number) => "INR " + (n / 100).toFixed(2);
export async function invoice(order: string) {
  const saved = await Invoice.findOne({ order });
  if (saved) return saved.bytes;
  const o = await Order.findById(order);
  check(o?.paidAt, "Only paid orders have invoices.", 404);
  const doc = new PDFDocument({
    size: "A4",
    margin: 46,
    info: { Title: "LocalKart invoice " + order },
  });
  const chunks: Buffer[] = [];
  const ready = new Promise<Buffer>((resolve, reject) => {
    doc.on("data", (b) => chunks.push(b));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });
  doc.font(font);
  const row = (text: string, value: string, emphasis = false) => {
    if (doc.y > 722) doc.addPage();
    const y = doc.y;
    doc
      .fillColor(emphasis ? "#4338ca" : "#192141")
      .fontSize(emphasis ? 12 : 10)
      .text(text, 46, y, { width: 348, height: 38, ellipsis: true });
    const end = doc.y;
    doc.text(value, 397, y, { width: 150, align: "right" });
    doc.x = 46;
    doc.y = Math.max(end, doc.y) + 7;
  };
  doc.fillColor("#4f46e5").fontSize(26).text("LocalKart");
  doc
    .fillColor("#162040")
    .fontSize(18)
    .text("Purchase invoice · " + o.mode + " demo");
  doc
    .fontSize(10)
    .text("Order " + o.id + "   /   " + o.paidAt.toISOString().slice(0, 10))
    .moveDown();
  if (o.address)
    doc
      .text(o.address.name + " · " + o.address.address + " " + o.address.pin)
      .moveDown();
  for (const p of o.parts) {
    if (doc.y > 590) doc.addPage();
    row(p.name, p.method, true);
    doc.fillColor("#555c75").fontSize(9).text(p.storeAddress).moveDown(0.7);
    for (const i of p.items)
      row(
        [i.name, i.variant, i.sku, i.quantity + " x " + money(i.unit)]
          .filter(Boolean)
          .join(" · "),
        money(i.amount),
      );
    if (p.discount)
      row("Discount " + (o.coupon || ""), "- " + money(p.discount));
    row("Delivery", money(p.delivery));
    row("Store total", money(p.total), true);
    doc.moveDown();
  }
  if (doc.y > 670) doc.addPage();
  row("Total paid", money(o.total), true);
  doc
    .fillColor("#556079")
    .fontSize(9)
    .text(
      "LocalKart demo purchase record. No separate tax assessed. See order history for subsequent refunds.",
    );
  doc.end();
  const bytes = await ready;
  await Invoice.updateOne(
    { order },
    { $setOnInsert: { order, bytes } },
    { upsert: true },
  );
  return bytes;
}
