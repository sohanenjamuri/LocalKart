import { useWords, Display, Skeleton, toast } from "./Words";
import ExcelButton from "./ExcelButton";
import "./vendor.css";
import AdminDirectory from "./AdminDirectory";
import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { ShoppingBag, Store, Package } from "lucide-react";
import { marketRequest, type User } from "./store";
import { Application, ProductEditor, image, values } from "./Editors";
import type { Data, Item, Shop, Request, Save } from "./marketTypes";
import "./market.css";
import { lazy, Suspense } from "react";
import { Inbox } from "./Activity";
import { mixListings } from "./mixListings";
import Management from "./Management";
const Analytics = lazy(() => import("./Analytics"));

const price = new Intl.NumberFormat("en-IN", {
  currency: "INR",
  style: "currency",
});
function Details({ shop: s }: { shop: Shop }) {
  return (
    <>
      {s.banner && <img className="cover" src={image(s.banner)} alt="" />}
      <div className="row">
        {s.logo ? (
          <img className="thumb" alt="" src={image(s.logo)} />
        ) : (
          <Store />
        )}
        <h2>{s.name}</h2>
      </div>
      {s.tagline && (
        <div className="storeTag" style={{ background: s.accent || "#5046df" }}>
          {s.tagline}
        </div>
      )}
      <p>{s.description}</p>
      <p>
        {s.address} · {s.hours}
      </p>
      <div className="row">
        {s.pickup && <small>Pickup</small>}
        {s.radius > 0 && <small>Delivery within {s.radius} km</small>}
      </div>
    </>
  );
}
function Products({
  data,
  mode,
  save,
}: {
  data: Data;
  mode: string;
  save: Save;
}) {
  const publicView = mode === "store",
    inventory = mode === "inventory";
  const catalog = new Map(data.catalog.map((p) => [p._id, p]));
  const vendor = !publicView && mode !== "admin";
  const [query, search] = useState(""),
    [stock, filterStock] = useState(
      new URLSearchParams(location.search).get("stock") === "restock"
        ? "restock"
        : "",
    ),
    [status, filterStatus] = useState("");
  const items = publicView
    ? mixListings(
        data.items,
        (i) => catalog.get(i.catalog)?.name ?? i.catalog,
        (i) => catalog.get(i.catalog)?.brand ?? i.catalog,
      )
    : data.items.filter((i) => {
        if (!vendor) return true;
        if (inventory && i.status === "archived") return false;
        const p = catalog.get(i.catalog),
          left = i.stock - i.reserved;
        return (
          (!status ||
            (status === "blocked" ? i.blocked : i.status === status)) &&
          (!stock ||
            (stock === "restock"
              ? left <= i.threshold
              : stock === "empty"
                ? left === 0
                : left > i.threshold)) &&
          [i.sku, p?.name, p?.brand, i.variant]
            .join(" ")
            .toLowerCase()
            .includes(query.trim().toLowerCase())
        );
      });
  return (
    <div className={publicView ? "tiles" : "stack"}>
      {vendor && (
        <div className="vendorFilters">
          <label>
            Find products
            <input
              type="search"
              value={query}
              placeholder="Name, brand, variant or SKU"
              onChange={(e) => search(e.target.value)}
            />
          </label>
          <label>
            Stock level
            <select value={stock} onChange={(e) => filterStock(e.target.value)}>
              <option value="">All levels</option>
              <option value="restock">Needs restocking</option>
              <option value="empty">Sold out</option>
              <option value="healthy">Above threshold</option>
            </select>
          </label>
          <label>
            Listing status
            <select
              value={status}
              onChange={(e) => filterStatus(e.target.value)}
            >
              <option value="">All listings</option>
              {[
                ...new Set(
                  data.items
                    .filter((i) => !inventory || i.status !== "archived")
                    .map((i) => i.status),
                ),
                "blocked",
              ].map((s) => (
                <option value={s} key={s}>
                  {s[0].toUpperCase() + s.slice(1)}
                </option>
              ))}
            </select>
          </label>
          <ExcelButton
            name={inventory ? "inventory" : "products"}
            rows={items.map((i) => ({
              SKU: i.sku,
              Product: catalog.get(i.catalog)?.name ?? "",
              Brand: catalog.get(i.catalog)?.brand ?? "",
              Variant: i.variant ?? "",
              Status: i.blocked ? "Blocked" : i.status,
              "Price (INR)": i.price,
              "On hand": i.stock,
              Reserved: i.reserved,
              Available: i.stock - i.reserved,
              "Alert at": i.threshold,
            }))}
          />
        </div>
      )}
      {!items.length && (
        <p className="panel">
          {vendor && (query || stock || status)
            ? "No matching listings."
            : "No listings yet."}
        </p>
      )}
      {items.map((i) => {
        const p = catalog.get(i.catalog),
          available = i.stock - i.reserved;
        return (
          <div className="panel" key={i._id}>
            {publicView && i.images[0] && (
              <img className="cover" src={image(i.images[0])} alt={p?.name} />
            )}
            <div className="row">
              {!publicView &&
                (i.images.length ? (
                  <img className="thumb" src={image(i.images[0])} alt="" />
                ) : (
                  <Package />
                ))}
              <div>
                <h3>
                  {p?.name} {i.variant}
                </h3>
                <p>
                  {[
                    p?.brand,
                    data.categories.find((c) => c._id === p?.category)?.name,
                    !publicView && i.sku,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </div>
              <b>{price.format(i.price)}</b>
              {i.original > i.price && (
                <>
                  <del>{price.format(i.original)}</del>
                  <small>
                    {Math.round(100 * (1 - i.price / i.original))}% off
                  </small>
                </>
              )}
              {!publicView && <small>{i.blocked ? "Blocked" : i.status}</small>}
              <small
                className={available <= i.threshold || !available ? "warn" : ""}
              >
                {!available
                  ? "Out of stock"
                  : available <= i.threshold
                    ? "Low stock · " + available
                    : available + " available"}
              </small>
            </div>
            {publicView ? (
              <>
                <Link to={"/products/" + i._id}>View product</Link>
                <p>{i.description}</p>
                <p>{i.specs}</p>
                <div className="row">
                  {i.images.slice(1).map((id) => (
                    <a key={id} href={image(id)}>
                      <img className="thumb" src={image(id)} alt={p?.name} />
                    </a>
                  ))}
                </div>
                <p>
                  {[i.pickup && "Pickup", i.delivery && "Delivery"]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </>
            ) : mode === "admin" ? (
              <div className="row">
                {data.shops.find((s) => s.vendor === i.vendor)?.name}
                <button
                  onClick={() =>
                    save("/admin/products/" + i._id + "/status", "PATCH", {
                      blocked: !i.blocked,
                    })
                  }
                >
                  {i.blocked ? "Unblock" : "Block listing"}
                </button>
              </div>
            ) : inventory ? (
              <Adjustment item={i} save={save} />
            ) : (
              <div className="row">
                <Link to={"/vendor/products/edit/" + i._id}>Edit listing</Link>
                {i.status !== "archived" && (
                  <button
                    onClick={() =>
                      confirm("Archive " + i.sku + "?") &&
                      save("/vendor/products/" + i._id, "DELETE")
                    }
                  >
                    Archive
                  </button>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
function Adjustment({ item, save }: { item: Item; save: Save }) {
  return (
    <>
      <p>
        {item.stock} on hand · {item.reserved} reserved · Alert at{" "}
        {item.threshold}
      </p>
      <form
        className="row"
        onSubmit={(e) => {
          const d = values(e);
          void save("/vendor/inventory/" + item._id, "PATCH", {
            delta: +d.delta,
            reason: d.reason,
          });
        }}
      >
        <label>
          Stock change
          <input name="delta" placeholder="+10 or -2" type="number" required />
        </label>
        <label>
          Reason
          <input name="reason" maxLength={100} required />
        </label>
        <button className="solid">Adjust stock</button>
      </form>
      <details>
        <summary>Stock history</summary>
        {[...item.movements].reverse().map((m, n) => (
          <p key={n}>
            {new Date(m.at).toLocaleString()} · {m.delta > 0 ? "+" : ""}
            {m.delta} · {m.reason}
          </p>
        ))}
      </details>
    </>
  );
}
function Admin({
  data,
  page,
  save,
  request,
}: {
  request: Request;
  data: Data;
  page: string;
  save: Save;
}) {
  if (page === "categories")
    return (
      <>
        <h1>Categories</h1>
        <form
          className="panel row"
          onSubmit={(e) => {
            const d = values(e);
            void save("/admin/categories", "POST", d);
          }}
        >
          <input
            aria-label="New category"
            placeholder="Category name"
            required
            name="name"
          />
          <button className="solid">Add category</button>
        </form>
        {data.categories.map((c) => (
          <form
            className="panel row"
            key={c._id}
            onSubmit={(e) => {
              const d = values(e);
              void save("/admin/categories/" + c._id, "PATCH", {
                name: d.name,
                active: !!d.active,
              });
            }}
          >
            <input
              aria-label="Category name"
              required
              name="name"
              defaultValue={c.name}
            />
            <label>
              <input type="checkbox" name="active" defaultChecked={c.active} />{" "}
              Active
            </label>
            <button>Save</button>
          </form>
        ))}
      </>
    );
  if (page === "products")
    return (
      <>
        <h1>Product moderation</h1>
        <Products data={data} mode="admin" save={save} />
      </>
    );
  return (
    <AdminDirectory
      key={page}
      data={data}
      page={page}
      save={save}
      request={request}
      Details={Details}
    />
  );
}
function Vendor({
  data,
  page,
  save,
  user,
  request,
}: {
  data: Data;
  page: string;
  save: Save;
  user: User;
  request: Request;
}) {
  const s = data.shop;
  if (
    (!s || ["rejected", "approved"].includes(s.status)) &&
    ["apply", "store-settings"].includes(page)
  )
    return data.categories.length ? (
      <Application
        data={data}
        save={save}
        request={request}
        name={user.name}
        email={user.email}
      />
    ) : (
      <p className="panel">
        An administrator needs to add an active business category before you can
        apply.
      </p>
    );
  if (s?.status !== "approved" || page === "application-status")
    return (
      <div className="panel">
        <h1>{s?.name || "Start selling locally"}</h1>
        {s ? (
          <>
            <small>{s.status}</small>
            <p>
              {s.reason ||
                (s.status === "pending"
                  ? "Your application is awaiting review."
                  : "Your store is approved.")}
            </p>
          </>
        ) : (
          <p>
            Share your business details for review. Once approved, you can
            publish listings and manage stock.
          </p>
        )}
        {(!s || s.status === "rejected") && (
          <Link className="solid" to="/vendor/apply">
            {s ? "Revise application" : "Apply to sell"}
          </Link>
        )}
      </div>
    );
  if (page === "products/add" || page.startsWith("products/edit/")) {
    const item = data.items.find((i) => page.endsWith("/" + i._id));
    if (!item && page !== "products/add") return <p>Listing not found.</p>;
    return (
      <ProductEditor
        data={data}
        shop={s}
        item={item}
        request={request}
        save={save}
      />
    );
  }
  if (page === "analytics")
    return <Link to="/vendor/settlements">View settlement report →</Link>;
  const active = data.items.filter((i) => i.status !== "archived");
  return (
    <>
      <div className="row">
        <h1>{page === "inventory" ? "Inventory" : s.name}</h1>
        <Link className="solid" to="/vendor/products/add">
          Add product
        </Link>
        <Link to={"/store/" + s.slug}>View store</Link>
      </div>
      <div className="tiles">
        {[
          ["Listings", active.length],
          [
            "Low stock",
            active.filter(
              (i) =>
                i.stock > i.reserved && i.stock - i.reserved <= i.threshold,
            ).length,
          ],
          ["Out of stock", active.filter((i) => i.stock === i.reserved).length],
        ].map(([label, count]) => (
          <div className="panel" key={label}>
            {label}
            <h2>{count}</h2>
          </div>
        ))}
      </div>
      {page === "dashboard" &&
        active.some((i) => i.stock - i.reserved <= i.threshold) && (
          <div className="stockNotice">
            <strong>Restock alerts</strong>
            <p>
              {active
                .filter((i) => i.stock - i.reserved <= i.threshold)
                .slice(0, 5)
                .map((i) => i.sku + " · " + (i.stock - i.reserved) + " left")
                .join(" / ")}
            </p>
            <Link to="/vendor/inventory?stock=restock">
              Review stock levels →
            </Link>
          </div>
        )}
      <Products data={data} save={save} mode={page} />
    </>
  );
}
export function Market({
  user,
  authorize,
  logout,
}: {
  user: User | null;
  authorize: <T>(fn: () => Promise<T>) => Promise<T>;
  logout: () => Promise<void>;
}) {
  const t = useWords();
  const path = useLocation().pathname,
    navigate = useNavigate();
  const [area, ...parts] = path.slice(1).split("/"),
    page = parts.join("/");
  const [data, set] = useState<Data>(),
    [error, fail] = useState(""),
    [busy, lock] = useState(false),
    [version, reload] = useState(0);
  const publicPage = area === "stores" || area === "store";
  const [missingStore, setMissingStore] = useState(false);
  const request: Request = (url, method, body) =>
    authorize(() => marketRequest(url, method, body));
  useEffect(() => {
    let live = true;
    setMissingStore(false);
    fail("");
    async function load() {
      const d: Data = { shops: [], categories: [], catalog: [], items: [] };
      if (area === "store")
        return marketRequest<Data>("/vendors/" + page + "/store");
      if (area === "stores") d.shops = await marketRequest("/stores");
      else if (area === "admin") {
        d.categories = await request("/admin/categories");
        d.shops = await request("/admin/vendors");
        if (page === "products") {
          d.items = await request("/admin/products");
          d.catalog = await request("/catalog");
        }
      } else {
        d.shop = await request("/vendor/profile");
        d.categories = await request("/categories");
        if (d.shop?.status === "approved") {
          d.catalog = await request("/catalog");
          d.items = await request("/vendor/products");
        }
      }
      return d;
    }
    load()
      .then((d) => {
        if (live) set(d);
      })
      .catch((e) => {
        if (live && area === "store" && e?.status === 404) {
          set(undefined);
          setMissingStore(true);
        } else if (live) fail(e.message);
      });
    return () => {
      live = false;
    };
  }, [version, path]);
  const save: Save = async (url, method, body, redirect) => {
    if (busy || document.querySelector(".market form [role=status]")) return;
    lock(true);
    fail("");
    try {
      await request(url, method, body);
      toast("Changes saved");
      if (redirect) navigate(redirect);
      else {
        set(undefined);
        reload((n) => n + 1);
      }
    } catch (e) {
      fail((e as Error).message);
    } finally {
      lock(false);
    }
  };
  const tabs =
    area === "admin"
      ? [
          "dashboard",
          "vendors",
          "customers",
          "users",
          "reviews",
          "coupons",
          "categories",
          "products",
          "orders",
          "payments",
          "commissions",
          "returns",
          "support",
          "settlements",
          "audit-logs",
        ]
      : area === "vendor"
        ? [
            "dashboard",
            "analytics",
            "reviews",
            "products",
            "inventory",
            "orders",
            "coupons",
            "store-settings",
            "returns",
            "support",
            "settlements",
          ]
        : [];
  return (
    <div className="market">
      <header>
        <Link className="brand" to="/">
          <ShoppingBag />
          Local<span>Kart</span>
        </Link>
        {!publicPage && <strong>{area} workspace</strong>}
        <div className="row">
          {area === "admin" && (
            <Link to="/admin/account?tab=security">Change password</Link>
          )}
          <Display />
          {user && user.role !== "admin" && (
            <Link to="/messages">{t("Messages")}</Link>
          )}
          {user && <Inbox authorize={authorize} />}
          {user ? (
            <>
              <Link
                to={
                  publicPage
                    ? user.role === "customer"
                      ? "/account"
                      : "/" + user.role + "/dashboard"
                    : "/" + area + "/account"
                }
              >
                {publicPage ? "My account" : user.name}
              </Link>
              <button
                onClick={() =>
                  logout().catch(() => fail("Could not sign out."))
                }
              >
                {t("Sign out")}
              </button>
            </>
          ) : (
            <Link to="/login">Sign in</Link>
          )}
        </div>
      </header>
      <div className="wrap">
        <nav>
          {tabs.map((tab) => (
            <Link
              className={page.startsWith(tab) ? "chosen" : ""}
              key={tab}
              to={"/" + area + "/" + tab}
            >
              {t(tab.replace("-", " "))}
            </Link>
          ))}
          <Link to="/stores">{t("Stores")}</Link>
        </nav>
        {error && (
          <div role="alert">
            {error}{" "}
            <button
              onClick={() => {
                fail("");
                reload((n) => n + 1);
              }}
            >
              Reload
            </button>
          </div>
        )}
        {missingStore ? (
          <section className="empty">
            <h1>Store not found</h1>
            <Link to="/stores">Back to stores</Link>
          </section>
        ) : !data ? (
          !error && <Skeleton />
        ) : (
          <fieldset key={version} disabled={busy}>
            {!publicPage &&
              ["dashboard", "analytics"].includes(page) &&
              (area === "admin" || data.shop?.status === "approved") && (
                <Suspense fallback={<p>Loading analytics…</p>}>
                  <Analytics role={area} request={request} />
                </Suspense>
              )}
            {!publicPage && ["reviews", "coupons"].includes(page) ? (
              <Management
                page={page}
                area={area}
                data={data}
                request={request}
                save={save}
              />
            ) : area === "stores" ? (
              <>
                <h1>{t("Local stores")}</h1>
                {!data.shops.length && (
                  <p className="panel">No approved stores yet.</p>
                )}
                <div className="tiles">
                  {data.shops.map((s) => (
                    <Link className="panel" key={s._id} to={"/store/" + s.slug}>
                      <Details shop={s} />
                    </Link>
                  ))}
                </div>
              </>
            ) : area === "store" ? (
              <>
                <div className="panel">
                  <Details shop={data.shop!} />
                  <p>
                    {data.shop?.ratings
                      ? data.shop.ratings.average.toFixed(1) +
                        " / 5 · " +
                        data.shop.ratings.count +
                        " store ratings"
                      : "No ratings yet"}
                  </p>
                </div>
                <h1>{t("Products")}</h1>
                <Products data={data} mode="store" save={save} />
              </>
            ) : area === "admin" ? (
              <Admin request={request} page={page} data={data} save={save} />
            ) : (
              <Vendor
                user={user!}
                page={page}
                data={data}
                save={save}
                request={request}
              />
            )}
          </fieldset>
        )}
      </div>
    </div>
  );
}
