import { MessageCircle } from "lucide-react";
import { recommend } from "./recommend";
import { useWords, Display, Voice, Skeleton } from "./Words";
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
import { Gallery } from "./CustomerTools";
import { image } from "./Editors";
import "./shopping.css";
import { Inbox } from "./Activity";
import { mixListings } from "./mixListings";
const categoryCovers: Record<string, string> = {
  books: "Moon Harbor",
  clothing: "Cotton T-shirt",
  electronics: "Wireless headphones",
  groceries: "Wildflower honey",
  "home & kitchen": "Ceramic mug",
  "personal care": "Citrus hand wash",
  sports: "Basketball",
  stationery: "Colour pencils",
};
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
  productKey: string;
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
  deliveryCost?: number;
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
function readHistory(key: string): string[] {
  try {
    const ids = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(ids)
      ? ids.filter((id) => typeof id === "string").slice(0, 12)
      : [];
  } catch {
    return [];
  }
}
function Picture({ item, index = 0 }: { item: Item; index?: number }) {
  return item.images[index] ? (
    <img
      src={image(item.images[index])}
      alt={[item.brand, item.name].filter(Boolean).join(" ")}
    />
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
  const t = useWords();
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
    [recentVersion, bumpHistory] = useState(0),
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
  const historyKey = "lk-viewed-" + (user?.id || "guest");
  const locationKey = "lk-position-" + (user?.id || "guest");
  const manual = useRef(false);
  useEffect(() => {
    let live = true;
    manual.current = false;
    const saved = sessionStorage.getItem(locationKey);
    if (saved) {
      const [coords, title] = JSON.parse(saved);
      locate(coords);
      label(title);
      return;
    }
    locate("");
    label("Set location");
    if (!navigator.geolocation) return;
    navigator.permissions
      ?.query({ name: "geolocation" })
      .then((p) => {
        if (!live || manual.current || p.state !== "granted") return;
        navigator.geolocation.getCurrentPosition(
          ({ coords }) => {
            if (!live || manual.current) return;
            const position = [coords.longitude, coords.latitude].join(",");
            locate(position);
            label("Current location");
            sessionStorage.setItem(
              locationKey,
              JSON.stringify([position, "Current location"]),
            );
          },
          () => {},
          { timeout: 8000, maximumAge: 60000 },
        );
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [locationKey]);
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
    say("");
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
  useEffect(() => {
    if (!detail || !product) return;
    const ids = readHistory(historyKey).filter(
      (id) => find(id)?.productKey !== product.productKey,
    );
    try {
      localStorage.setItem(
        historyKey,
        JSON.stringify([product.id, ...ids].slice(0, 12)),
      );
    } catch {
      return;
    }
  }, [detail, product, historyKey]);
  const rating = (i: Item) =>
    i.rating ? (
      <span className="stars">
        <Star size={14} fill="currentColor" />
        {i.rating.toFixed(1)} ({i.feedback.length})
      </span>
    ) : (
      <span>{t("Unrated")}</span>
    );
  function change(name: string, value: string) {
    query.delete("page");
    if (value) query.set(name, value);
    else query.delete(name);
    go("/products?" + query);
  }
  function choose(coordinates: number[], title: string) {
    manual.current = true;
    sessionStorage.setItem(
      locationKey,
      JSON.stringify([coordinates.join(","), title]),
    );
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
          i.name + " " + t("added to cart"),
          buy,
        )
      }
    >
      {!i.available
        ? t("Out of stock")
        : pos && !i.deliverable && !i.pickup
          ? t("Outside delivery area")
          : buy
            ? t("Buy now")
            : t("Add to cart")}
    </button>
  );
  function heart(i: Item) {
    const liked = basket?.saved.some(
      (id) => find(id)?.productKey === i.productKey,
    );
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
      t(categories.find((c) => c._id === i.category)?.name || ""),
      t(i.name),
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
  function cheapest(
    all: Item[],
    group: (i: Item) => string = (i) => i.productKey,
  ) {
    const offers = new Map<string, Item>();
    for (const item of all) {
      const key = group(item),
        current = offers.get(key);
      if (
        !current ||
        (item.available > 0 && current.available <= 0) ||
        (item.available > 0 === current.available > 0 &&
          item.price < current.price)
      )
        offers.set(key, item);
    }
    return offers;
  }
  const lowest = cheapest(items);
  const unique = (all: Item[]) => Array.from(cheapest(all).values());
  const peers = (i: Item) =>
    Array.from(
      cheapest(
        items.filter((x) => x.productKey === i.productKey),
        (x) => x.store.vendor,
      ).values(),
    );
  const mixed = (all: Item[]) =>
    mixListings(
      all,
      (i) => i.name,
      (i) => i.brand,
    );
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
                {t(i.name)}
              </Link>
              <span>{i.variant}</span>
              <Price item={i} />
              <div className="vendor">
                {i.store.name} {distance(i.store)}
              </div>
              <div className="fulfill">
                {[
                  i.pickup && t("Pickup"),
                  i.deliverable
                    ? t("Delivery") + " " + money(i.deliveryCost!)
                    : !pos && i.delivery
                      ? t("Set location for delivery")
                      : "",
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </div>
              {add(i)}
              {peers(i).length > 1 && (
                <Link className="compare" to={"/compare?item=" + i.id}>
                  {t("Compare stores")} ({peers(i).length})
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
      <h2>{t(msg)}</h2>
      <Link to="/products">{t("Explore all products")}</Link>
    </div>
  );
  const shown = new Set<string>();
  const section = (title: string, all: Item[], sort = "") => {
    const choices = unique(all).filter((i) => !shown.has(i.productKey));
    const cards = (
      title === "Recommended for you" || title === "Related products"
        ? choices
        : mixed(choices)
    )
      .slice(0, 4)
      .map((i) => lowest.get(i.productKey)!);
    cards.forEach((i) => shown.add(i.productKey));
    return (
      cards.length > 0 && (
        <div className="shelf">
          <div className="between">
            <h2>{t(title)}</h2>
            {title === "Recommended for you" && (
              <small>{t("Based on your views, wishlist and cart")}</small>
            )}
            {sort && (
              <Link to={"/products?sort=" + sort}>
                {t("View all")} <ChevronRight size={16} />
              </Link>
            )}
          </div>
          {grid(cards)}
        </div>
      )
    );
  };
  function landing() {
    const best = unique([...items].sort((a, b) => percent(b) - percent(a)));
    const viewed = unique(
      readHistory(historyKey).flatMap((k) => find(k) || []),
    ).map((i) => lowest.get(i.productKey)!);
    viewed.forEach((i) => shown.add(i.productKey));
    const savedItems = (basket?.saved || []).flatMap((id) => find(id) || []);
    const cartItems = (basket?.lines || []).flatMap((l) => find(l.item) || []);
    const ranked =
      viewed.length || savedItems.length || cartItems.length
        ? recommend(Array.from(lowest.values()), viewed, savedItems, cartItems)
        : [];
    const featured = unique([...items].sort((a, b) => b.rating - a.rating));
    return (
      <>
        <div className="hero">
          <div>
            <strong>
              <MapPin size={15} />
              {t("Your neighbourhood")}
            </strong>
            <h1>
              {t("Local finds.")}
              <br />
              <span>{t("Better prices.")}</span>
            </h1>
            <p>
              {t(
                "Compare prices at local shops and choose pickup or delivery.",
              )}
            </p>
            <Link to="/products">
              {t("Explore products")} <ArrowRight size={19} />
            </Link>
          </div>
          <img src="/market.svg" alt="" />
          <Link className="shopCount" to="/stores">
            <Store size={16} />
            {shops.length} {t("Stores")} <ChevronRight size={16} />
          </Link>
        </div>
        {categories.length > 0 && (
          <div
            className="shelf"
            role="region"
            aria-labelledby="categoryHeading"
          >
            <h2 id="categoryHeading">{t("Shop by category")}</h2>
            <div className="categoryGallery">
              {categories.map((c) => {
                const options = items.filter(
                  (i) => i.category === c._id && i.images[0],
                );
                const cover =
                  options.find(
                    (i) => i.name === categoryCovers[c.name.toLowerCase()],
                  ) ?? options[0];
                return (
                  <Link key={c._id} to={"/products?category=" + c._id}>
                    <span>
                      {cover ? (
                        <img src={image(cover.images[0])} alt="" />
                      ) : (
                        <Package aria-hidden="true" />
                      )}
                    </span>
                    {t(c.name)}
                  </Link>
                );
              })}
            </div>
          </div>
        )}
        {!items.length && empty("No published listings yet")}
        {section("Recommended for you", ranked)}
        {section("Featured products", featured, "rating")}
        {section(
          "Best sellers",
          data?.best.flatMap((k) => find(k) || []) || [],
        )}
        <div className="shelf">
          <div className="between">
            <h2>{t(pos ? "Nearby stores" : "Explore stores")}</h2>
            <Link to="/stores">
              {t("All stores")} <ChevronRight size={16} />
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
        {!!viewed.length && (
          <div className="shelf">
            <div className="between">
              <h2>{t("Recently viewed")}</h2>
              <button
                onClick={() => {
                  localStorage.removeItem(historyKey);
                  bumpHistory(recentVersion + 1);
                }}
              >
                {t("Clear history")}
              </button>
            </div>
            {grid(viewed)}
          </div>
        )}
        {section(
          "Special offers",
          best.filter((i) => percent(i) > 0),
          "deal",
        )}

        {section(
          "Trending in local carts",
          items
            .filter((i) => data?.trending.includes(i.id))
            .sort(
              (a, b) =>
                data!.trending.indexOf(a.id) - data!.trending.indexOf(b.id),
            ),
        )}
        {section("New arrivals", items, "new")}
      </>
    );
  }
  function listing() {
    const cat =
      param("category") ||
      (path.startsWith("/categories/") ? path.split("/")[2] : "") ||
      "";
    if (cat && !categories.some((category) => category._id === cat))
      return (
        <section className="empty">
          <h1>Category not found</h1>
          <Link to="/products">Back to all products</Link>
        </section>
      );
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
    const sorted = unique(items.filter(criteria)).sort((a, b) =>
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
    const filtered = sort ? sorted : mixed(sorted);
    const pageSize = cat ? Math.max(1, filtered.length) : 12;
    const pages = Math.ceil(filtered.length / pageSize),
      page = Math.min(pages, Math.max(1, parseInt(param("page")) || 1)) || 1;
    const select = (
      name: string,
      title: string,
      options: string[][],
      disabled = false,
    ) => (
      <label>
        {t(title)}
        <select
          value={name === "category" ? cat : param(name)}
          onChange={(e) => change(name, e.target.value)}
          disabled={disabled}
        >
          <option value="">{t("All")}</option>
          {options.map(([k, v]) => (
            <option key={k} value={k}>
              {name === "category" ? t(v) : v}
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
              ? t("Results for") + " “" + param("q") + "”"
              : shops.find((s) => s.vendor === vendor)?.name ||
                t(categories.find((c) => c._id === cat)?.name || "") ||
                t("All products")}{" "}
            <span>({filtered.length})</span>
          </h2>
          <div className="tools">
            <select
              aria-label="Sort products"
              value={sort}
              onChange={(e) => change("sort", e.target.value)}
            >
              <option value="">{t("Mixed products")}</option>
              <option value="new">{t("Newest")}</option>
              <option value="low">{t("Price ↑")}</option>
              <option value="high">{t("Price ↓")}</option>
              <option value="popular">{t("Most reviewed")}</option>
              <option value="rating">{t("Top rated")}</option>
              <option value="deal">{t("Biggest discount")}</option>
              <option disabled={!pos} value="distance">
                {t("Nearest")}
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
              <b>{t("Filters")}</b>
              <Link to="/products">{t("Clear")}</Link>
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
                {t("Set location to filter distance")}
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
                {t(["In stock", "Store pickup", "Delivers here"][n])}
              </label>
            ))}
          </div>
          <div>
            {filtered.length
              ? grid(
                  filtered.slice((page - 1) * pageSize, page * pageSize),
                  list,
                )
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
            {i.images.length ? (
              <Gallery
                key={i.id}
                photos={i.images}
                title={[i.brand, i.name].filter(Boolean).join(" ")}
              />
            ) : (
              <div className="pic">
                <Picture item={i} />
              </div>
            )}
            <div>
              <Link to={"/products?category=" + i.category}>
                {t(categories.find((c) => c._id === i.category)?.name || "")}
              </Link>
              <h1>{t(i.name)}</h1>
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
                {i.available} {t("available")} {i.pickup && " · " + t("Pickup")}
              </b>
              <p>
                {i.delivery
                  ? pos
                    ? i.deliverable
                      ? t("Estimated delivery") + " · " + money(i.deliveryCost!)
                      : t("Outside delivery area")
                    : t("Delivery within") + " " + i.store.radius + " km"
                  : t("Pickup only")}
              </p>
              <div className="tools">
                {add(i)}
                {add(i, true)}
                {heart(i)}
              </div>
              {customer && (
                <Link
                  className="chatStore"
                  to={"/messages?with=" + i.store.vendor}
                >
                  <MessageCircle size={18} />
                  {t("Chat with store")}
                </Link>
              )}
            </div>
          </div>
        )}
        <div className="between">
          <h2>
            {t("Compare prices")} · {i.brand} {t(i.name)} {i.variant}
          </h2>
          <div className="tools">
            <select
              aria-label="Compare by"
              value={compareSort}
              onChange={(e) => orderBy(e.target.value)}
            >
              <option value="price">{t("Lowest price")}</option>
              <option value="distance" disabled={!pos}>
                {t("Nearest")}
              </option>
              <option value="rating">{t("Top rated")}</option>
              <option value="stock">{t("Available stock")}</option>
            </select>
          </div>
        </div>
        {comparisons.map((x) => (
          <div className="line" key={x.id}>
            <Link to={"/products/" + x.id}>{x.store.name}</Link>
            <span>
              {distance(x.store)} {x.pickup && " · " + t("Pickup")}{" "}
              {x.deliverable && " · " + t("Delivery")}
            </span>
            {rating(x)}
            <b>{money(x.price)}</b>
            {x.id === lowest.get(i.productKey)?.id && x.available > 0 && (
              <span className="bestOffer">{t("Lowest price")}</span>
            )}
            {add(x)}
          </div>
        ))}
        {!comparing && (
          <>
            <h2>{t("Customer reviews")}</h2>
            {!i.feedback.length && <p>{t("No reviews yet.")}</p>}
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
                    {t("Report review")}
                  </button>
                )}
              </div>
            ))}
            {section(
              "Related products",
              recommend(Array.from(lowest.values()), [i], [], []),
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
          <h2>{t("My wishlist")}</h2>
          {user?.priceAlerts !== false && (
            <p>
              {t("Price alerts for saved listings")} ·{" "}
              <Link to="/account?tab=preferences">{t("Preferences")}</Link>
            </p>
          )}
          {grid(
            mixed(
              unique(b.saved.flatMap((k) => find(k) || [])).map((i) =>
                lowest.get(i.productKey)!,
              ),
            ),
          )}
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
        <h2>{t("Your cart")}</h2>
        <div className="cartbody">
          <div>
            {groups.map((v) => {
              const lines = b.lines.filter(
                (l) => find(l.item)?.store.vendor === v,
              );
              const s = shops.find((s) => s.vendor === v);
              const deliveryItem = lines
                .filter((l) => !l.pickup)
                .map((l) => find(l.item))
                .find((i) => i?.deliverable);
              return (
                <div className="box" key={v || "missing"}>
                  <h3>{s?.name || "No longer available"}</h3>
                  {deliveryItem && (
                    <p>
                      {distance(deliveryItem.store)} · Estimated delivery{" "}
                      {money(deliveryItem.deliveryCost!)}
                    </p>
                  )}
                  {lines.map((l) => {
                    const i = find(l.item);
                    return (
                      <div key={l.item} className="line">
                        {i && (
                          <>
                            <Picture item={i} />
                            <div>
                              <Link to={"/products/" + i.id}>
                                {i.brand} {t(i.name)}
                              </Link>
                              <span>
                                {i.variant} · {money(i.price)}
                              </span>
                              <span>
                                {l.pickup
                                  ? t("Pickup")
                                  : i.deliverable
                                    ? t("Delivery")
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
              {t("Clear cart")}
            </button>
          </div>
          <div className="box">
            <h3>{t("Estimated total")}</h3>
            <form
              key={b.coupon}
              onSubmit={(e) => {
                e.preventDefault();
                quote(String(new FormData(e.currentTarget).get("coupon")));
              }}
            >
              <input
                aria-label={t("Coupon code")}
                placeholder={t("Coupon code")}
                name="coupon"
                defaultValue={b.coupon}
              />
              <button disabled={busy}>{t("Apply")}</button>
            </form>
            <details>
              <summary>{t("Browse coupons")}</summary>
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
              {t("Items before discounts")}{" "}
              <b>{money(b.subtotal + b.savings)}</b>
            </p>
            <p>
              {t("Product savings")} <b>−{money(b.savings)}</b>
            </p>
            <p>
              {t("Coupon")} {b.coupon}
              <b>−{money(b.discount)}</b>
            </p>
            <p>
              {t("Delivery")} <b>{money(b.delivery)}</b>
            </p>
            <hr />
            <p>
              {t("Total")} <b>{money(b.total)}</b>
            </p>
            {!b.valid && (
              <strong>Check stock and delivery before continuing.</strong>
            )}
            <button
              className="cta"
              disabled={busy}
              onClick={() => quote(b.coupon)}
            >
              {t("Recheck prices & stock")}
            </button>
            <Link className="cta" to="/checkout">
              {t("Continue to checkout")}
            </Link>
            <p>{t("Choose delivery or pickup at checkout.")}</p>
          </div>
        </div>
      </>
    );
  }
  return (
    <div className="shop">
      <div className="shell">
        <div className="quickBar">
          <Link to="/stores">
            <Store size={15} /> {t("Nearby stores")}
          </Link>
          {customer && (
            <Link to="/messages">
              <MessageCircle size={15} />
              {t("Messages")}
            </Link>
          )}
          <Display />
        </div>
        <header>
          <Link className="brand" to="/">
            <ShoppingBag />
            Local<span>Kart</span>
          </Link>
          <button className="where" onClick={() => dialog.current?.showModal()}>
            <MapPin size={19} />
            {t(place)}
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
              aria-label={t("Search products")}
              placeholder={t("Search products, brands and stores")}
              value={term}
              onFocus={() => focus(true)}
              onBlur={() => setTimeout(() => focus(false), 180)}
              onChange={(e) => {
                type(e.target.value);
                focus(true);
              }}
            />
            <Voice
              note={say}
              onText={(q) => {
                type(q);
                focus(false);
                go("/products?q=" + encodeURIComponent(q));
              }}
            />
            {focused && term && (
              <div className="suggest">
                {mixed(unique(items.filter((i) => match(i, term))))
                  .slice(0, 5)
                  .map((i) => (
                    <Link key={i.id} to={"/products/" + i.id}>
                      {t(i.name)} · {i.brand}
                    </Link>
                  ))}
              </div>
            )}
          </form>
          <Link
            aria-label={t("Account")}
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
          <Link aria-label={t("Wishlist")} to="/account/wishlist">
            <Heart />
            {basket?.saved.length || ""}
          </Link>
          {user && <Inbox authorize={authorize} />}
          {customer && <Link to="/account/orders">{t("Orders")}</Link>}
          <Link className="basket" to="/cart">
            <ShoppingCart size={20} /> {t("Cart")}{" "}
            {basket?.lines.reduce((s, l) => s + l.quantity, 0) || ""}
          </Link>
        </header>
        <nav>
          <Link to="/" aria-current={home ? "page" : undefined}>
            {t("Home")}
          </Link>
          <Link
            to="/products"
            aria-current={
              path === "/products" && !param("category") ? "page" : undefined
            }
          >
            {t("All products")}
          </Link>
          {categories.map((c) => (
            <Link
              aria-current={param("category") === c._id ? "page" : undefined}
              key={c._id}
              to={"/products?category=" + c._id}
            >
              {t(c.name)}
            </Link>
          ))}
          <Link to="/stores">{t("Stores")}</Link>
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
            {t(notice)}
            <button onClick={() => say("")}>
              <X />
            </button>
          </div>
        )}
        {!data ? (
          <Skeleton />
        ) : home ? (
          landing()
        ) : cart || saved ? (
          !customer ? (
            <div className="empty">
              <h2>{t("Sign in as a customer")}</h2>
              {user ? (
                <Link to={"/" + user.role + "/dashboard"}>
                  Return to workspace
                </Link>
              ) : (
                <button className="cta" onClick={signin}>
                  {t("Sign in")}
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
        <dialog ref={dialog}>
          <div className="between">
            <h2>{t("Shopping location")}</h2>
            <button
              aria-label={t("Close")}
              onClick={() => dialog.current?.close()}
            >
              <X />
            </button>
          </div>
          <p>
            {t(
              "Distances are straight-line estimates. With permission, we detect your position for this session. Your delivery address sets the final charge.",
            )}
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
            <LocateFixed size={17} /> {t("Use my location")}
          </button>
          {denied && <p>{denied}</p>}
          <input
            aria-label="Address or PIN"
            value={area}
            placeholder={t("Search store address or PIN code")}
            onChange={(e) => areaText(e.target.value)}
          />
          <p>{t("Use a shop as your reference point")}</p>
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
              placeholder={t("Latitude")}
            />
            <input
              required
              name="lng"
              type="number"
              step="any"
              min="-180"
              max="180"
              placeholder={t("Longitude")}
            />
            <button>{t("Set")}</button>
          </form>
          <button onClick={() => choose([], "Set location")}>
            {t("Clear location")}
          </button>
        </dialog>
      </div>
    </div>
  );
}
