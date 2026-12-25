import { useState, useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { toast, useWords } from "./Words";
import { Bell, ShoppingBag, Heart, MapPin, X } from "lucide-react";
import { io } from "socket.io-client";
import { currentToken, marketRequest, type User } from "./store";
import "./activity.css";
export type Authorize = <T>(fn: () => Promise<T>) => Promise<T>;
type Notification = {
  _id: string;
  title: string;
  link: string;
  read: boolean;
  createdAt: string;
};
type Messages = { unread: number; messages: Notification[] };
type Feedback = {
  _id: string;
  order: string;
  listing: string;
  rating: number;
  vendorRating: number;
  body: string;
  hidden: boolean;
};
type Summary = {
  addresses: {
    _id: string;
    details: { name: string; address: string; pin: string };
  }[];
  saved: number;
  reviews: Feedback[];
  orders: {
    id: string;
    createdAt: string;
    status: string;
    total: number;
    refunded: number;
    payment: string;
    parts: {
      name: string;
      status: string;
      items: { item: string; name: string }[];
    }[];
  }[];
};
export const money = (n: number) =>
  (n / 100).toLocaleString("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  });
export function Inbox({ authorize }: { authorize: Authorize }) {
  const t = useWords();
  const dialog = useRef<HTMLDialogElement>(null);
  const [opened, toggle] = useState(false);
  const [box, set] = useState<Messages>({ messages: [], unread: 0 }),
    [error, fail] = useState("");
  const last = useRef<string | undefined>(undefined);
  async function load() {
    try {
      const box = await authorize(() =>
        marketRequest<Messages>("/notifications"),
      );
      set(box);
      const first = box.messages[0];
      if (
        first &&
        !first.read &&
        last.current !== undefined &&
        last.current !== first._id &&
        first.link !== location.pathname + location.search
      )
        toast(first.title);
      last.current = first?._id || "";
      fail("");
    } catch {
      fail("Unable to load notifications.");
    }
  }
  useEffect(() => {
    let live = true;
    const socket = io(
      import.meta.env.VITE_SOCKET_URL || window.location.origin,
      {
        auth: (cb) => cb({ token: currentToken() }),
        transports: ["websocket"],
      },
    );
    const refresh = () => {
      if (live) void load();
    };
    socket.on("connect", refresh);
    window.addEventListener("lk-read", refresh);
    socket.on("notifications:changed", () => {
      refresh();
      window.dispatchEvent(new Event("lk-activity"));
    });
    const timer = setInterval(() => {
      if (!socket.connected) refresh();
    }, 30000);
    refresh();
    return () => {
      live = false;
      clearInterval(timer);
      window.removeEventListener("lk-read", refresh);
      socket.disconnect();
    };
  }, []);
  async function read(id: string) {
    try {
      await authorize(() =>
        marketRequest("/notifications/" + id + "/read", "PATCH", {}),
      );
      await load();
    } catch {
      fail("Could not mark as read.");
    }
  }
  return (
    <div className="inbox">
      <button
        type="button"
        aria-label={"Notifications, " + box.unread + " unread"}
        onClick={() => {
          toggle(true);
          dialog.current?.showModal();
          void load();
        }}
      >
        <Bell size={19} /> {box.unread > 0 && <b>{box.unread}</b>}
      </button>
      <dialog ref={dialog} onClose={() => toggle(false)}>
        <div className="activityRow">
          <h2>{t("Notifications")}</h2>
          <button
            aria-label="Close notifications"
            type="button"
            onClick={() => dialog.current?.close()}
          >
            <X />
          </button>
        </div>
        {error && <p role="alert">{error}</p>}
        {!!box.unread && (
          <button type="button" onClick={() => read("all")}>
            {t("Mark all as read")}
          </button>
        )}
        {!box.messages.length && <p>{t("No notifications yet.")}</p>}
        {opened &&
          box.messages.map((n) => (
            <div className={"message " + (n.read ? "" : "unread")} key={n._id}>
              <Link
                to={n.link}
                onClick={() => {
                  void read(n._id);
                  dialog.current?.close();
                }}
              >
                {t(n.title)}
              </Link>
              <time>{new Date(n.createdAt).toLocaleString()}</time>
              {!n.read && (
                <button type="button" onClick={() => read(n._id)}>
                  {t("Mark as read")}
                </button>
              )}
            </div>
          ))}
      </dialog>
    </div>
  );
}
function ReviewForm({
  existing,
  listing,
  order,
  authorize,
  done,
}: {
  existing?: Feedback;
  listing: string;
  order: string;
  authorize: Authorize;
  done: () => void;
}) {
  const [error, fail] = useState(""),
    [busy, lock] = useState(false);
  async function send(method: string, fields?: object) {
    lock(true);
    fail("");
    try {
      await authorize(() =>
        marketRequest(
          "/reviews" + (existing ? "/" + existing._id : ""),
          method,
          fields,
        ),
      );
      done();
    } catch (e) {
      fail((e as Error).message);
    } finally {
      lock(false);
    }
  }
  return (
    <form
      className="reviewForm"
      onSubmit={(e) => {
        e.preventDefault();
        const d = new FormData(e.currentTarget);
        void send(existing ? "PATCH" : "POST", {
          order,
          listing,
          rating: Number(d.get("rating")),
          vendorRating: Number(d.get("vendorRating")),
          body: d.get("body"),
        });
      }}
    >
      {existing?.hidden ? (
        <p>Hidden by moderation</p>
      ) : (
        <>
          <div className="activityRow">
            {(["rating", "vendorRating"] as const).map((k) => (
              <label key={k}>
                {k === "rating" ? "Product" : "Store"} rating
                <select name={k} defaultValue={existing?.[k] || 5}>
                  {[5, 4, 3, 2, 1].map((n) => (
                    <option key={n} value={n}>
                      {n} / 5
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          <textarea
            name="body"
            aria-label="Review text"
            required
            minLength={2}
            maxLength={1500}
            defaultValue={existing?.body}
            placeholder="How was your purchase?"
          />
          <button disabled={busy}>
            {existing ? "Update review" : "Publish review"}
          </button>
        </>
      )}
      {existing && (
        <button
          type="button"
          disabled={busy}
          onClick={() => confirm("Delete your review?") && send("DELETE")}
        >
          Delete review
        </button>
      )}
      {error && <p role="alert">{error}</p>}
    </form>
  );
}
export function CustomerSummary({
  authorize,
  user,
}: {
  authorize: Authorize;
  user: User;
}) {
  const [data, set] = useState<Summary>(),
    [tab, select] = useState(
      new URLSearchParams(window.location.search).get("tab") === "Reviews"
        ? "Reviews"
        : "Orders",
    ),
    [error, fail] = useState("");
  async function load() {
    try {
      set(await authorize(() => marketRequest<Summary>("/account/summary")));
      fail("");
    } catch (e) {
      fail((e as Error).message);
    }
  }
  useEffect(() => {
    void load();
    const refresh = () => void load();
    window.addEventListener("lk-activity", refresh);
    return () => window.removeEventListener("lk-activity", refresh);
  }, []);
  const eligible =
    data?.orders.flatMap((o) =>
      o.parts
        .filter((p) => p.status === "Completed")
        .flatMap((p) =>
          p.items.map((i) => ({ ...i, order: o.id, store: p.name })),
        ),
    ) || [];
  return (
    <div className="customerPanel">
      <Link className="brand" to="/">
        <ShoppingBag />
        Local<span>Kart</span>
      </Link>
      <h1>Hi, {user.name.split(" ")[0]}</h1>
      <p>Track your purchases and manage your shopping details.</p>
      {error && <p role="alert">{error}</p>}
      {data && (
        <>
          <p>
            <Link to="/account/returns">Returns & refunds</Link> ·{" "}
            <Link to="/account/support">Get support</Link>
          </p>
          <div className="accountMetrics">
            <Link to="/account/orders">
              <ShoppingBag />
              {data.orders.length} orders
            </Link>
            <Link to="/account/wishlist">
              <Heart />
              {data.saved} saved
            </Link>
            <button onClick={() => select("Addresses")}>
              <MapPin />
              {data.addresses.length} addresses
            </button>
          </div>
          <div className="accountTabs">
            {["Orders", "Payments", "Addresses", "Reviews"].map((t) => (
              <button
                key={t}
                className={tab === t ? "active" : ""}
                onClick={() => select(t)}
              >
                {t}
              </button>
            ))}
          </div>
          {["Orders", "Payments"].includes(tab) &&
            (!data.orders.length ? (
              <p>
                No orders yet. <Link to="/">Explore products</Link>
              </p>
            ) : (
              data.orders.map((o) => (
                <Link
                  to={"/account/orders/" + o.id}
                  key={o.id}
                  className="accountRecord"
                >
                  <div className="activityRow">
                    <b>{tab === "Orders" ? o.status : o.payment}</b>
                    {money(o.total)}
                  </div>
                  <time>{new Date(o.createdAt).toLocaleString()}</time>
                  {tab === "Orders"
                    ? o.parts.map((p) => (
                        <p key={p.name + p.items[0].item}>
                          {p.name} · {p.status}
                        </p>
                      ))
                    : !!o.refunded && <p>Refunded {money(o.refunded)}</p>}
                </Link>
              ))
            ))}
          {tab === "Addresses" && (
            <>
              {!data.addresses.length && (
                <p>Save a delivery address at checkout.</p>
              )}
              {data.addresses.map((a) => (
                <div className="accountRecord" key={a._id}>
                  {a.details.name} · {a.details.address} {a.details.pin}
                  <button
                    onClick={async () => {
                      if (confirm("Remove address?"))
                        try {
                          await authorize(() =>
                            marketRequest("/addresses/" + a._id, "DELETE"),
                          );
                          await load();
                        } catch (e) {
                          fail((e as Error).message);
                        }
                    }}
                  >
                    Remove
                  </button>
                </div>
              ))}
            </>
          )}
          {tab === "Reviews" && (
            <>
              {!eligible.length && <p>Completed purchases will appear here.</p>}
              {!user.verified && (
                <p>Verify your email before posting a review.</p>
              )}
              {eligible.map((i) => (
                <div key={i.order + i.item} className="accountRecord">
                  <b>
                    {i.name} · {i.store}
                  </b>
                  {user.verified && (
                    <ReviewForm
                      existing={data.reviews.find(
                        (r) => r.order === i.order && r.listing === i.item,
                      )}
                      listing={i.item}
                      order={i.order}
                      authorize={authorize}
                      done={load}
                    />
                  )}
                </div>
              ))}
            </>
          )}
        </>
      )}
    </div>
  );
}
