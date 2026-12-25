import { useWords, Skeleton } from "./Words";
import ExcelButton from "./ExcelButton";
import "./vendor.css";
import { Coordinates } from "./CustomerTools";
import { useEffect, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  ShoppingBag,
  CheckCircle2,
  Clock3,
  MapPin,
  Package,
  ShieldCheck,
} from "lucide-react";
import { marketRequest, type User } from "./store";
import "./checkout.css";
import { Inbox } from "./Activity";

type Details = {
  label?: string;
  name: string;
  phone: string;
  address: string;
  pin: string;
  latitude: number;
  longitude: number;
};
function Tracking({ part: p }: { part: Part }) {
  const t = useWords();
  const route =
    p.method === "Pickup"
      ? ["Confirmed", "Preparing", "Ready for pickup", "Completed"]
      : ["Confirmed", "Preparing", "Packed", "Out for delivery", "Completed"];
  const steps =
    p.status === "Cancelled"
      ? [...new Set([...(p.history || []).map((h) => h.status), "Cancelled"])]
      : route;
  const current = steps.indexOf(p.status);
  return (
    <div>
      <h3>{t("Order tracking")}</h3>
      <ol className="progressSteps" aria-label={p.name + " order tracking"}>
        {steps.map((step, n) => {
          const event = p.history?.find((h) => h.status === step);
          return (
            <li
              key={step}
              aria-current={n === current ? "step" : undefined}
              className={n > current ? "later" : "done"}
            >
              <b>{t(step)}</b>
              {event ? (
                <time dateTime={event.at}>
                  {new Date(event.at).toLocaleString()}
                </time>
              ) : n > current ? (
                <span>{t("Upcoming")}</span>
              ) : null}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
type Address = { _id: string; details: Details };
type Part = {
  distanceKm?: number;
  pickupCode?: string;
  history?: { status: string; actor: string; at: string }[];
  expectedAt?: string;
  _id: string;
  vendor: string;
  name: string;
  method: string;
  storeAddress: string;
  issue?: string;
  canPickup: boolean;
  canDeliver: boolean;
  items: {
    item: string;
    name: string;
    variant: string;
    sku: string;
    quantity: number;
    unit: number;
    amount: number;
  }[];
  subtotal: number;
  delivery: number;
  total: number;
  discount: number;
  commission: number;
  earnings: number;
  returnedAmount?: number;
  returnedCommission?: number;
  rateBps: number;
  status: string;
  refundStatus?: string;
  reversed: boolean;
};
type Order = {
  id: string;
  _id: string;
  createdAt: string;
  mode: string;
  simulationMethod?: string;
  quoteId: string;
  parts: Part[];
  address?: Details;
  subtotal: number;
  discount: number;
  coupon: string;
  total: number;
  delivery: number;
  minutes: number;
  active: boolean;
  expiresAt: string;
  paymentStatus: string;
  status: string;
  refunded: number;
  review?: string;
  publicKey: string;
  gatewayOrder: string;
  paymentId: string;
  extraPayments?: string[];
};
type Rate = { vendor: string; bps: number };
type Policy = { defaultBps: number; rates: Rate[] };
type Razor = new (options: object) => {
  open: () => void;
  on: (key: string, fn: () => void) => void;
};
declare global {
  interface Window {
    Razorpay?: Razor;
  }
}
async function loadWidget() {
  if (window.Razorpay) return window.Razorpay;
  await new Promise<void>((resolve, reject) => {
    const tag = document.createElement("script");
    tag.src = "https://checkout.razorpay.com/v1/checkout.js";
    tag.onload = () => resolve();
    tag.onerror = () => reject(Error("Razorpay test checkout could not load."));
    document.head.appendChild(tag);
  });
  if (!window.Razorpay) throw Error("Payment widget unavailable.");
  return window.Razorpay;
}
const money = (n: number) =>
  (n / 100).toLocaleString("en-IN", { style: "currency", currency: "INR" });
const orderId = (o: Order) => o.id || o._id;
const inputs = [
  ["name", "Recipient"],
  ["phone", "Phone number"],
  ["address", "Street, area and city"],
  ["pin", "PIN code"],
  ["latitude", "Latitude"],
  ["longitude", "Longitude"],
] as const;
const errorText = (e: unknown) =>
  e instanceof Error ? e.message : "Could not complete this request.";
export default function Checkout({
  user,
  authorize,
}: {
  user: User;
  authorize: <T>(fn: () => Promise<T>) => Promise<T>;
}) {
  const { pathname: path } = useLocation(),
    go = useNavigate();
  const t = useWords();
  const admin = user.role === "admin",
    seller = user.role === "vendor",
    customer = user.role === "customer",
    checkout = path === "/checkout",
    commission = path === "/admin/commissions",
    single = path.startsWith("/account/orders/");
  const [orders, setOrders] = useState<Order[]>([]),
    [addresses, setAddresses] = useState<Address[]>([]),
    [addressId, select] = useState(""),
    [editing, edit] = useState<string>(),
    [pickup, collect] = useState<string[]>(),
    [preview, show] = useState<Order>(),
    [busy, lock] = useState(false),
    [error, fail] = useState(""),
    [loading, wait] = useState(true),
    [version, reload] = useState(0),
    [rates, policy] = useState<Policy>(),
    [shops, stores] = useState<{ name: string; vendor: string }[]>([]);
  const request = <T,>(
    url: string,
    method = "GET",
    data?: object,
    key?: string,
  ) => authorize(() => marketRequest<T>(url, method, data, undefined, key));
  const selection = { addressId: addressId || undefined, pickup };
  const refresh = () => reload((n) => n + 1);
  const [filter, filterBy] = useState("");
  const [demoMethod, chooseDemo] = useState("UPI");
  const [storeStatus, setStoreStatus] = useState("");
  function report(e: unknown) {
    if (
      seller &&
      e instanceof Error &&
      "storeStatus" in e &&
      typeof e.storeStatus === "string"
    ) {
      setStoreStatus(e.storeStatus);
      setOrders([]);
      filterBy("");
    }
    fail(errorText(e));
  }
  useEffect(() => {
    if (checkout || commission) return;
    window.addEventListener("lk-activity", refresh);
    return () => window.removeEventListener("lk-activity", refresh);
  }, [checkout, commission]);
  useEffect(() => {
    let live = true;
    async function load() {
      if (checkout) {
        const entries = await request<Address[]>("/addresses");
        if (live) setAddresses(entries);
        const q = await request<Order>("/checkout/quote", "POST", selection);
        if (live) show(q);
      } else if (commission) {
        const r = await request<Policy>("/admin/commissions");
        const all =
          await request<{ vendor: string; name: string }[]>("/admin/vendors");
        if (live) {
          policy(r);
          stores(all);
        }
      } else {
        const all = single
          ? [await request<Order>(path.slice("/account".length))]
          : await request<Order[]>(customer ? "/orders" : path);
        if (live) {
          setStoreStatus("");
          setOrders(all);
        }
      }
    }
    wait(true);
    fail("");
    load()
      .catch((e) => {
        if (live) report(e);
      })
      .finally(() => {
        if (live) wait(false);
      });
    return () => {
      live = false;
    };
  }, [version, addressId, pickup]);
  useEffect(() => {
    if (
      !single ||
      !orders[0] ||
      (!orders[0].active &&
        !orders[0].parts.some(
          (p) => !["Completed", "Cancelled", "Reserved"].includes(p.status),
        ))
    )
      return;
    const timer = setInterval(refresh, 15000);
    return () => clearInterval(timer);
  }, [orders, single]);
  async function run(fn: () => Promise<void>) {
    if (busy) return;
    lock(true);
    fail("");
    try {
      await fn();
    } catch (e) {
      report(e);
    } finally {
      lock(false);
    }
  }
  const current = addresses.find((a) => a._id === editing);
  function saveAddress(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(e.currentTarget));
    void run(async () => {
      const a = await request<Address>(
        "/addresses" + (editing ? "/" + editing : ""),
        editing ? "PATCH" : "POST",
        { ...d, latitude: Number(d.latitude), longitude: Number(d.longitude) },
      );
      edit(undefined);
      select(a._id);
      refresh();
    });
  }
  const addressBook = (
    <div className="paper">
      <div className="spread">
        <h2>
          <MapPin /> {t("Delivery address")}
        </h2>
        <button onClick={() => edit("")}>{t("Add address")}</button>
      </div>
      <p>
        Skip this step for store pickup. Coordinates determine delivery
        coverage.
      </p>
      {editing !== undefined ? (
        <form key={editing} onSubmit={saveAddress} className="addressForm">
          <label>
            Label (optional)
            <input
              name="label"
              maxLength={32}
              placeholder="Home, Work…"
              defaultValue={current?.details.label}
            />
          </label>
          <Coordinates />
          {inputs.map(([k, title]) => {
            const coord = k === "latitude" || k === "longitude",
              max = k === "latitude" ? 90 : 180;
            return (
              <label key={k}>
                {t(title)}
                <input
                  required
                  name={k}
                  defaultValue={
                    current?.details[k] ?? (k === "name" ? user.name : "")
                  }
                  pattern={k === "pin" ? "[0-9]{6}" : undefined}
                  type={coord ? "number" : k === "phone" ? "tel" : "text"}
                  step={coord ? "any" : undefined}
                  min={coord ? -max : undefined}
                  max={coord ? max : undefined}
                />
              </label>
            );
          })}
          <button className="pay">{t("Save address")}</button>
          <button type="button" onClick={() => edit(undefined)}>
            {t("Cancel")}
          </button>
        </form>
      ) : (
        addresses.map((a) => (
          <div key={a._id} className="spread address">
            <label>
              <input
                type="radio"
                name="destination"
                checked={addressId === a._id}
                onChange={() => select(a._id)}
              />{" "}
              {a.details.label && a.details.label + " · "}
              {a.details.name} · {a.details.address} {a.details.pin}
            </label>
            <button onClick={() => edit(a._id)}>{t("Edit")}</button>
            <button
              onClick={() =>
                confirm("Delete this address?") &&
                run(async () => {
                  await request("/addresses/" + a._id, "DELETE");
                  if (addressId === a._id) select("");
                  refresh();
                })
              }
            >
              {t("Delete")}
            </button>
          </div>
        ))
      )}
    </div>
  );
  function place(q: Order) {
    void run(async () => {
      const slot = "checkout:" + q.quoteId;
      const key = sessionStorage.getItem(slot) || crypto.randomUUID();
      sessionStorage.setItem(slot, key);
      const o = await request<Order>(
        "/checkout",
        "POST",
        { ...selection, quoteId: q.quoteId },
        key,
      );
      sessionStorage.removeItem(slot);
      go("/account/orders/" + o.id, { replace: true });
    });
  }
  async function pay(o: Order) {
    const Widget = await loadWidget();
    const widget = new Widget({
      key: o.publicKey,
      order_id: o.gatewayOrder,
      amount: o.total,
      currency: "INR",
      name: "LocalKart · Test payment",
      handler: (result: object) =>
        run(async () => {
          const paid = await request<Order>("/payments/verify", "POST", {
            ...result,
            order: o.id,
          });
          setOrders([paid]);
        }),
      modal: { ondismiss: refresh },
    });
    widget.on("payment.failed", () =>
      fail("Payment failed. Check the order status before retrying."),
    );
    widget.open();
  }
  const simulate = (o: Order, result: string) =>
    run(async () => {
      setOrders([
        await request<Order>("/payments/simulation", "POST", {
          order: o.id,
          result,
          ...(o.active ? { method: demoMethod } : {}),
        }),
      ]);
    });
  const mock = (o: Order, result: string) =>
    run(async () => {
      setOrders([
        await request<Order>("/payments/mock", "POST", { order: o.id, result }),
      ]);
    });
  const cancel = (o: Order, p?: Part) =>
    confirm(
      p
        ? "Cancel this store order and request its refund?"
        : "Cancel the unpaid order and release stock?",
    ) &&
    run(async () => {
      await request("/orders/" + o.id + "/cancel", "POST", { partId: p?._id });
      refresh();
    });
  function group(o: Order, p: Part) {
    const next = (
      {
        Confirmed: "Preparing",
        Preparing: p.method === "Pickup" ? "Ready for pickup" : "Packed",
        Packed: "Out for delivery",
        "Ready for pickup": "Completed",
        "Out for delivery": "Completed",
      } as Record<string, string>
    )[p.status];
    const transition = (status: string) =>
      run(async () => {
        const code =
          p.status === "Ready for pickup"
            ? prompt("Enter the customer’s six-digit pickup code")
            : undefined;
        if (code === null) return;
        await request("/vendor/orders/" + o.id + "/status", "PATCH", {
          status,
          code,
        });
        refresh();
      });
    return (
      <div className="paper" key={p.vendor}>
        <div className="spread">
          <h2>
            <Package />
            {p.name}
          </h2>
          <small>{t(checkout ? p.method : p.status)}</small>
        </div>
        {checkout ? (
          <div className="methods">
            {["Pickup", "Delivery"].map((method) => (
              <button
                key={method}
                className={p.method === method ? "chosen" : ""}
                disabled={method === "Pickup" ? !p.canPickup : !p.canDeliver}
                onClick={() =>
                  collect(
                    o.parts
                      .filter((part) =>
                        part.vendor === p.vendor
                          ? method === "Pickup"
                          : part.method === "Pickup",
                      )
                      .map((part) => part.vendor),
                  )
                }
              >
                {t(method)}
              </button>
            ))}
          </div>
        ) : (
          <p>{t(p.method)}</p>
        )}
        {p.method === "Delivery" && p.distanceKm !== undefined && (
          <p>
            {p.distanceKm.toFixed(2)} km straight-line distance
            {!p.issue && " · Delivery " + money(p.delivery)}
          </p>
        )}
        {p.issue && <p role="alert">{p.issue}</p>}
        {p.method === "Pickup" && o.mode !== "simulation" && (
          <p>Collect at {p.storeAddress}</p>
        )}
        {p.expectedAt &&
          !["Completed", "Cancelled", "Ready for pickup"].includes(
            p.status,
          ) && (
            <p>
              Estimated {p.method === "Pickup" ? "pickup" : "delivery"} ·{" "}
              {new Date(p.expectedAt).toLocaleString()}
            </p>
          )}
        {p.pickupCode && (
          <div className="test">
            Pickup code · {p.pickupCode} · Share at collection only
          </div>
        )}
        {customer && single && p.status !== "Reserved" ? (
          <Tracking part={p} />
        ) : (
          !!p.history?.length && (
            <ol className="timeline">
              {p.history.map((h, n) => (
                <li key={n}>
                  <b>{h.status}</b> · {new Date(h.at).toLocaleString()}{" "}
                  {admin && " · " + h.actor}
                </li>
              ))}
            </ol>
          )
        )}
        {customer && o.mode !== "simulation" && p.status === "Completed" && (
          <Link to="/account?tab=Reviews">Review this purchase</Link>
        )}
        {p.items.map((i) => (
          <div className="spread line" key={i.item}>
            <div>
              <b>
                {i.name} {i.variant}
              </b>
              <p>
                {i.quantity} × {money(i.unit)} · {i.sku}
              </p>
            </div>
            <b>{money(i.amount)}</b>
          </div>
        ))}
        <p>
          {t("Delivery")} {money(p.delivery)} · Coupon savings{" "}
          {money(p.discount)}
        </p>
        <div className="spread">
          <b>{t("Store total")}</b>
          <b>{money(p.total)}</b>
        </div>
        {!customer && (
          <p>
            {p.reversed ? "Reversed · " : ""}Commission ({p.rateBps / 100}%){" "}
            {money(p.commission - (p.returnedCommission || 0))} · Earnings{" "}
            {money(
              p.earnings -
                (p.returnedAmount || 0) +
                (p.returnedCommission || 0),
            )}
          </p>
        )}
        {!!p.returnedAmount && <p>Returned · {money(p.returnedAmount)}</p>}
        {customer && o.mode !== "simulation" && p.status === "Completed" && (
          <Link to={"/account/returns?order=" + orderId(o)}>
            Returns & refunds
          </Link>
        )}
        {p.refundStatus && (
          <p>
            Refund · {p.refundStatus} · {money(p.total)}
          </p>
        )}
        {customer &&
          single &&
          o.mode !== "simulation" &&
          p.status === "Confirmed" && (
            <button className="danger" onClick={() => cancel(o, p)}>
              Cancel store order
            </button>
          )}
        {seller && next && (
          <div className="spread">
            <button className="pay" onClick={() => transition(next)}>
              Mark {next}
            </button>
            {p.status === "Confirmed" && (
              <button
                className="danger"
                onClick={() =>
                  confirm("Cancel and refund this order?") &&
                  transition("Cancelled")
                }
              >
                {t("Cancel")}
              </button>
            )}
          </div>
        )}
      </div>
    );
  }
  function summary(o: Order) {
    return (
      <div className="paper summary">
        <h2>{t("Order summary")}</h2>
        <p>
          Merchandise <b>{money(o.subtotal)}</b>
        </p>
        <p>
          {t("Delivery")} <b>{money(o.delivery)}</b>
        </p>
        <p>
          {t("Coupon")} {o.coupon}
          <b>−{money(o.discount)}</b>
        </p>
        <div className="spread line">
          <h2>{t("Total")}</h2>
          <h2>{money(o.total)}</h2>
        </div>
        {!!o.refunded && (
          <p>
            Refunded <b>{money(o.refunded)}</b>
          </p>
        )}
        {o.address && (
          <div>
            {o.address.name} · {o.address.address} {o.address.pin} ·{" "}
            {o.address.phone}
          </div>
        )}
        <div className="test">
          <ShieldCheck size={18} />
          {o.mode === "simulation"
            ? "Simulation · No charge or delivery"
            : o.mode === "disabled"
              ? "Order preview · Payments unavailable"
              : o.mode === "mock"
                ? "Mock payment · No money moves"
                : "Razorpay test mode"}
        </div>
        {o.mode === "simulation" ? (
          checkout ? (
            <>
              <p>
                Try a payment with sample details. Your cart and store inventory
                stay unchanged.
              </p>
              <button
                className="pay"
                disabled={
                  loading ||
                  editing !== undefined ||
                  o.parts.some((p) => !!p.issue)
                }
                onClick={() => place(o)}
              >
                Start payment simulation
              </button>
            </>
          ) : o.active ? (
            <>
              <label>
                Simulated payment method
                <select
                  value={demoMethod}
                  onChange={(e) => chooseDemo(e.target.value)}
                >
                  <option>UPI</option>
                  <option>Credit card</option>
                  <option>Debit card</option>
                </select>
              </label>
              <p>
                {demoMethod === "UPI"
                  ? "Demo UPI · shopper@example"
                  : demoMethod === "Credit card"
                    ? "Demo credit card · •••• 4242"
                    : "Demo debit card · •••• 1234"}
              </p>
              <button className="pay" onClick={() => simulate(o, "Paid")}>
                Simulate successful payment
              </button>
              <button onClick={() => simulate(o, "Failed")}>
                Simulate payment failure
              </button>
              <button
                className="danger"
                onClick={() => simulate(o, "Cancelled")}
              >
                Cancel simulation
              </button>
            </>
          ) : (
            <>
              <p role="status">
                Simulated {o.simulationMethod} · {o.paymentStatus}
              </p>
              {o.paymentStatus === "Paid" && (
                <>
                  {o.parts.some((p) => p.status !== "Completed") && (
                    <button
                      className="pay"
                      onClick={() => simulate(o, "Advance")}
                    >
                      Simulate next tracking step
                    </button>
                  )}
                  <button onClick={() => simulate(o, "Refunded")}>
                    Simulate full refund
                  </button>
                </>
              )}
              <Link to="/cart">Return to cart</Link>
            </>
          )
        ) : checkout ? (
          <>
            {o.mode !== "disabled" && (
              <p>Stock will be held for {o.minutes} minutes.</p>
            )}
            <button
              className="pay"
              disabled={
                loading ||
                o.mode === "disabled" ||
                editing !== undefined ||
                o.parts.some((p) => !!p.issue)
              }
              onClick={() => place(o)}
            >
              {t("Reserve & continue")}
            </button>
          </>
        ) : o.active ? (
          <>
            <p>Reserved until {new Date(o.expiresAt).toLocaleTimeString()}</p>
            {o.mode === "mock" ? (
              <>
                <button className="pay" onClick={() => mock(o, "Paid")}>
                  Simulate successful payment
                </button>
                <button onClick={() => mock(o, "Failed")}>
                  Simulate payment failure
                </button>
              </>
            ) : (
              <button
                className="pay"
                disabled={!o.gatewayOrder || o.paymentStatus === "Authorized"}
                onClick={() => run(() => pay(o))}
              >
                Pay with Razorpay test
              </button>
            )}
            <button className="danger" onClick={() => cancel(o)}>
              Cancel unpaid order
            </button>
          </>
        ) : (
          <Link
            to={
              ["Expired", "Failed", "Cancelled"].includes(o.paymentStatus)
                ? "/cart"
                : "/"
            }
          >
            {["Expired", "Failed", "Cancelled"].includes(o.paymentStatus)
              ? "Return to cart"
              : "Continue shopping"}
          </Link>
        )}
      </div>
    );
  }
  const [orderSearch, searchOrders] = useState(""),
    [method, filterMethod] = useState("");
  const filteredOrders = orders.filter(
    (o) =>
      (!filter || o.status === filter || o.paymentStatus === filter) &&
      (!seller ||
        o.parts.some(
          (p) =>
            (!method || p.method === method) &&
            [orderId(o), ...p.items.flatMap((i) => [i.name, i.sku])]
              .join(" ")
              .toLowerCase()
              .includes(orderSearch.trim().toLowerCase()),
        )),
  );
  return (
    <div className="checkout">
      <header>
        <Link className="brand" to="/">
          <ShoppingBag />
          Local<span>Kart</span>
        </Link>
        {customer ? (
          <>
            <Link to="/cart">{t("Cart")}</Link>
            <Link to="/account/orders">{t("My orders")}</Link>
          </>
        ) : (
          <Link to={"/" + user.role + "/dashboard"}>
            {t("Back to workspace")}
          </Link>
        )}
        <Inbox authorize={authorize} />
        <button onClick={refresh}>{t("Refresh")}</button>
      </header>
      <h1>
        {t(
          checkout
            ? "Checkout"
            : commission
              ? "Commission rates"
              : single
                ? "Order details"
                : admin && path.endsWith("payments")
                  ? "Payments"
                  : "Orders",
        )}
      </h1>
      {error && (
        <div role="alert">
          {error}{" "}
          {storeStatus === "missing" ? (
            <Link to="/vendor/apply">Apply to sell</Link>
          ) : storeStatus === "rejected" ? (
            <Link to="/vendor/application-status">Review application</Link>
          ) : storeStatus === "pending" ? (
            <Link to="/vendor/application-status">
              Check application status
            </Link>
          ) : storeStatus === "suspended" ? (
            <Link to="/vendor/support">Contact support</Link>
          ) : seller ? (
            <button onClick={refresh}>Try again</button>
          ) : (
            <Link to={customer ? "/account/orders" : path}>Review orders</Link>
          )}
        </div>
      )}
      {loading && !orders.length && !preview && <Skeleton />}
      <fieldset disabled={busy || loading}>
        {checkout && preview && (
          <div className="split">
            <div>
              {addressBook}
              {preview.parts.map((p) => group(preview, p))}
            </div>
            {summary(preview)}
          </div>
        )}
        {commission && rates && (
          <div className="paper">
            <p>Changes apply to new quotes. Store overrides take precedence.</p>
            {[{ name: "Marketplace default", vendor: "global" }, ...shops].map(
              (s) => (
                <form
                  key={s.vendor + version}
                  className="spread line"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const bps = Math.round(
                      Number(new FormData(e.currentTarget).get("rate")) * 100,
                    );
                    void run(async () => {
                      await request("/admin/commissions", "POST", {
                        vendor: s.vendor,
                        bps,
                      });
                      refresh();
                    });
                  }}
                >
                  <label>
                    {s.name} (%)
                    <input
                      name="rate"
                      type="number"
                      min="0"
                      max="100"
                      step="0.01"
                      required
                      defaultValue={
                        (rates.rates.find((r) => r.vendor === s.vendor)?.bps ??
                          rates.rates.find((r) => r.vendor === "global")?.bps ??
                          rates.defaultBps) / 100
                      }
                    />
                  </label>
                  <button>Save rate</button>
                </form>
              ),
            )}
          </div>
        )}
        {!checkout && !commission && !loading && !orders.length && !error && (
          <p>
            {seller ? "No paid orders yet for this store." : "No orders yet."}
          </p>
        )}
        {!single && !checkout && !commission && !storeStatus && !loading && (
          <label>
            {t("Filter by status")}{" "}
            <select value={filter} onChange={(e) => filterBy(e.target.value)}>
              <option value="">{t("All statuses")}</option>
              {[
                ...new Set(
                  orders
                    .flatMap((o) => [o.status, o.paymentStatus])
                    .filter(Boolean),
                ),
              ].map((s) => (
                <option key={s} value={s}>
                  {t(s)}
                </option>
              ))}
            </select>
          </label>
        )}
        {seller && !loading && !storeStatus && (
          <>
            <div className="vendorFilters">
              <label>
                Search orders
                <input
                  type="search"
                  value={orderSearch}
                  placeholder="Order ID, product or SKU"
                  onChange={(e) => searchOrders(e.target.value)}
                />
              </label>
              <label>
                Fulfillment
                <select
                  value={method}
                  onChange={(e) => filterMethod(e.target.value)}
                >
                  <option value="">All methods</option>
                  <option>Pickup</option>
                  <option>Delivery</option>
                </select>
              </label>
              <ExcelButton
                name="orders"
                rows={filteredOrders.flatMap((o) =>
                  o.parts.map((p) => ({
                    Order: orderId(o),
                    Date: o.createdAt,
                    Method: p.method,
                    Status: p.status,
                    Items: p.items
                      .map(
                        (i) => i.quantity + " × " + i.name + " (" + i.sku + ")",
                      )
                      .join(", "),
                    "Original total (INR)": p.total / 100,
                    "Delivery (INR)": p.delivery / 100,
                  })),
                )}
              />
            </div>
            {!!orders.length && (
              <p>
                {filteredOrders.length} of {orders.length} orders
              </p>
            )}
          </>
        )}
        {filteredOrders.map((o) => (
          <div key={orderId(o)} className="record">
            <div className="paper">
              <div className="spread">
                <h2>
                  {o.active ? (
                    <Clock3 />
                  ) : o.paymentStatus === "Paid" ? (
                    <CheckCircle2 />
                  ) : null}
                  {o.mode === "simulation" && "Demo · "}
                  {t(o.status || o.paymentStatus || "")}
                </h2>
                <b>{money(o.total)}</b>
              </div>
              <p>
                #{orderId(o)} · {new Date(o.createdAt).toLocaleString()}
              </p>
              {!seller && (
                <b>
                  {t("Payment")} · {t(o.paymentStatus || "")}
                </b>
              )}
              {!seller &&
                o.mode !== "simulation" &&
                ["Paid", "Partially refunded", "Refunded"].includes(
                  o.paymentStatus,
                ) && (
                  <button
                    onClick={() =>
                      run(async () => {
                        const url = URL.createObjectURL(
                          await request<Blob>(
                            "/orders/" + orderId(o) + "/invoice",
                          ),
                        );
                        const a = document.createElement("a");
                        a.href = url;
                        a.download = "LocalKart-" + orderId(o) + ".pdf";
                        a.click();
                        setTimeout(() => URL.revokeObjectURL(url), 30000);
                      })
                    }
                  >
                    Download invoice
                  </button>
                )}
              {o.review && <p role="alert">{o.review}</p>}
              {admin && (
                <>
                  <p>
                    {o.mode} · {o.gatewayOrder} · {o.paymentId}{" "}
                    {o.extraPayments?.join(", ")}
                  </p>
                  {o.gatewayOrder && (
                    <button
                      onClick={() =>
                        run(async () => {
                          await request(
                            "/admin/payments/" + o._id + "/reconcile",
                            "POST",
                            {},
                          );
                          refresh();
                        })
                      }
                    >
                      Reconcile payment
                    </button>
                  )}
                </>
              )}
              {seller && o.address && (
                <p>
                  {o.address.name} · {o.address.address} {o.address.pin} ·{" "}
                  {o.address.phone}
                </p>
              )}
              {customer && !single && (
                <Link to={"/account/orders/" + o.id}>
                  {o.active ? "Resume payment" : "View details"}
                </Link>
              )}
            </div>
            {(single || !customer) && (
              <div className={single ? "split" : ""}>
                <div>{o.parts.map((p) => group(o, p))}</div>
                {single && summary(o)}
              </div>
            )}
          </div>
        ))}
      </fieldset>
    </div>
  );
}
