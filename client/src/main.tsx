import { createRoot } from "react-dom/client";
import { lazy, Suspense, useEffect, useState, useRef } from "react";
import { Inbox, CustomerSummary } from "./Activity";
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
  LogOut,
  MapPin,
} from "lucide-react";
import { useForm } from "react-hook-form";
import { store, api, setToken, type User } from "./store";
import "@fontsource-variable/inter";
import "./style.css";
import { Market } from "./Market";
const homes = {
  customer: "/account",
  vendor: "/vendor/dashboard",
  admin: "/admin/dashboard",
};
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
  const home = user && homes[user.role];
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
    reset({ role: "customer", name: user?.name || "" });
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
      if (dashboard && user) {
        setUser(
          await authorized(() =>
            profile({ role: user.role, name: data.name }).unwrap(),
          ),
        );
        notify("Profile saved.");
        return;
      }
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
        navigate(
          result.user.role === "customer" && location.state?.shopping
            ? location.state.shopping
            : homes[result.user.role],
          { replace: true },
        );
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
  if (!ready)
    return (
      <div role="status" className="p-10">
        Opening LocalKart…
      </div>
    );
  if (
    user &&
    page.split("/")[0] === (user.role === "customer" ? "account" : user.role) &&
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
        ["admin/orders", "admin/commissions", "admin/payments"].includes(page)))
  )
    return (
      <Suspense fallback={<p role="status">Opening orders…</p>}>
        <Checkout key={page} user={user} authorize={authorized} />
      </Suspense>
    );
  if (
    /^\/(products(\/[^/]+)?|cart|account\/wishlist|compare|search|categories(\/[^/]+)?)?$/.test(
      location.pathname,
    )
  )
    return (
      <Suspense fallback={<p role="status">Loading shop…</p>}>
        <Shopping user={user} authorize={authorized} />
      </Suspense>
    );
  if (
    location.pathname === "/stores" ||
    page.startsWith("store/") ||
    (user &&
      ["admin", "vendor"].includes(user.role) &&
      page.startsWith(user.role + "/") &&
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
  if (
    !(Object.hasOwn(pages, page) || dashboard) ||
    (home && ["register", "login"].includes(page))
  )
    return <Navigate replace to={home || "/login"} />;
  const [title, subtitle, button] = dashboard
    ? ["Your account", user!.email, "Save changes"]
    : pages[page];
  const signup = page === "register",
    login = page === "login",
    busy = isLoading || saving;
  return (
    <main
      className={dashboard && user?.role === "customer" ? "customerHome" : ""}
    >
      {dashboard && user?.role === "customer" ? (
        <CustomerSummary authorize={authorized} user={user} />
      ) : (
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
      )}
      <article>
        <form key={page} onSubmit={handleSubmit(submit)}>
          {dashboard && <div className="tag">{user!.role} workspace</div>}
          <h2>{title}</h2>
          {dashboard && <Inbox authorize={authorized} />}
          {dashboard && home && user?.role !== "customer" && (
            <Link to={home}>Back to workspace</Link>
          )}
          {(dashboard || login || signup) && <Link to="/">Shop LocalKart</Link>}
          {dashboard && user?.role === "customer" && (
            <Link to="/account/orders">My orders</Link>
          )}
          <p>{subtitle}</p>
          {signup && (
            <fieldset className="grid grid-cols-2 gap-3">
              <legend className="sr-only">Account type</legend>
              {(["customer", "vendor"] as const).map((r) => (
                <label className="option" key={r}>
                  <input
                    type="radio"
                    {...register("role")}
                    value={r}
                    defaultChecked={r === "customer"}
                  />
                  {r === "customer" ? <ShoppingBag /> : <Store />}
                  {r}
                </label>
              ))}
            </fieldset>
          )}
          {(signup || dashboard) && (
            <label>
              Full name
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
              Email address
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
              <label htmlFor="password">Password</label>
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
            <Link className="self-end" to="/forgot-password">
              Forgot password?
            </Link>
          )}
          {error && <div role="alert">{error}</div>}
          {notice && <div role="status">{notice}</div>}
          <button className="primary" disabled={busy}>
            {busy ? "Please wait…" : button}
            <ArrowRight size={19} />
          </button>
          {dashboard ? (
            <>
              {!user!.verified && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    authorized(() => action({ path: "resend" }).unwrap())
                      .then(() => notify("Verification link sent."))
                      .catch((e) => fail(message(e)))
                  }
                >
                  Resend verification email
                </button>
              )}
              <button
                type="button"
                onClick={async () => {
                  try {
                    await action({ path: "logout" }).unwrap();
                    session(null);
                    navigate("/login");
                  } catch (e) {
                    fail(message(e));
                  }
                }}
              >
                <LogOut size={17} /> Sign out
              </button>
            </>
          ) : (
            <footer>
              {login
                ? "New to LocalKart? "
                : signup
                  ? "Already have an account? "
                  : ""}
              <Link
                to={login ? "/register" : "/login"}
                state={
                  location.state?.shopping
                    ? { shopping: location.state.shopping }
                    : undefined
                }
              >
                {login
                  ? "Create an account"
                  : signup
                    ? "Sign in"
                    : "Back to sign in"}
              </Link>
            </footer>
          )}
        </form>
      </article>
    </main>
  );
}
createRoot(document.getElementById("root")!).render(
  <Provider store={store}>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </Provider>,
);
