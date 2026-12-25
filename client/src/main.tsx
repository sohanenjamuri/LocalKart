import { createRoot } from "react-dom/client";
import { lazy, Suspense, useEffect, useState, useRef } from "react";
const Settings = lazy(() => import("./Settings"));
const Shopping = lazy(() => import("./Shopping"));
const Operations = lazy(() => import("./Operations"));
const Checkout = lazy(() => import("./Checkout"));
import { Provider } from "react-redux";
import {
  BrowserRouter,
  Link,
  Navigate,
  useLocation,
  useNavigate,
} from "react-router-dom";
import {
  ArrowRight,
  ShoppingBag,
  Store,
  Eye,
  EyeOff,
  Mail,
  LockKeyhole,
  UserRound,
  MapPin,
} from "lucide-react";
import { useForm } from "react-hook-form";
import { marketRequest, store, api, setToken, type User } from "./store";
import "@fontsource-variable/inter";
import "./style.css";
import "./experience.css";
import {
  Appearance,
  Language,
  Display,
  Toasts,
  translate,
  toast,
  Skeleton,
} from "./Words";
const Chat = lazy(() => import("./Chat"));
import { Market } from "./Market";
import { AccountFooter } from "./AccountFooter";
const homes = {
  customer: "/account",
  vendor: "/vendor/dashboard",
  admin: "/admin/dashboard",
};
const vendorPages =
  /^(dashboard|account|apply|application-status|products(\/add|\/edit\/[a-f0-9]{24})?|inventory|orders|analytics|reviews|settlements|store-settings|support|returns|refunds)$/;
const adminPages =
  /^(dashboard|account|categories|products|vendors|orders|commissions|payments|audit-logs|support|returns|refunds|settlements)$/;
function requiredRole(page: string): User["role"] | "signed-in" | undefined {
  if (
    /^account(\/(summary|orders(\/[a-f0-9]{24})?|returns|refunds|support|settlements))?$/.test(
      page,
    ) ||
    page === "checkout"
  )
    return "customer";
  if (page.startsWith("vendor/") && vendorPages.test(page.slice(7)))
    return "vendor";
  if (page.startsWith("admin/") && adminPages.test(page.slice(6)))
    return "admin";
  if (page === "messages") return "signed-in";
}
const pages = {
  login: ["Welcome back", "Sign in to your LocalKart account.", "Sign in"],
  register: [
    "Create your account",
    "Choose how you’ll use LocalKart.",
    "Create account",
  ],
  "forgot-password": [
    "Forgot your password?",
    "Enter your email to get a password reset link.",
    "Send reset link",
  ],
  "reset-password": [
    "Set a new password",
    "Choose a password with at least 10 characters.",
    "Reset password",
  ],
  "verify-email": [
    "Verify your email",
    "Confirm your email address to finish verification.",
    "Verify email",
  ],
};
function message(e: unknown) {
  return (
    (e as { data?: { message?: string } })?.data?.message ||
    "Connection failed. Please try again."
  );
}
type Fields = {
  email: string;
  password: string;
  name: string;
  role: "vendor" | "customer";
};
function App() {
  const location = useLocation(),
    navigate = useNavigate();
  const [user, setUser] = useState<User | null>(null),
    [ready, setReady] = useState(false);
  const [action, { isLoading }] = api.useActionMutation();
  const [profile, { isLoading: saving }] = api.useProfileMutation();
  const [error, fail] = useState(""),
    [notice, notify] = useState(""),
    [visible, show] = useState(false);
  const { register, handleSubmit, reset } = useForm<Fields>();
  const page = location.pathname.slice(1) as keyof typeof pages;
  const vendorEntry =
    ["login", "register", "forgot-password"].includes(page) &&
    new URLSearchParams(location.search).get("role") === "vendor";
  const entrySuffix = vendorEntry ? "?role=vendor" : "";
  const home = user && homes[user.role];
  function destination(role: User["role"]) {
    if (role !== "customer") return homes[role];
    if (page === "login") return "/";
    return page === "register" && location.state?.shopping
      ? location.state.shopping
      : homes.customer;
  }
  const dashboard =
    user?.role === "customer"
      ? home === location.pathname
      : !!user && page === user.role + "/account";
  function session(u: User | null, token = "") {
    setUser(u);
    setToken(token);
  }
  const refreshing = useRef<Promise<void> | null>(null);
  function refresh() {
    if (!refreshing.current)
      refreshing.current = renew().finally(() => {
        refreshing.current = null;
      });
    return refreshing.current;
  }
  async function renew() {
    try {
      const s = await action({ path: "refresh" }).unwrap();
      session(s.user, s.accessToken);
    } catch {
      session(null);
    } finally {
      setReady(true);
    }
  }
  useEffect(() => {
    void refresh();
  }, []);
  useEffect(() => {
    reset({
      role: vendorEntry ? "vendor" : "customer",
      name: user?.name || "",
    });
    fail("");
    notify(location.state?.notice || "");
    show(false);
  }, [location, reset, user?.id]);
  async function authorized<T>(request: () => Promise<T>) {
    try {
      return await request();
    } catch (e) {
      if ((e as { status: number }).status !== 401) throw e;
      await refresh();
      return request();
    }
  }
  useEffect(() => {
    if (user && dashboard)
      void authorized(() => profile({ role: user.role }).unwrap())
        .then(setUser)
        .catch((e) => fail(message(e)));
  }, [dashboard, user?.id]);
  async function submit(data: Fields) {
    fail("");
    notify("");
    try {
      const token = location.hash.slice(1);
      const payload = {
        login: { email: data.email, password: data.password },
        register: data,
        "forgot-password": { email: data.email },
        "reset-password": { token, password: data.password },
        "verify-email": { token },
      }[page];
      const result = await action({ path: page, data: payload }).unwrap();
      if (result.user) {
        session(result.user, result.accessToken);
        navigate(destination(result.user.role), { replace: true });
      } else if (page === "forgot-password")
        notify("If the email is registered, a reset link is on its way.");
      else {
        if (page === "reset-password") session(null);
        navigate(page === "verify-email" && home ? home : "/login", {
          replace: true,
          state: {
            notice:
              page === "verify-email"
                ? "Email verified."
                : "Password updated. Sign in again.",
          },
        });
      }
    } catch (e) {
      fail(message(e));
    }
  }
  const [guest, setGuest] = useState(() => ({
    dark: localStorage.getItem("lk-dark") === "true",
    language: localStorage.getItem("lk-lang") || "en",
  }));
  const dark = user ? !!user.dark : guest.dark,
    language = user?.language || guest.language;
  const t = (key: string) => translate(language, key);
  async function change(patch: { dark?: boolean; language?: string }) {
    if (!user) {
      if (patch.language) localStorage.setItem("lk-lang", patch.language);
      if (patch.dark !== undefined)
        localStorage.setItem("lk-dark", String(patch.dark));
      setGuest((g) => ({ ...g, ...patch }));
      return;
    }
    try {
      await authorized(() =>
        marketRequest("/users/appearance", "PATCH", patch),
      );
      setUser((prev) => (prev?.id === user.id ? { ...prev, ...patch } : prev));
    } catch (e) {
      toast((e as Error).message);
    }
  }
  useEffect(() => {
    document.documentElement.classList.toggle("lkDark", dark);
    document.documentElement.lang = language;
  }, [dark, language]);
  return (
    <Language.Provider value={language}>
      <Appearance.Provider value={{ dark, change }}>
        <Toasts />
        {renderPage()}
        {ready && user?.role !== "admin" && (
          <AccountFooter role={user?.role} vendorEntry={vendorEntry} />
        )}
      </Appearance.Provider>
    </Language.Provider>
  );
  function renderPage() {
    if (
      ready &&
      location.pathname === "/messages" &&
      user &&
      user.role !== "admin"
    )
      return (
        <Suspense fallback={<Skeleton />}>
          <Chat
            key={user.id + location.search}
            user={user}
            authorize={authorized}
          />
        </Suspense>
      );
    if (ready && user && dashboard)
      return (
        <Suspense fallback={<p>Opening settings…</p>}>
          <Settings
            key={user.id}
            user={user}
            authorize={authorized}
            update={setUser}
            session={session}
            logout={async () => {
              await action({ path: "logout" }).unwrap();
              session(null);
              navigate("/login");
            }}
          />
        </Suspense>
      );
    if (!ready)
      return (
        <div role="status" className="p-10">
          Opening LocalKart…
        </div>
      );
    const role = requiredRole(page);
    if (
      role &&
      (!user ||
        (role !== "signed-in" && user.role !== role) ||
        (role === "signed-in" && user.role === "admin"))
    )
      return <Navigate replace to={user ? destination(user.role) : "/login"} />;
    if (
      user &&
      page.split("/")[0] ===
        (user.role === "customer" ? "account" : user.role) &&
      /^[a-z]+\/(returns|refunds|support|settlements|audit-logs)$/.test(page)
    )
      return (
        <Suspense fallback={<p>Opening workspace…</p>}>
          <Operations key={page} user={user} authorize={authorized} />
        </Suspense>
      );
    if (
      user &&
      ((user.role === "customer" &&
        /^(checkout|account\/orders(\/[a-f0-9]{24})?)$/.test(page)) ||
        (user.role === "vendor" && location.pathname === "/vendor/orders") ||
        (user.role === "admin" &&
          ["admin/orders", "admin/commissions", "admin/payments"].includes(
            page,
          )))
    )
      return (
        <Suspense fallback={<Skeleton />}>
          <Checkout key={page} user={user} authorize={authorized} />
        </Suspense>
      );
    if (
      /^\/(products(\/[^/]+)?|cart|account\/wishlist|compare|search|categories(\/[^/]+)?)?$/.test(
        location.pathname,
      )
    )
      return (
        <Suspense fallback={<Skeleton />}>
          <Shopping user={user} authorize={authorized} />
        </Suspense>
      );
    if (
      location.pathname === "/stores" ||
      /^store\/[^/]+$/.test(page) ||
      (user &&
        ["admin", "vendor"].includes(user.role) &&
        role === user.role &&
        page !== user.role + "/account")
    ) {
      return (
        <Market
          key={page}
          user={user}
          authorize={authorized}
          logout={async () => {
            await action({ path: "logout" }).unwrap();
            session(null);
            navigate("/login");
          }}
        />
      );
    }
    if (home && ["register", "login"].includes(page))
      return <Navigate replace to={user ? destination(user.role) : "/login"} />;
    if (!Object.hasOwn(pages, page))
      return (
        <section
          className="mx-auto max-w-xl px-6 py-20 text-center"
          aria-labelledby="not-found-title"
        >
          <h1 id="not-found-title" className="text-3xl font-bold">
            Page not found
          </h1>
          <p className="mt-3">This address doesn’t match a LocalKart page.</p>
          <Link className="solid mt-6 inline-block" to="/">
            Back to homepage
          </Link>
        </section>
      );
    const [title, subtitle, button] = pages[page];
    const signup = page === "register",
      login = page === "login",
      busy = isLoading || saving;
    return (
      <main>
        <aside>
          <div className="brand">
            <ShoppingBag />
            Local<span>Kart</span>
          </div>
          <section>
            <div className="tag">
              <MapPin size={16} /> YOUR LOCAL MARKETPLACE
            </div>
            <h1>
              Shop local.
              <br />
              Stay <em>connected.</em>
            </h1>
            <p>Discover nearby shops and support the people behind them.</p>
          </section>
          <img src="/market.svg" alt="" />
        </aside>
        <article>
          <form key={page} onSubmit={handleSubmit(submit)}>
            <Display />
            <h2>{t(login && vendorEntry ? "Vendor sign in" : title)}</h2>
            {(login || signup) && <Link to="/">{t("Shop LocalKart")}</Link>}
            <p>
              {login && vendorEntry
                ? t("Manage your store, orders and earnings.")
                : t(subtitle)}
            </p>
            {signup && (
              <fieldset className="grid grid-cols-2 gap-3">
                <legend className="sr-only">Account type</legend>
                {(["customer", "vendor"] as const).map((r) => (
                  <label className="option" key={r}>
                    <input
                      type="radio"
                      {...register("role")}
                      value={r}
                      defaultChecked={
                        r === (vendorEntry ? "vendor" : "customer")
                      }
                    />
                    {r === "customer" ? <ShoppingBag /> : <Store />}
                    {t(r)}
                  </label>
                ))}
              </fieldset>
            )}
            {signup && (
              <label>
                {t("Full name")}
                <div className="field">
                  <UserRound />
                  <input
                    {...register("name")}
                    required
                    minLength={2}
                    maxLength={60}
                    autoComplete="name"
                    placeholder="Your full name"
                  />
                </div>
              </label>
            )}
            {(login || signup || page === "forgot-password") && (
              <label>
                {t("Email address")}
                <div className="field">
                  <Mail />
                  <input
                    {...register("email")}
                    autoComplete="email"
                    required
                    type="email"
                    placeholder="you@example.com"
                  />
                </div>
              </label>
            )}
            {(login || signup || page === "reset-password") && (
              <>
                <label htmlFor="password">{t("Password")}</label>
                <div className="field">
                  <LockKeyhole />
                  <input
                    id="password"
                    {...register("password")}
                    required
                    type={visible ? "text" : "password"}
                    minLength={10}
                    autoComplete={login ? "current-password" : "new-password"}
                    placeholder={
                      login ? "Enter your password" : "At least 10 characters"
                    }
                  />
                  <button
                    type="button"
                    aria-label={visible ? "Hide password" : "Show password"}
                    onClick={() => show(!visible)}
                  >
                    {visible ? <EyeOff /> : <Eye />}
                  </button>
                </div>
              </>
            )}
            {login && (
              <Link className="self-end" to={"/forgot-password" + entrySuffix}>
                {t("Forgot password?")}
              </Link>
            )}
            {error && <div role="alert">{error}</div>}
            {notice && <div role="status">{notice}</div>}
            <button className="primary" disabled={busy}>
              {busy ? "Please wait…" : t(button)}
              <ArrowRight size={19} />
            </button>
            <div className="authLinks">
              {login
                ? "New to LocalKart? "
                : signup
                  ? "Already have an account? "
                  : ""}
              <Link
                to={(login ? "/register" : "/login") + entrySuffix}
                state={
                  location.state?.shopping
                    ? { shopping: location.state.shopping }
                    : undefined
                }
              >
                {login
                  ? t("Create an account")
                  : signup
                    ? t("Sign in")
                    : "Back to sign in"}
              </Link>
            </div>
          </form>
        </article>
      </main>
    );
  }
}
createRoot(document.getElementById("root")!).render(
  <Provider store={store}>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </Provider>,
);
