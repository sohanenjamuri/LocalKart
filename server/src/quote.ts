import { createHash } from "node:crypto";
import { z } from "zod";
import { Address, Rate } from "./orderModels.js";
import { User } from "./models.js";
import { Shop, Listing, Catalog, Category } from "./marketModels.js";
import { Basket, deliveryCost, paise } from "./shopping.js";
import { discountFor } from "./discounts.js";
export const id = z.string().regex(/^[0-9a-f]{24}$/);
export const addressInput = z.object({
  label: z.string().trim().max(32).optional(),
  name: z.string().trim().min(2).max(80),
  phone: z
    .string()
    .trim()
    .regex(/^\+?[0-9 ()-]{7,20}$/),
  address: z.string().trim().min(5).max(300),
  pin: z.string().regex(/^\d{6}$/),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
});
const selection = z.object({
  addressId: id.optional(),
  pickup: z.array(id).max(200).optional(),
});
const percent = z.coerce
  .number()
  .min(0)
  .max(100)
  .parse(process.env.DEFAULT_COMMISSION_RATE || 10);
export const defaultBps = Math.round(percent * 100);
export const minutes = z.coerce
  .number()
  .int()
  .min(1)
  .max(120)
  .parse(process.env.INVENTORY_RESERVATION_MINUTES || 15);
export function check(
  value: unknown,
  message: string,
  status = 409,
): asserts value {
  if (!value) throw Object.assign(Error(message), { status });
}
export async function quote(customer: string, input: unknown) {
  const { addressId, pickup } = selection.parse(input);
  const basket = await Basket.findOne({ customer });
  check(basket?.lines.length, "Your cart is empty.");
  const destination = addressId
    ? await Address.findOne({ _id: addressId, customer }).lean()
    : null;
  check(!addressId || destination, "Address not found.", 404);
  const listings = await Listing.find({
    _id: { $in: basket.lines.map((l) => l.item) },
    blocked: false,
    status: "published",
  });
  const vendors = [...new Set(listings.map((i) => i.vendor))].sort();
  const shops = await Shop.find({
    vendor: { $in: vendors },
    status: "approved",
  });
  const suspended = await User.exists({
    _id: { $in: vendors },
    suspended: true,
  });
  check(
    !suspended &&
      shops.length === vendors.length &&
      listings.length === basket.lines.length,
    "A store or listing is no longer available.",
  );
  const products = await Catalog.find({
    _id: { $in: listings.map((i) => i.catalog) },
  });
  const categories = await Category.find({ active: true }).distinct("_id");
  const rates = await Rate.find({ vendor: { $in: [...vendors, "global"] } });
  const address = destination?.details;
  const parts = shops
    .sort((a, b) => a.vendor.localeCompare(b.vendor))
    .map((s) => {
      const own = listings
        .filter((i) => i.vendor === s.vendor)
        .sort((a, b) => a.id.localeCompare(b.id));
      const items = own.map((i) => {
        const p = products.find((p) => p.id === i.catalog);
        check(
          p && categories.some((c) => String(c) === p.category),
          "A product is unavailable.",
        );
        const quantity = basket.lines.find((l) => l.item === i.id)!.quantity;
        check(
          i.stock! - i.reserved >= quantity,
          "Insufficient stock for " + p.name + ".",
        );
        const unit = paise(i.price!);
        return {
          item: String(i.id),
          name: p.name,
          sku: i.sku,
          category: p.category,
          variant: i.variant,
          quantity,
          unit,
          amount: unit * quantity,
        };
      });
      const canPickup = !!s.pickup && own.every((i) => i.pickup);
      const canDeliver = !!s.radius && own.every((i) => i.delivery);
      const [lng, lat] = s.location!.coordinates;
      const rad = Math.PI / 180;
      const h = address
        ? Math.sin(((lat - address.latitude) * rad) / 2) ** 2 +
          Math.cos(lat * rad) *
            Math.cos(address.latitude * rad) *
            Math.sin(((lng - address.longitude) * rad) / 2) ** 2
        : 1;
      const distanceKm = address
        ? 12756.274 * Math.asin(Math.sqrt(Math.min(h, 1)))
        : undefined;
      const eligible =
        canDeliver && distanceKm !== undefined && distanceKm <= s.radius!;
      const collect = pickup
        ? pickup.includes(s.vendor)
        : canPickup && (!eligible || basket.pickup.includes(s.vendor));
      const method = collect ? "Pickup" : "Delivery";
      const issue = collect
        ? !canPickup
          ? "Pickup unavailable for this group."
          : ""
        : !canDeliver
          ? "Delivery unavailable for this group."
          : !address
            ? "Select a delivery address."
            : !eligible
              ? "Address outside delivery radius."
              : "";
      const rateBps =
        rates.find((r) => r.vendor === s.vendor)?.bps ??
        rates.find((r) => r.vendor === "global")?.bps ??
        defaultBps;
      return {
        vendor: s.vendor,
        name: s.name,
        storeAddress: s.address,
        method,
        canPickup,
        canDeliver,
        issue,
        items,
        rateBps,
        subtotal: items.reduce((a, i) => a + i.amount, 0),
        distanceKm: collect ? undefined : distanceKm,
        delivery: collect || !eligible ? 0 : paise(deliveryCost(distanceKm!)),
        discount: 0,
        commission: 0,
        earnings: 0,
        total: 0,
        status: "Reserved",
      };
    });
  const subtotal = parts.reduce((a, p) => a + p.subtotal, 0),
    delivery = parts.reduce((a, p) => a + p.delivery, 0);
  const offer = await discountFor(basket.coupon, customer, parts);
  check(!basket.coupon || offer, "Coupon no longer applies. Update your cart.");
  const discount = offer?.discount || 0;
  const eligible = offer?.eligible ?? subtotal;
  let running = 0,
    allocated = 0;
  for (const p of parts) {
    if (!offer?.vendor || offer.vendor === p.vendor) running += p.subtotal;
    const target = Number(
      (BigInt(discount) * BigInt(running) + BigInt(Math.floor(eligible / 2))) /
        BigInt(eligible),
    );
    p.discount = target - allocated;
    allocated = target;
    p.total = p.subtotal - p.discount + p.delivery;
    p.commission = Math.round(((p.subtotal - p.discount) * p.rateBps) / 10000);
    p.earnings = p.total - p.commission;
  }
  const total = subtotal - discount + delivery;
  check(Number.isSafeInteger(total) && total > 0, "Invalid order amount.");
  const snapshot = {
    customer,
    parts,
    basketVersion: basket.__v,
    coupon: basket.coupon || "",
    address: parts.some((p) => p.method === "Delivery") ? address : undefined,
    subtotal,
    discount,
    delivery,
    total,
  };
  return {
    ...snapshot,
    quoteId: createHash("sha256")
      .update(JSON.stringify(snapshot))
      .digest("hex"),
  };
}
