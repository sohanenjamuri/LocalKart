import ExcelButton from "./ExcelButton";
import "./vendor.css";
import { useState, useEffect, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { marketRequest, type User } from "./store";
import { Inbox, money, type Authorize } from "./Activity";
import "./operations.css";
type Entry = { at: string; action: string; reason?: string };
type Row = Entry & {
  _id: string;
  status: string;
  subject: string;
  messages: { at: string; sender: string; body: string }[];
  name: string;
  amount: number;
  order: string;
  quantity: number;
  history: Entry[];
  gross: number;
  commission: number;
  net: number;
  eligibleAt: string;
  paidAt?: string;
  actor: string;
  target: string;
};
type Option = {
  order: string;
  part: string;
  item: string;
  name: string;
  max: number;
  end: string;
};
type Data = { rows: Row[]; options?: Option[]; days: number };
const when = (s: string) =>
  new Date(s).toLocaleString("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  });
export default function Operations({
  user,
  authorize,
}: {
  user: User;
  authorize: Authorize;
}) {
  const admin = user.role === "admin",
    buyer = user.role === "customer",
    root = "/" + (buyer ? "account" : user.role);
  const page = location.pathname
    .split("/")
    .pop()!
    .replace(/^refunds$/, "returns");
  const links: Record<string, string> = {
    returns: "Returns & refunds",
    support: "Support",
    ...(!buyer ? { settlements: "Settlements" } : {}),
    ...(admin ? { "audit-logs": "Audit log" } : {}),
  };
  const path =
    page === "support"
      ? "/support/tickets"
      : page === "audit-logs"
        ? "/admin/audit-logs"
        : "/" + page;
  const [data, set] = useState<Data>(),
    [error, fail] = useState(""),
    [busy, lock] = useState(false),
    [choice, choose] = useState("");
  const order = new URLSearchParams(location.search).get("order");
  const options = (data?.options || []).filter(
    (i) => !order || order === i.order,
  );
  const selected =
    options.find((o) => o.part + o.item === choice) || options[0];
  async function load() {
    try {
      set(await authorize(() => marketRequest<Data>(path)));
    } catch (e) {
      fail((e as Error).message);
    }
  }
  useEffect(() => {
    void load();
    window.addEventListener("lk-activity", load);
    const timer = setInterval(load, 15000);
    return () => {
      clearInterval(timer);
      window.removeEventListener("lk-activity", load);
    };
  }, []);
  async function save(e: FormEvent<HTMLFormElement>, row?: Row) {
    e.preventDefault();
    const form = e.currentTarget,
      f = new FormData(form),
      action = ((e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement)
        ?.value;
    const payload =
      page === "support"
        ? action === "Close"
          ? { close: true }
          : { body: f.get("body"), subject: f.get("subject") }
        : page === "settlements"
          ? {}
          : row
            ? { action, reason: f.get("reason"), restock: f.has("restock") }
            : {
                ...selected,
                reason: f.get("reason"),
                quantity: Number(f.get("quantity")),
              };
    lock(true);
    fail("");
    try {
      await authorize(() =>
        marketRequest(
          path + (row ? "/" + row._id : ""),
          row && page !== "settlements" ? "PATCH" : "POST",
          payload,
        ),
      );
      form.reset();
      choose("");
      await load();
    } catch (e) {
      fail((e as Error).message);
    } finally {
      lock(false);
    }
  }
  const [settlementStatus, setStatus] = useState("");
  const rows =
    data?.rows.filter(
      (r) =>
        page !== "settlements" ||
        !settlementStatus ||
        r.status === settlementStatus,
    ) ?? [];
  const total = (key: "gross" | "commission" | "net") =>
    money(rows.reduce((n, r) => n + r[key], 0));
  function actions(s: string) {
    if (buyer) return s === "Rejected" ? ["Dispute", "Accept"] : [];
    if (s === "Approved") return ["Receive"];
    if (admin)
      return s === "Disputed"
        ? ["Approve", "Decline"]
        : s === "Refund failed"
          ? ["Retry"]
          : [];
    return s === "Requested" ? ["Approve", "Reject"] : [];
  }
  return (
    <div className="ops">
      <header>
        <Link to={root + (buyer ? "" : "/dashboard")}>
          ← LocalKart · {buyer ? "My account" : "Dashboard"}
        </Link>
        <Inbox authorize={authorize} />
      </header>
      <nav>
        {Object.entries(links).map(([k, label]) => (
          <Link
            aria-current={page === k ? "page" : undefined}
            key={k}
            to={root + "/" + k}
          >
            {label}
          </Link>
        ))}
      </nav>
      <h1>{links[page] || "Access restricted"}</h1>
      {error && <p role="alert">{error}</p>}
      {!data && !error && <p>Loading…</p>}
      {data && (
        <fieldset disabled={busy}>
          {page === "returns" && buyer && (
            <section>
              <h2>Request a return</h2>
              <p>
                You have {data.days} days from completion. Submit one item at a
                time per store. Delivery is refunded with the last item.
              </p>
              {order && <Link to="/account/returns">View all purchases</Link>}
              {selected ? (
                <form onSubmit={save}>
                  <label>
                    Purchased item
                    <select
                      value={selected.part + selected.item}
                      onChange={(e) => choose(e.target.value)}
                    >
                      {options.map((i) => (
                        <option key={i.part + i.item} value={i.part + i.item}>
                          {i.name} · #{i.order.slice(-6)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Quantity · Return by {when(selected.end)}
                    <input
                      name="quantity"
                      type="number"
                      required
                      min="1"
                      max={selected.max}
                      defaultValue="1"
                      key={selected.part + selected.item}
                    />
                  </label>
                  <label>
                    Reason for return
                    <textarea
                      name="reason"
                      required
                      minLength={3}
                      maxLength={600}
                    />
                  </label>
                  <button>Submit return</button>
                </form>
              ) : (
                <p>No items available to return.</p>
              )}
            </section>
          )}
          {page === "support" && !admin && (
            <section>
              <h2>Open a ticket</h2>
              <form onSubmit={save}>
                <label>
                  Subject
                  <input
                    required
                    name="subject"
                    minLength={3}
                    maxLength={120}
                  />
                </label>
                <label>
                  How can we help?
                  <textarea name="body" required maxLength={2000} />
                </label>
                <button>Send ticket</button>
              </form>
            </section>
          )}
          {page === "settlements" && (
            <p>
              Simulated payouts only. Open returns hold funds until resolved. No
              money moves.
            </p>
          )}
          {page === "audit-logs" && <p>Latest 200 actions</p>}
          {page === "settlements" && !admin && (
            <>
              <div className="vendorFilters">
                <label>
                  Settlement status
                  <select
                    value={settlementStatus}
                    onChange={(e) => setStatus(e.target.value)}
                  >
                    <option value="">All settlements</option>
                    {[...new Set(data.rows.map((r) => r.status))].map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </label>
                <ExcelButton
                  name="settlements"
                  rows={rows.map((r) => ({
                    Order: r.order,
                    Status: r.status,
                    "Gross (INR)": r.gross / 100,
                    "Commission (INR)": r.commission / 100,
                    "Net (INR)": r.net / 100,
                    "Return window ends": r.eligibleAt,
                    "Simulated payout": r.paidAt ?? "",
                  }))}
                />
              </div>
              <section>
                <h2>Earnings · {rows.length} settlements</h2>
                <p>
                  Gross {total("gross")} · Commission {total("commission")} ·
                  Net {total("net")}
                </p>
                <p>
                  Simulated payouts{" "}
                  {money(
                    rows
                      .filter((r) => r.status === "Settled")
                      .reduce((n, r) => n + r.net, 0),
                  )}{" "}
                  · Awaiting payout{" "}
                  {money(
                    rows
                      .filter(
                        (r) => !["Settled", "Reversed"].includes(r.status),
                      )
                      .reduce((n, r) => n + r.net, 0),
                  )}
                </p>
              </section>
            </>
          )}
          {!rows.length && <p>No records yet.</p>}
          {rows.map((r) => (
            <article key={r._id}>
              {r.status && <strong>{r.status}</strong>}
              <h2>{r.subject || r.name || r.action}</h2>
              {r.order && <small>Order #{r.order}</small>}
              {page === "audit-logs" && (
                <p>
                  {when(r.at)} · {r.actor} · {r.target}
                </p>
              )}
              {page === "support" && (
                <>
                  <small>Ticket #{r._id}</small>
                  {r.messages.map((m, i) => (
                    <p key={i}>
                      <b>{m.sender}</b> · {when(m.at)}
                      <br />
                      {m.body}
                    </p>
                  ))}
                  {r.status !== "Closed" && (
                    <form onSubmit={(e) => save(e, r)}>
                      <label>
                        Reply
                        <textarea required name="body" maxLength={2000} />
                      </label>
                      <div>
                        <button>Send reply</button>{" "}
                        <button formNoValidate value="Close">
                          Close ticket
                        </button>
                      </div>
                    </form>
                  )}
                </>
              )}
              {page === "settlements" && (
                <>
                  <p>
                    Gross {money(r.gross)} · Commission {money(r.commission)} ·{" "}
                    <b>Net {money(r.net)}</b>
                  </p>
                  <small>Return window ends {when(r.eligibleAt)}</small>
                  {admin && r.status === "Eligible" && (
                    <form onSubmit={(e) => save(e, r)}>
                      <button>Simulate payout</button>
                    </form>
                  )}
                </>
              )}
              {page === "returns" && (
                <>
                  <p>
                    {r.quantity} × item · Refund {money(r.amount)}
                  </p>
                  {!!actions(r.status).length && (
                    <form onSubmit={(e) => save(e, r)}>
                      <label>
                        Decision notes
                        <textarea
                          required
                          minLength={3}
                          name="reason"
                          maxLength={600}
                        />
                      </label>
                      {r.status === "Approved" && (
                        <label>
                          <input type="checkbox" name="restock" /> Add saleable
                          units back to stock
                        </label>
                      )}
                      <div>
                        {actions(r.status).map((a) => (
                          <button key={a} value={a}>
                            {a === "Receive"
                              ? "Confirm receipt & refund"
                              : a === "Accept"
                                ? "Accept rejection"
                                : a}
                          </button>
                        ))}
                      </div>
                    </form>
                  )}
                </>
              )}
              {r.history?.map((h, i) => (
                <p key={i}>
                  <b>{h.action}</b> · {when(h.at)} {h.reason && "— " + h.reason}
                </p>
              ))}
            </article>
          ))}
        </fieldset>
      )}
    </div>
  );
}
