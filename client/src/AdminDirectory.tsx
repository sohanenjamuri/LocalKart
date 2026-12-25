import { useEffect, useState, type ComponentType } from "react";
import { Link } from "react-router-dom";
import type { Request, Save, Data, Shop } from "./marketTypes";
import { money } from "./Activity";
import ExcelButton from "./ExcelButton";
import "./directory.css";
type Person = {
  _id: string;
  name: string;
  email: string;
  phone?: string;
  role: "customer" | "vendor";
  verified: boolean;
  suspended: boolean;
  createdAt: string;
  orderCount: number;
};
type Order = {
  id: string;
  createdAt: string;
  status: string;
  paymentStatus: string;
  total: number;
  discount: number;
  delivery: number;
  refunded: number;
  parts: {
    name: string;
    method: string;
    status: string;
    total: number;
    items: {
      name: string;
      variant: string;
      quantity: number;
      amount: number;
      returned: number;
    }[];
  }[];
};
const date = (value: string) => new Date(value).toLocaleString("en-IN");
function History({ person, request }: { person: Person; request: Request }) {
  const [orders, set] = useState<Order[]>(),
    [error, fail] = useState(""),
    [open, toggle] = useState(false);
  async function load() {
    toggle(!open);
    if (open || orders) return;
    fail("");
    try {
      set(await request<Order[]>("/admin/customers/" + person._id + "/orders"));
    } catch (e) {
      fail((e as Error).message);
    }
  }
  return (
    <>
      <button aria-expanded={open} onClick={load}>
        Order history ({person.orderCount})
      </button>
      {open && (
        <div>
          {error ? (
            <p role="alert">{error}</p>
          ) : !orders ? (
            <p>Loading orders…</p>
          ) : !orders.length ? (
            <p>No orders yet.</p>
          ) : (
            <>
              <ExcelButton
                name="orders"
                rows={orders.map((o) => ({
                  Customer: person.email,
                  Order: o.id,
                  Date: o.createdAt,
                  Status: o.status,
                  Payment: o.paymentStatus,
                  Stores: o.parts.map((p) => p.name).join(", "),
                  "Total (INR)": o.total / 100,
                  "Delivery (INR)": o.delivery / 100,
                  "Discount (INR)": o.discount / 100,
                  "Refunded (INR)": o.refunded / 100,
                }))}
              />
              {orders.map((o) => (
                <div className="orderRecord" key={o.id}>
                  <strong>
                    #{o.id} · {date(o.createdAt)}
                  </strong>
                  <p>
                    {o.status} · {o.paymentStatus} · Total {money(o.total)}
                  </p>
                  <p>
                    Discount {money(o.discount)} · Delivery {money(o.delivery)}{" "}
                    · Refunded {money(o.refunded)}
                  </p>
                  {o.parts.map((p, i) => (
                    <div key={i}>
                      <strong>
                        {p.name} · {p.method} · {p.status} · {money(p.total)}
                      </strong>
                      <ul>
                        {p.items.map((item, j) => (
                          <li key={j}>
                            {item.quantity} × {item.name} {item.variant} ·{" "}
                            {money(item.amount)}{" "}
                            {item.returned > 0 &&
                              " · Returned " + item.returned}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              ))}
            </>
          )}
        </div>
      )}
    </>
  );
}
function Review({ shop, save }: { shop: Shop; save: Save }) {
  const [reason, set] = useState("");
  const actions =
    shop.status === "pending"
      ? ["approved", "rejected"]
      : shop.status === "approved"
        ? ["suspended"]
        : shop.status === "suspended"
          ? ["approved"]
          : [];
  return (
    <>
      {shop.reason && <p>Latest reason · {shop.reason}</p>}
      {!!shop.decisions?.length && (
        <details>
          <summary>Decision history ({shop.decisions.length})</summary>
          {shop.decisions
            .slice()
            .reverse()
            .map((d, i) => (
              <p key={i}>
                {date(d.at)} · {d.status} {d.reason && " · " + d.reason}
              </p>
            ))}
        </details>
      )}
      {!!actions.length && (
        <div className="decision">
          <label>
            Decision reason
            <input
              value={reason}
              maxLength={500}
              onChange={(e) => set(e.target.value)}
              placeholder="Shared with the vendor"
            />
          </label>
          <div className="row">
            {actions.map((status) => (
              <button
                key={status}
                className={status === "approved" ? "solid" : "caution"}
                disabled={status !== "approved" && !reason.trim()}
                onClick={() =>
                  void save("/admin/vendors/" + shop._id + "/status", "PATCH", {
                    status,
                    reason: reason.trim(),
                  })
                }
              >
                {status === "approved"
                  ? "Approve"
                  : status === "rejected"
                    ? "Reject"
                    : "Suspend"}
              </button>
            ))}
          </div>
        </div>
      )}
      {actions.some((a) => a !== "approved") && (
        <small>A reason is required to reject or suspend a store.</small>
      )}
    </>
  );
}
function Account({ person: p, save }: { person: Person; save: Save }) {
  const action = p.suspended ? "Reactivate account" : "Suspend account";
  return (
    <details>
      <summary>Manage account</summary>
      <p>
        {p.verified ? "Verified email" : "Unverified email"} · Joined{" "}
        {date(p.createdAt)}
      </p>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          void save(
            "/admin/people/" + p._id,
            "PATCH",
            Object.fromEntries(new FormData(e.currentTarget)),
          );
        }}
      >
        <label>
          Full name
          <input
            name="name"
            defaultValue={p.name}
            required
            minLength={2}
            maxLength={60}
          />
        </label>
        <label>
          Phone
          <input
            name="phone"
            defaultValue={p.phone}
            type="tel"
            pattern="[+]?[0-9]{7,15}"
            title="7 to 15 digits with optional leading +"
          />
        </label>
        <button>Save profile</button>
      </form>
      <button
        className="caution"
        onClick={() => {
          if (
            confirm(
              action +
                " for " +
                p.email +
                "?" +
                (p.suspended
                  ? ""
                  : " This ends their sessions and blocks sign-in."),
            )
          )
            void save("/users/" + p._id + "/suspension", "PATCH", {
              suspended: !p.suspended,
            });
        }}
      >
        {action}
      </button>
    </details>
  );
}
export default function AdminDirectory({
  page,
  request,
  save,
  data,
  Details,
}: {
  page: string;
  request: Request;
  save: Save;
  data: Data;
  Details: ComponentType<{ shop: Shop }>;
}) {
  const role =
    page === "customers" ? "customer" : page === "users" ? "all" : "vendor";
  const [people, set] = useState<Person[]>(),
    [error, fail] = useState(""),
    [query, search] = useState(""),
    [access, filter] = useState(""),
    [status, review] = useState("");
  useEffect(() => {
    let live = true;
    request<Person[]>("/admin/people?role=" + role)
      .then((rows) => {
        if (live) set(rows);
      })
      .catch((e) => {
        if (live) fail(e.message);
      });
    return () => {
      live = false;
    };
  }, [role]);
  if (error) return <p role="alert">{error}</p>;
  if (!people) return <p>Loading accounts…</p>;
  const stores = new Map(data.shops.map((s) => [s.vendor, s]));
  const q = query.trim().toLowerCase(),
    digits = /^[+()\d\s-]+$/.test(q) ? q.replace(/\D/g, "") : "";
  const rows = people
    .map((p) => ({
      p,
      s: stores.get(p._id),
      state: p.suspended ? "Suspended" : "Active",
    }))
    .filter(
      ({ p, s, state }) =>
        (!access || state === access) &&
        (!status || (s?.status ?? "No application") === status) &&
        ([p.name, p.email, p.phone, s?.name, s?.owner, s?.email, s?.phone].some(
          (v) => v?.toLowerCase().includes(q),
        ) ||
          (digits &&
            [p.phone, s?.phone].some((v) =>
              v?.replace(/\D/g, "").includes(digits),
            ))),
    )
    .sort(
      (a, b) =>
        Number(b.s?.status === "pending") - Number(a.s?.status === "pending"),
    );
  return (
    <div className="directory">
      <h1>
        {role === "vendor"
          ? "Vendor review"
          : role === "customer"
            ? "Customers"
            : "Users"}
      </h1>
      {role === "vendor" && (
        <p>
          {data.shops.filter((s) => s.status === "pending").length} pending ·{" "}
          {data.shops.length} applications
        </p>
      )}
      {role === "vendor" && !data.categories.length && (
        <Link to="/admin/categories">Create your first category</Link>
      )}
      <div className="filters">
        <label>
          Search accounts
          <input
            type="search"
            placeholder="Name, email, phone or store"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </label>
        <label>
          Account access
          <select value={access} onChange={(e) => filter(e.target.value)}>
            <option value="">All accounts</option>
            <option>Active</option>
            <option>Suspended</option>
          </select>
        </label>
        {role === "vendor" && (
          <label>
            Store status
            <select value={status} onChange={(e) => review(e.target.value)}>
              <option value="">All stores</option>
              {[
                "pending",
                "approved",
                "rejected",
                "suspended",
                "No application",
              ].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
        )}
        <ExcelButton
          name={role === "all" ? "users" : role + "s"}
          rows={rows.map(({ p, s, state }) => ({
            Name: p.name,
            Role: p.role,
            Email: p.email,
            Phone: p.phone ?? "",
            Access: state,
            Verified: p.verified ? "Yes" : "No",
            Joined: p.createdAt,
            Orders: p.orderCount,
            Store: s?.name ?? "",
            Owner: s?.owner ?? "",
            "Store email": s?.email ?? "",
            "Store phone": s?.phone ?? "",
            "Store status": s?.status ?? "",
            Reason: s?.reason ?? "",
          }))}
        />
      </div>
      <p aria-live="polite">
        {rows.length} of {people.length} accounts
      </p>
      {!rows.length && <p>No matching accounts.</p>}
      {rows.map(({ p, s, state }) => (
        <div className="panel" key={p._id}>
          <div className="row">
            <strong>{p.name}</strong>
            <span>
              {p.role} · {state} account
            </span>
            {s && <small className="storeState">{s.status}</small>}
          </div>
          <p>
            {p.email} · {p.phone || "No phone on file"}
          </p>
          <Account person={p} save={save} />
          {p.role === "customer" ? (
            <History person={p} request={request} />
          ) : s ? (
            <div className="storeRecord">
              <Details shop={s} />
              <p>
                {s.owner} · {s.email} · {s.phone} ·{" "}
                {data.categories.find((c) => c._id === s.category)?.name}
              </p>
              <p>{s.location.coordinates.slice().reverse().join(", ")}</p>
              <Review shop={s} save={save} />
            </div>
          ) : (
            <p>No store application submitted.</p>
          )}
        </div>
      ))}
    </div>
  );
}
