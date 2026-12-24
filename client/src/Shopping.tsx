import { useState, useEffect, useRef } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  ArrowRight,
  Heart,
  ShoppingCart,
  MapPin,
  Search,
  ShoppingBag,
  UserRound,
  LayoutGrid,
  List,
  Star,
  X,
  Trash2,
  LocateFixed,
  Store,
  Package,
  ChevronRight,
} from "lucide-react";
import { marketRequest, type User } from "./store";
import { image } from "./Editors";
import "./shopping.css";
import { Inbox } from "./Activity";
type Seller = {
  vendor: string;
  name: string;
  slug: string;
  address: string;
  distance?: number;
  radius: number;
  location: { coordinates: number[] };
};
type Item = {
  id: string;
  catalog: string;
  name: string;
  brand: string;
  category: string;
  store: Seller;
  variant: string;
  description: string;
  specs: string;
  tags: string;
  images: string[];
  price: number;
  original: number;
  available: number;
  pickup: boolean;
  delivery: boolean;
  deliverable: boolean;
  rating: number;
  feedback: { _id: string; author: string; rating: number; body: string }[];
};
type Catalog = {
  trending: string[];
  best: string[];
  items: Item[];
  categories: { _id: string; name: string }[];
  stores: Seller[];
};
type Cart = {
  lines: { item: string; quantity: number; amount: number; pickup: boolean }[];
  saved: string[];
  subtotal: number;
  savings: number;
  delivery: number;
  discount: number;
  total: number;
  valid: boolean;
  coupon: string;
};
const money = (n: number) =>
  n.toLocaleString("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
const osm = (s: Seller) =>
  "https://www.openstreetmap.org/?mlat=" +
  s.location.coordinates[1] +
  "&mlon=" +
  s.location.coordinates[0] +
  "#map=16/" +
  s.location.coordinates[1] +
  "/" +
  s.location.coordinates[0];
const distance = (s: Seller) =>
  s.distance === undefined ? "" : s.distance.toFixed(1) + " km away";
const percent = (i: Item) => Math.round(100 * (1 - i.price / i.original));
const recent = () =>
  JSON.parse(sessionStorage.getItem("lk-recent") || "[]") as string[];
function Picture({ item, index = 0 }: { item: Item; index?: number }) {
  return item.images[index] ? (
    <img src={image(item.images[index])} alt={item.name} />
  ) : (
    <div className="blank">
      <Package size={48} />
    </div>
  );
}
function Price({ item: i }: { item: Item }) {
  return (
    <div className="price">
      <b>{money(i.price)}</b>
      {i.original > i.price && (
        <>
          <del>{money(i.original)}</del>
          <small>{percent(i)}% off</small>
        </>
      )}
    </div>
  );
}
export default function Shopping({
  user,
  authorize,
}: {
  user: User | null;
  authorize: <T>(fn: () => Promise<T>) => Promise<T>;
}) {
  const { pathname: path, search } = useLocation(),
    go = useNavigate();
  const query = new URLSearchParams(search),
    param = (key: string) => query.get(key) || "";
  const [data, set] = useState<Catalog>(),
    [basket, update] = useState<Cart>(),
    [coupons, offers] = useState<
      {
        code: string;
        percent?: number;
        fixed?: number;
        vendor?: string;
        minimum: number;
        cap: number;
      }[]
    >([]),
    [pos, locate] = useState(""),
    [place, label] = useState("Set location"),
    [area, areaText] = useState(""),
    [denied, deny] = useState(""),
    [error, fail] = useState(""),
    [notice, say] = useState(""),
    [busy, lock] = useState(false),
    [term, type] = useState(param("q")),
    [focused, focus] = useState(false),
    [list, layout] = useState(false),
    [slide, view] = useState(0),
    [version, reload] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const [compareSort, orderBy] = useState("price");
  const customer = user?.role === "customer",
    home = path === "/",
    cart = path === "/cart",
    saved = path === "/account/wishlist",
    detail = path.startsWith("/products/"),
    comparing = path === "/compare";
  const key = detail ? path.split("/")[2] : param("item");
  const fetchCart = () =>
    authorize(() => marketRequest<Cart>("/cart", "GET", undefined, pos));
  useEffect(() => {
    if (cart && customer)
      void authorize(() => marketRequest<typeof coupons>("/coupons"))
        .then(offers)
        .catch(() => offers([]));
  }, [cart, customer]);
  useEffect(() => {
    let live = true;
    set(undefined);
    fail("");
    void Promise.all([
      marketRequest<Catalog>("/products", "GET", undefined, pos),
      customer ? fetchCart() : undefined,
    ])
      .then(([d, b]) => {
        if (live) {
          set(d);
          update(b);
        }
      })
      .catch((e) => {
        if (live) fail(e.message);
      });
    return () => {
      live = false;
    };
  }, [pos, user?.id, version]);
  useEffect(() => {
    window.scrollTo(0, 0);
    type(param("q"));
    focus(false);
    view(0);
    say("");
    if (detail && key)
      sessionStorage.setItem(
        "lk-recent",
        JSON.stringify([key, ...recent().filter((x) => x !== key)].slice(0, 8)),
      );
  }, [path, search]);
  useEffect(() => {
    if (notice) {
      const t = setTimeout(() => say(""), 3300);
      return () => clearTimeout(t);
    }
  }, [notice]);
  const items = data?.items || [],
    shops = data?.stores || [],
    categories = data?.categories || [];
  const find = (id: string) => items.find((i) => i.id === id);
  const product = find(key);
  const rating = (i: Item) =>
    i.rating ? (
      <span className="stars">
        <Star size={14} fill="currentColor" />
        {i.rating.toFixed(1)} ({i.feedback.length})
      </span>
    ) : (
      <span>Unrated</span>
    );
  function change(name: string, value: string) {
    query.delete("page");
    if (value) query.set(name, value);
    else query.delete(name);
    go("/products?" + query);
  }
  function choose(coordinates: number[], title: string) {
    locate(coordinates.join(","));
    label(title);
    dialog.current?.close();
    deny("");
    areaText("");
    if (!coordinates.length) {
      orderBy("price");
      if (param("km") || param("delivery") || param("sort") === "distance") {
        query.delete("km");
        query.delete("delivery");
        if (param("sort") === "distance") query.delete("sort");
        go(path + "?" + query);
      }
    }
  }
  function signin() {
    go("/login", { state: { shopping: path + search } });
  }
  async function mutate(
    url: string,
    method: string,
    body?: object,
    success = "",
    redirect = false,
  ) {
    if (!user) return signin();
    if (!customer) {
      fail("Please use a customer account to shop.");
      return;
    }
    if (busy) return;
    lock(true);
    fail("");
    say("");
    try {
      const b = await authorize(() =>
        marketRequest<Cart>(url, method, body, pos),
      );
      update(b);
      if (url === "/cart/quote")
        set(await marketRequest<Catalog>("/products", "GET", undefined, pos));
      if (redirect) go("/checkout");
      else say(success);
    } catch (e) {
      fail((e as Error).message);
    } finally {
      lock(false);
    }
  }
  const add = (i: Item, buy = false) => (
    <button
      disabled={busy || !i.available || (!!pos && !i.deliverable && !i.pickup)}
      className={buy ? "outline" : "cta"}
      onClick={() =>
        mutate(
          "/cart/items",
          "POST",
          { item: i.id },
          i.name + " added to cart",
          buy,
        )
      }
    >
      {!i.available
        ? "Out of stock"
        : pos && !i.deliverable && !i.pickup
          ? "Outside delivery area"
          : buy
            ? "Buy now"
            : "Add to cart"}
    </button>
  );
  function heart(i: Item) {
    const liked = basket?.saved.includes(i.id);
    return (
      <button
        className={"heart " + (liked ? "liked" : "")}
        aria-label={(liked ? "Remove from wishlist " : "Save ") + i.name}
        disabled={busy}
        onClick={() =>
          mutate(
            "/wishlist/items" + (liked ? "/" + i.id : ""),
            liked ? "DELETE" : "POST",
            { item: i.id },
            liked ? "Removed from wishlist" : "Saved to wishlist",
          )
        }
      >
        <Heart size={19} fill={liked ? "currentColor" : "none"} />
      </button>
    );
  }
  const match = (i: Item, q: string) =>
    [
      i.name,
      i.brand,
      i.variant,
      i.tags,
      i.store.name,
      i.description,
      categories.find((c) => c._id === i.category)?.name,
    ]
      .join(" ")
      .toLowerCase()
      .includes(q.trim().toLowerCase());
  const unique = (all: Item[]) =>
    all.filter(
      (i, n) =>
        all.findIndex(
          (x) => x.catalog === i.catalog && x.variant === i.variant,
        ) === n,
    );
  const peers = (i: Item) =>
    items.filter((x) => x.catalog === i.catalog && x.variant === i.variant);
  function grid(all: Item[], rows = false) {
    return (
      <div className={"cards " + (rows ? "rows" : "")}>
        {all.map((i) => (
          <div key={i.id} className="tile">
            <Link className="pic" to={"/products/" + i.id}>
              <Picture item={i} />
            </Link>
            {heart(i)}
            <div className="info">
              <div className="between">
                <span>{i.brand}</span>
                {rating(i)}
              </div>
              <Link className="title" to={"/products/" + i.id}>
                {i.name}
              </Link>
              <span>{i.variant}</span>
              <Price item={i} />
              <div className="vendor">
                {i.store.name} {distance(i.store)}
              </div>
              <div className="fulfill">
                {[
                  i.pickup && "Pickup",
                  i.deliverable
                    ? "Delivery"
                    : !pos && i.delivery
                      ? "Set location for delivery"
                      : "",
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </div>
              {add(i)}
              {peers(i).length > 1 && (
                <Link className="compare" to={"/compare?item=" + i.id}>
                  Compare {peers(i).length} stores
                </Link>
              )}
            </div>
          </div>
        ))}
      </div>
    );
  }
  const empty = (msg: string) => (
    <div className="empty">
      <ShoppingBag size={38} />
      <h2>{msg}</h2>
      <Link to="/products">Explore all products</Link>
    </div>
  );
  const section = (title: string, all: Item[], sort = "") =>
    all.length > 0 && (
      <div className="shelf">
        <div className="between">
          <h2>{title}</h2>
          {sort && (
            <Link to={"/products?sort=" + sort}>
              View all <ChevronRight size={16} />
            </Link>
          )}
        </div>
        {grid(unique(all).slice(0, 4))}
      </div>
    );
  function landing() {
    const best = unique([...items].sort((a, b) => percent(b) - percent(a)));
    const viewed = recent().flatMap((k) => find(k) || []);
    const favorites = new Set(
      [...viewed, ...(basket?.saved || []).flatMap((k) => find(k) || [])].map(
        (i) => i.category,
      ),
    );
    const featured = unique([...items].sort((a, b) => b.rating - a.rating));
    return (
      <>
        <div className="hero">
          <div>
            <strong>THE NEIGHBOURHOOD EDIT</strong>
            <h1>
              Shop around
              <br />
              the corner.
            </h1>
            <p>Compare prices at local shops and choose pickup or delivery.</p>
            <Link to="/products">
              Explore products <ArrowRight size={19} />
            </Link>
          </div>
          <img src="/market.svg" alt="" />
        </div>
        {!items.length && empty("No published listings yet")}
        {section("Featured products", featured, "rating")}
        {section(
          "Best sellers",
          data?.best.flatMap((k) => find(k) || []) || [],
        )}
        <div className="shelf">
          <div className="between">
            <h2>{pos ? "Nearby stores" : "Explore stores"}</h2>
            <Link to="/stores">
              All stores <ChevronRight size={16} />
            </Link>
          </div>
          <div className="stores">
            {shops
              .filter((s) => items.some((i) => i.store.vendor === s.vendor))
              .slice(0, 4)
              .map((s) => (
                <Link to={"/products?vendor=" + s.vendor} key={s.vendor}>
                  <Store />
                  <div>
                    {s.name}
                    <span>{distance(s) || s.address}</span>
                  </div>
                </Link>
              ))}
          </div>
        </div>
        {section(
          "Special offers",
          best.filter((i) => percent(i) > 0),
          "deal",
        )}
        {section("Recently viewed", viewed)}
        {section(
          "Trending in local carts",
          items
            .filter((i) => data?.trending.includes(i.id))
            .sort(
              (a, b) =>
                data!.trending.indexOf(a.id) - data!.trending.indexOf(b.id),
            ),
        )}
        {section(
          "Recommended for you",
          featured.filter(
            (i) => favorites.has(i.category) && !viewed.includes(i),
          ),
        )}
        {section("New arrivals", items, "new")}
      </>
    );
  }
  function listing() {
    const cat = param("category") || path.split("/")[2] || "";
    const vendor = param("vendor");
    const criteria = (i: Item) =>
      match(i, param("q")) &&
      (!cat || cat === i.category) &&
      (!vendor || vendor === i.store.vendor) &&
      (!param("brand") || param("brand") === i.brand) &&
      i.price >= Number(param("min")) &&
      (!param("max") || i.price <= Number(param("max"))) &&
      i.rating >= Number(param("rating")) &&
      (!param("km") ||
        (i.store.distance !== undefined &&
          i.store.distance <= Number(param("km")))) &&
      (!param("stock") || i.available > 0) &&
      (!param("pickup") || i.pickup) &&
      (!param("delivery") || i.deliverable);
    const sort = param("sort");
    const filtered = items
      .filter(criteria)
      .sort((a, b) =>
        sort === "low"
          ? a.price - b.price
          : sort === "high"
            ? b.price - a.price
            : sort === "distance"
              ? (a.store.distance || 0) - (b.store.distance || 0)
              : sort === "popular"
                ? b.feedback.length - a.feedback.length || b.rating - a.rating
                : sort === "rating"
                  ? b.rating - a.rating
                  : sort === "deal"
                    ? percent(b) - percent(a)
                    : 0,
      );
    const pages = Math.ceil(filtered.length / 12),
      page = Math.min(pages, Math.max(1, parseInt(param("page")) || 1)) || 1;
    const select = (
      name: string,
      title: string,
      options: string[][],
      disabled = false,
    ) => (
      <label>
        {title}
        <select
          value={name === "category" ? cat : param(name)}
          onChange={(e) => change(name, e.target.value)}
          disabled={disabled}
        >
          <option value="">All</option>
          {options.map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
    );
    return (
      <>
        <div className="between top">
          <h2>
            {param("q")
              ? "Results for “" + param("q") + "”"
              : shops.find((s) => s.vendor === vendor)?.name ||
                categories.find((c) => c._id === cat)?.name ||
                "All products"}{" "}
            <span>({filtered.length})</span>
          </h2>
          <div className="tools">
            <select
              aria-label="Sort products"
              value={sort}
              onChange={(e) => change("sort", e.target.value)}
            >
              <option value="new">Newest</option>
              <option value="low">Price ↑</option>
              <option value="high">Price ↓</option>
              <option value="popular">Most reviewed</option>
              <option value="rating">Top rated</option>
              <option value="deal">Biggest discount</option>
              <option disabled={!pos} value="distance">
                Nearest
              </option>
            </select>
            <button aria-label="Grid view" onClick={() => layout(false)}>
              <LayoutGrid />
            </button>
            <button aria-label="List view" onClick={() => layout(true)}>
              <List />
            </button>
          </div>
        </div>
        <div className="results">
          <div className="filters">
            <div className="between">
              <b>Filters</b>
              <Link to="/products">Clear</Link>
            </div>
            {select(
              "category",
              "Category",
              categories.map((c) => [c._id, c.name]),
            )}
            {select(
              "brand",
              "Brand",
              [...new Set(items.map((i) => i.brand).filter(Boolean))].map(
                (b) => [b, b],
              ),
            )}
            {select(
              "vendor",
              "Store",
              shops.map((s) => [s.vendor, s.name]),
            )}
            <div className="tools">
              {["min", "max"].map((k) => (
                <label key={k}>
                  {k === "min" ? "Min ₹" : "Max ₹"}
                  <input
                    type="number"
                    min={0}
                    value={param(k)}
                    onChange={(e) => change(k, e.target.value)}
                  />
                </label>
              ))}
            </div>
            {select(
              "rating",
              "Rating",
              ["3", "4", "5"].map((r) => [r, r + " stars & up"]),
            )}
            {select(
              "km",
              "Distance",
              ["1", "3", "5", "10", "20"].map((r) => [
                r,
                "Within " + r + " km",
              ]),
              !pos,
            )}
            {!pos && (
              <button onClick={() => dialog.current?.showModal()}>
                Set location to filter distance
              </button>
            )}
            {["stock", "pickup", "delivery"].map((k, n) => (
              <label key={k}>
                <input
                  type="checkbox"
                  disabled={k === "delivery" && !pos}
                  checked={!!param(k)}
                  onChange={(e) => change(k, e.target.checked ? "1" : "")}
                />{" "}
                {["In stock", "Store pickup", "Delivers here"][n]}
              </label>
            ))}
          </div>
          <div>
            {filtered.length
              ? grid(filtered.slice((page - 1) * 12, page * 12), list)
              : empty("No matching products")}
            {pages > 1 && (
              <div className="pager">
                <button
                  disabled={page <= 1}
                  onClick={() => change("page", String(page - 1))}
                >
                  Previous
                </button>
                {page} / {pages}
                <button
                  disabled={page >= pages}
                  onClick={() => change("page", String(page + 1))}
                >
                  Next
                </button>
              </div>
            )}
          </div>
        </div>
      </>
    );
  }
  function details(i: Item) {
    const variants = unique(
      items.filter(
        (x) => x.catalog === i.catalog && x.store.vendor === i.store.vendor,
      ),
    );
    const comparisons = peers(i).sort((a, b) =>
      compareSort === "distance"
        ? (a.store.distance ?? 0) - (b.store.distance ?? 0)
        : compareSort === "rating"
          ? b.rating - a.rating
          : compareSort === "stock"
            ? b.available - a.available
            : a.price - b.price,
    );
    return (
      <>
        {!comparing && (
          <div className="details">
            <div>
              <div className="pic">
                <Picture item={i} index={slide} />
              </div>
              <div className="tools">
                {i.images.length > 1 &&
                  i.images.map((id, n) => (
                    <button key={id} onClick={() => view(n)}>
                      <img
                        width="65"
                        src={image(id)}
                        alt={"Photo " + (n + 1)}
                      />
                    </button>
                  ))}
              </div>
            </div>
            <div>
              <Link to={"/products?category=" + i.category}>
                {categories.find((c) => c._id === i.category)?.name}
              </Link>
              <h1>{i.name}</h1>
              <p>
                {i.brand} · {i.variant}
              </p>
              {rating(i)}
              <Price item={i} />
              {variants.length > 1 &&
                variants.map((v) => (
                  <Link className="outline" key={v.id} to={"/products/" + v.id}>
                    {v.variant}
                  </Link>
                ))}
              <p>{i.description}</p>
              <p>{i.specs}</p>
              <Link to={"/store/" + i.store.slug}>{i.store.name}</Link>
              <p>
                {i.store.address} {distance(i.store)}
              </p>
              <a href={osm(i.store)} target="_blank" rel="noreferrer">
                View on OpenStreetMap ↗
              </a>
              <b>
                {i.available} available {i.pickup && " · Pickup"}
              </b>
              <p>
                {i.delivery
                  ? pos
                    ? i.deliverable
                      ? "Delivery available"
                      : "Outside delivery area"
                    : "Delivery within " + i.store.radius + " km"
                  : "Pickup only"}
              </p>
              <div className="tools">
                {add(i)}
                {add(i, true)}
                {heart(i)}
              </div>
            </div>
          </div>
        )}
        <div className="between">
          <h2>
            Compare prices · {i.name} {i.variant}
          </h2>
          <div className="tools">
            <select
              aria-label="Compare by"
              value={compareSort}
              onChange={(e) => orderBy(e.target.value)}
            >
              <option value="price">Lowest price</option>
              <option value="distance" disabled={!pos}>
                Nearest
              </option>
              <option value="rating">Top rated</option>
              <option value="stock">Available stock</option>
            </select>
          </div>
        </div>
        {comparisons.map((x) => (
          <div className="line" key={x.id}>
            <Link to={"/products/" + x.id}>{x.store.name}</Link>
            <span>
              {distance(x.store)} {x.pickup && " · Pickup"}{" "}
              {x.deliverable && " · Delivery"}
            </span>
            {rating(x)}
            <b>{money(x.price)}</b>
            {add(x)}
          </div>
        ))}
        {!comparing && (
          <>
            <h2>Customer reviews</h2>
            {!i.feedback.length && <p>No reviews yet.</p>}
            {i.feedback.map((r, n) => (
              <div className="line" key={n}>
                <b>
                  {r.author} · {r.rating}/5
                </b>
                {r.body}
                {user && (
                  <button
                    onClick={async () => {
                      try {
                        await authorize(() =>
                          marketRequest(
                            "/reviews/" + r._id + "/report",
                            "POST",
                            {},
                          ),
                        );
                        say("Review reported for moderation");
                      } catch (e) {
                        fail((e as Error).message);
                      }
                    }}
                  >
                    Report review
                  </button>
                )}
              </div>
            ))}
            {section(
              "Related products",
              items.filter(
                (x) => x.category === i.category && x.catalog !== i.catalog,
              ),
            )}
          </>
        )}
      </>
    );
  }
  function cartView(b: Cart) {
    if (saved)
      return b.saved.length ? (
        <>
          <h2>My wishlist</h2>
          {grid(b.saved.flatMap((k) => find(k) || []))}
          {b.saved
            .filter((k) => !find(k))
            .map((k) => (
              <button
                key={k}
                onClick={() => mutate("/wishlist/items/" + k, "DELETE")}
              >
                Remove unavailable listing
              </button>
            ))}
        </>
      ) : (
        empty("Your wishlist is empty")
      );
    if (!b.lines.length) return empty("Your cart is empty");
    const groups = [...new Set(b.lines.map((l) => find(l.item)?.store.vendor))];
    const pickups = groups.filter(
      (k) =>
        k &&
        b.lines.some(
          (l) =>
            find(l.item)?.store.vendor === k &&
            l.pickup &&
            find(l.item)?.deliverable,
        ),
    );
    const quote = (coupon: string, pickup = pickups) =>
      mutate(
        "/cart/quote",
        "POST",
        { coupon, pickup },
        "Prices and stock checked",
      );
    return (
      <>
        <h2>Your cart</h2>
        <div className="cartbody">
          <div>
            {groups.map((v) => {
              const lines = b.lines.filter(
                (l) => find(l.item)?.store.vendor === v,
              );
              const s = shops.find((s) => s.vendor === v);
              return (
                <div className="box" key={v || "missing"}>
                  <h3>{s?.name || "No longer available"}</h3>
                  {lines.map((l) => {
                    const i = find(l.item);
                    return (
                      <div key={l.item} className="line">
                        {i && (
                          <>
                            <Picture item={i} />
                            <div>
                              <Link to={"/products/" + i.id}>{i.name}</Link>
                              <span>
                                {i.variant} · {money(i.price)}
                              </span>
                              <span>
                                {l.pickup
                                  ? "Pickup"
                                  : i.deliverable
                                    ? "Delivery"
                                    : "Delivery unavailable — set location"}
                              </span>
                              {l.quantity > i.available && (
                                <strong>Only {i.available} available</strong>
                              )}
                            </div>
                          </>
                        )}
                        <div className="tools">
                          <button
                            aria-label="Decrease quantity"
                            disabled={!i || busy || l.quantity <= 1}
                            onClick={() =>
                              mutate("/cart/items/" + l.item, "PATCH", {
                                quantity: Math.min(
                                  l.quantity - 1,
                                  i!.available,
                                ),
                              })
                            }
                          >
                            −
                          </button>
                          {l.quantity}
                          <button
                            aria-label="Increase quantity"
                            disabled={!i || busy || l.quantity >= i.available}
                            onClick={() =>
                              mutate("/cart/items/" + l.item, "PATCH", {
                                quantity: l.quantity + 1,
                              })
                            }
                          >
                            +
                          </button>
                        </div>
                        <b>{money(l.amount)}</b>
                        <button
                          aria-label="Remove item"
                          disabled={busy}
                          onClick={() =>
                            mutate("/cart/items/" + l.item, "DELETE")
                          }
                        >
                          <Trash2 size={18} />
                        </button>
                      </div>
                    );
                  })}
                  {v &&
                    lines.some(
                      (l) => find(l.item)?.pickup && find(l.item)?.deliverable,
                    ) && (
                      <label>
                        <input
                          type="checkbox"
                          disabled={busy}
                          checked={pickups.includes(v)}
                          onChange={(e) =>
                            quote(
                              b.coupon,
                              e.target.checked
                                ? [...pickups, v]
                                : pickups.filter((x) => x !== v),
                            )
                          }
                        />{" "}
                        Pick up eligible items
                      </label>
                    )}
                </div>
              );
            })}
            <button
              onClick={() =>
                confirm("Remove all items?") && mutate("/cart", "DELETE")
              }
            >
              Clear cart
            </button>
          </div>
          <div className="box">
            <h3>Estimated total</h3>
            <form
              key={b.coupon}
              onSubmit={(e) => {
                e.preventDefault();
                quote(String(new FormData(e.currentTarget).get("coupon")));
              }}
            >
              <input
                aria-label="Coupon code"
                placeholder="Coupon code"
                name="coupon"
                defaultValue={b.coupon}
              />
              <button disabled={busy}>Apply</button>
            </form>
            <details>
              <summary>Browse coupons</summary>
              {coupons
                .filter((c) => !c.vendor || groups.includes(c.vendor))
                .map((c) => (
                  <div key={c.code}>
                    <button disabled={busy} onClick={() => quote(c.code)}>
                      {c.code} · {c.fixed ? "₹" + c.fixed : c.percent + "%"} off
                    </button>
                    <p>
                      {shops.find((s) => s.vendor === c.vendor)?.name ||
                        "All stores"}{" "}
                      · Min ₹{c.minimum} · Up to ₹{c.cap}
                    </p>
                  </div>
                ))}
            </details>
            <p>
              Items before discounts <b>{money(b.subtotal + b.savings)}</b>
            </p>
            <p>
              Product savings <b>−{money(b.savings)}</b>
            </p>
            <p>
              Coupon {b.coupon}
              <b>−{money(b.discount)}</b>
            </p>
            <p>
              Delivery <b>{money(b.delivery)}</b>
            </p>
            <hr />
            <p>
              Total <b>{money(b.total)}</b>
            </p>
            {!b.valid && (
              <strong>Check stock and delivery before continuing.</strong>
            )}
            <button
              className="cta"
              disabled={busy}
              onClick={() => quote(b.coupon)}
            >
              Recheck prices & stock
            </button>
            <Link className="cta" to="/checkout">
              Continue to checkout
            </Link>
            <p>Choose delivery or pickup at checkout.</p>
          </div>
        </div>
      </>
    );
  }
  return (
    <div className="shop">
      <div className="shell">
        <header>
          <Link className="brand" to="/">
            <ShoppingBag />
            Local<span>Kart</span>
          </Link>
          <button className="where" onClick={() => dialog.current?.showModal()}>
            <MapPin size={19} />
            {place}
          </button>
          <form
            className="search"
            onSubmit={(e) => {
              e.preventDefault();
              focus(false);
              go("/products?q=" + encodeURIComponent(term));
            }}
          >
            <Search size={20} />
            <input
              aria-label="Search products"
              placeholder="Search products, brands and stores"
              value={term}
              onFocus={() => focus(true)}
              onBlur={() => setTimeout(() => focus(false), 180)}
              onChange={(e) => {
                type(e.target.value);
                focus(true);
              }}
            />
            {focused && term && (
              <div className="suggest">
                {unique(items.filter((i) => match(i, term)))
                  .slice(0, 5)
                  .map((i) => (
                    <Link key={i.id} to={"/products/" + i.id}>
                      {i.name} · {i.brand}
                    </Link>
                  ))}
              </div>
            )}
          </form>
          <Link
            aria-label="Account"
            to={
              !user
                ? "/login"
                : customer
                  ? "/account"
                  : "/" + user.role + "/dashboard"
            }
          >
            <UserRound />
          </Link>
          <Link aria-label="Wishlist" to="/account/wishlist">
            <Heart />
            {basket?.saved.length || ""}
          </Link>
          {user && <Inbox authorize={authorize} />}
          {customer && <Link to="/account/orders">Orders</Link>}
          <Link className="basket" to="/cart">
            <ShoppingCart size={20} /> Cart{" "}
            {basket?.lines.reduce((s, l) => s + l.quantity, 0) || ""}
          </Link>
        </header>
        <nav>
          <Link to="/products">All products</Link>
          {categories.map((c) => (
            <Link key={c._id} to={"/products?category=" + c._id}>
              {c.name}
            </Link>
          ))}
          <Link to="/stores">Stores</Link>
        </nav>
        {error && (
          <div className="toast" role="alert">
            {error}
            <button
              onClick={() => {
                fail("");
                reload((n) => n + 1);
              }}
            >
              Refresh
            </button>
          </div>
        )}
        {notice && (
          <div className="toast" role="status">
            {notice}
            <button onClick={() => say("")}>
              <X />
            </button>
          </div>
        )}
        {!data ? (
          <div className="skeleton" role="status">
            Loading local products…
          </div>
        ) : home ? (
          landing()
        ) : cart || saved ? (
          !customer ? (
            <div className="empty">
              <h2>Sign in as a customer</h2>
              {user ? (
                <Link to={"/" + user.role + "/dashboard"}>
                  Return to workspace
                </Link>
              ) : (
                <button className="cta" onClick={signin}>
                  Sign in
                </button>
              )}
            </div>
          ) : (
            basket && cartView(basket)
          )
        ) : detail || comparing ? (
          product ? (
            details(product)
          ) : (
            empty("Product unavailable")
          )
        ) : (
          listing()
        )}
        <footer>
          <Link to="/">LocalKart</Link>
          <Link to="/products">Products</Link>
          <Link to="/stores">Stores</Link>
          <Link to="/register">Join LocalKart</Link>
        </footer>
        <dialog ref={dialog}>
          <div className="between">
            <h2>Shopping location</h2>
            <button aria-label="Close" onClick={() => dialog.current?.close()}>
              <X />
            </button>
          </div>
          <p>
            Distances are straight-line estimates. Your location stays in this
            shopping session.
          </p>
          <button
            className="cta"
            onClick={() =>
              navigator.geolocation
                ? navigator.geolocation.getCurrentPosition(
                    (p) =>
                      choose(
                        [p.coords.longitude, p.coords.latitude],
                        "Current location",
                      ),
                    () =>
                      deny(
                        "Location unavailable. Choose an area or enter coordinates.",
                      ),
                    { timeout: 8000 },
                  )
                : deny("Enter a location manually.")
            }
          >
            <LocateFixed size={17} /> Use my location
          </button>
          {denied && <p>{denied}</p>}
          <input
            aria-label="Address or PIN"
            value={area}
            placeholder="Search store address or PIN code"
            onChange={(e) => areaText(e.target.value)}
          />
          <p>Use a shop as your reference point</p>
          <div className="places">
            {shops
              .filter((s) =>
                s.address.toLowerCase().includes(area.trim().toLowerCase()),
              )
              .map((s) => (
                <button
                  key={s.vendor}
                  onClick={() =>
                    choose(s.location.coordinates, s.address.split(",")[0])
                  }
                >
                  {s.address}
                </button>
              ))}
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const d = new FormData(e.currentTarget);
              choose(
                [Number(d.get("lng")), Number(d.get("lat"))],
                "Manual location",
              );
            }}
          >
            <input
              required
              name="lat"
              type="number"
              step="any"
              min="-90"
              max="90"
              placeholder="Latitude"
            />
            <input
              required
              name="lng"
              type="number"
              step="any"
              min="-180"
              max="180"
              placeholder="Longitude"
            />
            <button>Set</button>
          </form>
          <button onClick={() => choose([], "Set location")}>
            Clear location
          </button>
        </dialog>
      </div>
    </div>
  );
}
