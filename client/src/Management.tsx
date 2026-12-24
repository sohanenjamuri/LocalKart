import { useEffect, useState } from "react";
import type { Request, Save, Data } from "./marketTypes";
import { money } from "./Activity";
import "./analytics.css";
type Coupon = {
  _id: string;
  code: string;
  percent: number;
  fixed: number;
  minimum: number;
  cap: number;
  expires: string;
  disabled: boolean;
  vendor: string;
  limit: number;
  perCustomer: number;
};
type Review = {
  _id: string;
  author: string;
  listing: string;
  body: string;
  rating: number;
  hidden: boolean;
  reportedBy: string[];
};
type Customer = {
  _id: string;
  name: string;
  email: string;
  suspended: boolean;
  orders: {
    _id: string;
    total: number;
    paymentStatus: string;
    createdAt: string;
  }[];
};
export default function Management({
  area,
  page,
  request,
  save,
  data,
}: {
  area: string;
  page: string;
  request: Request;
  save: Save;
  data: Data;
}) {
  const path = "/" + area + "/" + page;
  const [rows, set] = useState<(Coupon | Review | Customer)[]>(),
    [error, fail] = useState(""),
    [q, search] = useState(""),
    [kind, choose] = useState("percent");
  useEffect(() => {
    request<(Coupon | Review | Customer)[]>(path)
      .then(set)
      .catch((e) => fail(e.message));
  }, [path]);
  if (error) return <p role="alert">{error}</p>;
  if (!rows) return <p role="status">Loading…</p>;
  if (page === "reviews")
    return (
      <>
        <h1>Review moderation</h1>
        {(rows as Review[])
          .sort((a, b) => b.reportedBy.length - a.reportedBy.length)
          .map((r) => (
            <div className="panel" key={r._id}>
              <small>
                {r.hidden ? "Hidden" : r.reportedBy.length + " reports"}
              </small>
              <h3>
                {r.author} · {r.rating}/5
              </h3>
              <p>{r.body}</p>
              <div className="row">
                <button
                  onClick={() =>
                    save(path + "/" + r._id, "PATCH", { hidden: !r.hidden })
                  }
                >
                  {r.hidden ? "Restore review" : "Hide review"}
                </button>
                {!r.hidden && r.reportedBy.length > 0 && (
                  <button
                    onClick={() =>
                      save(path + "/" + r._id, "PATCH", { hidden: false })
                    }
                  >
                    Dismiss reports
                  </button>
                )}
              </div>
            </div>
          ))}
      </>
    );
  if (page === "customers")
    return (
      <>
        <h1>Customers</h1>
        <input
          aria-label="Search customers"
          placeholder="Search name or email"
          value={q}
          onChange={(e) => search(e.target.value)}
        />
        {(rows as Customer[])
          .filter((c) =>
            (c.name + " " + c.email).toLowerCase().includes(q.toLowerCase()),
          )
          .map((c) => (
            <div className="panel" key={c._id}>
              <h3>{c.name}</h3>
              <div className="activityRow">
                {c.email}
                <button
                  onClick={() =>
                    confirm(
                      (c.suspended ? "Reactivate " : "Suspend ") +
                        c.email +
                        "?",
                    ) &&
                    save("/users/" + c._id + "/suspension", "PATCH", {
                      suspended: !c.suspended,
                    })
                  }
                >
                  {c.suspended ? "Reactivate" : "Suspend"}
                </button>
              </div>
              <details>
                <summary>{c.orders.length} orders</summary>
                {c.orders.map((o) => (
                  <p key={o._id}>
                    {new Date(o.createdAt).toLocaleDateString()} ·{" "}
                    {o.paymentStatus} · {money(o.total)} · #{o._id}
                  </p>
                ))}
              </details>
            </div>
          ))}
      </>
    );
  return (
    <>
      <h1>Coupons</h1>
      <form
        className="management panel"
        onSubmit={(e) => {
          e.preventDefault();
          const d = Object.fromEntries(new FormData(e.currentTarget)) as Record<
            string,
            string
          >;
          void save(path, "POST", {
            code: d.code,
            vendor: d.vendor || undefined,
            [kind]: +d.value,
            minimum: +d.minimum,
            cap: +d.cap,
            expires: new Date(d.expires).toISOString(),
            limit: +d.limit,
            perCustomer: +d.perCustomer,
          });
        }}
      >
        <h2>Create a coupon</h2>
        <label>
          Coupon code
          <input name="code" pattern="[a-zA-Z0-9_\-]{3,25}" required />
        </label>
        {area === "admin" && (
          <label>
            Applies to
            <select name="vendor">
              <option value="">All stores</option>
              {data.shops
                .filter((s) => s.status === "approved")
                .map((s) => (
                  <option key={s.vendor} value={s.vendor}>
                    {s.name}
                  </option>
                ))}
            </select>
          </label>
        )}
        <label>
          Discount type
          <select value={kind} onChange={(e) => choose(e.target.value)}>
            <option value="percent">Percentage</option>
            <option value="fixed">Fixed amount</option>
          </select>
        </label>
        <label>
          Discount ({kind === "percent" ? "%" : "₹"})
          <input
            name="value"
            type="number"
            min=".01"
            step=".01"
            max={kind === "percent" ? 100 : 10000000}
            required
          />
        </label>
        <label>
          Minimum spend (₹)
          <input
            name="minimum"
            type="number"
            defaultValue="0"
            min="0"
            step=".01"
            required
          />
        </label>
        <label>
          Maximum discount (₹)
          <input name="cap" type="number" min=".01" step=".01" required />
        </label>
        <label>
          Total uses
          <input
            name="limit"
            type="number"
            min="1"
            defaultValue="100"
            required
          />
        </label>
        <label>
          Uses per customer
          <input
            name="perCustomer"
            type="number"
            min="1"
            defaultValue="1"
            required
          />
        </label>
        <label>
          Expires (local time)
          <input name="expires" type="datetime-local" required />
        </label>
        <button className="solid">Create coupon</button>
      </form>
      {(rows as Coupon[]).map((c) => (
        <div className="panel" key={c._id}>
          <div className="activityRow">
            <h3>
              {c.code} · {c.percent ? c.percent + "%" : "₹" + c.fixed} off
            </h3>
            <small>
              {c.vendor
                ? data.shops.find((s) => s.vendor === c.vendor)?.name ||
                  "Your store"
                : "All stores"}
            </small>
          </div>
          <p>
            Minimum ₹{c.minimum} · Up to ₹{c.cap} · Expires{" "}
            {new Date(c.expires).toLocaleString()}
          </p>
          {c.disabled ? (
            "Disabled"
          ) : Date.parse(c.expires) < Date.now() ? (
            "Expired"
          ) : (
            <button
              onClick={() =>
                confirm("Disable " + c.code + "?") &&
                save(path + "/" + c._id, "PATCH", { disabled: true })
              }
            >
              Disable coupon
            </button>
          )}
        </div>
      ))}
    </>
  );
}
