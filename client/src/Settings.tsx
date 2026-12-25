import { translate } from "./Words";
import { Coordinates } from "./CustomerTools";
import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import {
  UserRound,
  MapPin,
  ShieldCheck,
  SlidersHorizontal,
  ShoppingBag,
  LogOut,
  Camera,
} from "lucide-react";
import { Inbox, CustomerSummary, type Authorize } from "./Activity";
import { marketRequest, type User, type Session } from "./store";
import "./settings.css";
type Address = { _id: string; details: Record<string, string | number> };
type Device = {
  _id: string;
  current: boolean;
  device: string;
  expires: string;
};
export default function Settings({
  user: u,
  authorize,
  update,
  session,
  logout,
}: {
  user: User;
  authorize: Authorize;
  update: (u: User) => void;
  session: (u: User, t: string) => void;
  logout: () => Promise<void>;
}) {
  const customer = u.role === "customer";
  const [tab, open] = useState(
    new URLSearchParams(location.search).get("tab") === "security"
      ? 2
      : location.search.includes("tab=preferences")
        ? 3
        : customer && location.search.includes("tab=Reviews")
          ? 4
          : 0,
  );
  const [avatar, photo] = useState(""),
    [devices, list] = useState<Device[]>([]),
    [addresses, save] = useState<Address[]>([]),
    [edit, choose] = useState<Address>();
  const [notice, say] = useState(""),
    [error, fail] = useState(""),
    [busy, lock] = useState(false);
  const t = (en: string, hi: string) =>
    u.language === "hi" ? hi : translate(u.language || "en", en);
  const tabs = [
    t("My profile", "मेरी प्रोफ़ाइल"),
    t("Addresses", "पते"),
    t("Security", "सुरक्षा"),
    t("Preferences", "पसंद"),
    t("Shopping activity", "खरीदारी"),
  ];
  const icons = [
    UserRound,
    MapPin,
    ShieldCheck,
    SlidersHorizontal,
    ShoppingBag,
  ];
  const call = <T,>(path: string, method = "GET", body?: object) =>
    authorize(() => marketRequest<T>(path, method, body));
  async function run(fn: () => Promise<void>) {
    lock(true);
    fail("");
    say("");
    try {
      await fn();
    } catch (e) {
      fail((e as Error).message || "Please try again.");
    } finally {
      lock(false);
    }
  }
  const loadDevices = async () => list(await call<Device[]>("/users/sessions"));
  const loadAddresses = async () => save(await call<Address[]>("/addresses"));
  useEffect(() => {
    void run(async () =>
      photo((await call<{ avatar: string }>("/users/avatar")).avatar),
    );
  }, []);
  useEffect(() => {
    if (tab === 1) void run(loadAddresses);
    if (tab === 2) void run(loadDevices);
  }, [tab]);
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget,
      d = Object.fromEntries(new FormData(form));
    void run(async () => {
      if (form.id === "address") {
        await call(
          "/addresses" + (edit ? "/" + edit._id : ""),
          edit ? "PATCH" : "POST",
          {
            ...d,
            latitude: Number(d.latitude),
            longitude: Number(d.longitude),
          },
        );
        choose(undefined);
        form.reset();
        await loadAddresses();
        say(t("Address saved.", "पता सहेजा गया।"));
      } else if (form.id === "password") {
        if (d.password !== d.confirm)
          throw Error(t("Passwords do not match.", "पासवर्ड मेल नहीं खाते।"));
        const next = await call<Session>("/users/password", "POST", {
          current: d.current,
          password: d.password,
        });
        session(next.user, next.accessToken);
        form.reset();
        await loadDevices();
        say(
          t(
            "Password changed. Other sessions ended.",
            "पासवर्ड बदल गया। अन्य सत्र बंद हुए।",
          ),
        );
      } else if (form.id === "email") {
        await call("/users/email", "POST", d);
        form.reset();
        update({ ...u, pendingEmail: String(d.email) });
        say(
          t(
            "Check your new inbox to confirm the change.",
            "नए ईमेल पर पुष्टि करें।",
          ),
        );
      } else {
        const prefs = form.id === "preferences";
        const next = await call<User>(
          "/users/profile",
          "PATCH",
          prefs
            ? {
                name: u.name,
                dark: !!d.dark,
                emailUpdates: !!d.emailUpdates,
                language: d.language,
                ...(customer ? { priceAlerts: !!d.priceAlerts } : {}),
              }
            : d,
        );
        update(next);
        say(
          prefs
            ? next.language === "hi"
              ? "पसंद सहेजी गई।"
              : next.language === "te"
                ? "ప్రాధాన్యతలు సేవ్ అయ్యాయి."
                : "Preferences saved."
            : t("Profile saved.", "प्रोफ़ाइल सहेजी गई।"),
        );
      }
    });
  }
  function upload(file?: File) {
    if (file && file.size > 3145728) return fail("Choose a photo up to 3 MB.");
    void run(async () =>
      photo(
        (
          await call<{ avatar: string }>(
            "/users/avatar",
            file ? "PUT" : "DELETE",
            file,
          )
        ).avatar,
      ),
    );
  }
  const current = (
    <label>
      {t("Current password", "वर्तमान पासवर्ड")}
      <input
        type="password"
        name="current"
        autoComplete="current-password"
        required
        minLength={10}
      />
    </label>
  );
  const saveButton = (
    <button className="solid">{t("Save changes", "बदलाव सहेजें")}</button>
  );
  return (
    <div className="settings" lang={u.language || "en"}>
      <header>
        <Link to="/" className="brand">
          <ShoppingBag />
          Local<span>Kart</span>
        </Link>
        <Link to="/">{t("Shop LocalKart", "खरीदारी करें")}</Link>
        <Inbox authorize={authorize} />
      </header>
      <div className="settingsGrid">
        <div className="rail">
          <div className="identity">
            <div className="portrait">
              {avatar ? <img src={avatar} alt="" /> : u.name[0].toUpperCase()}
            </div>
            <div>
              <b>{u.name}</b>
              <small>{u.email}</small>
            </div>
          </div>
          <nav>
            {tabs.map((label, i) => {
              const Icon = icons[i];
              return !customer && (i === 1 || i === 4) ? null : (
                <button
                  key={i}
                  disabled={busy}
                  aria-current={i === tab ? "page" : undefined}
                  onClick={() => {
                    open(i);
                    say("");
                    fail("");
                  }}
                >
                  <Icon size={18} />
                  {label}
                </button>
              );
            })}
          </nav>
          <Link to={customer ? "/account/orders" : "/" + u.role + "/dashboard"}>
            {customer
              ? t("My orders", "मेरे ऑर्डर")
              : t("Back to workspace", "कार्यस्थल")}
          </Link>

          <Link to={(customer ? "/account" : "/" + u.role) + "/support"}>
            {t("Support", "सहायता")}
          </Link>
          <button onClick={() => run(logout)}>
            <LogOut size={17} />
            {t("Sign out", "साइन आउट")}
          </button>
        </div>
        <div className="panel">
          <small>{t("ACCOUNT SETTINGS", "अकाउंट सेटिंग्स")}</small>
          <h1>{tabs[tab]}</h1>
          {error && <p role="alert">{error}</p>}
          {notice && <p role="status">{notice}</p>}
          <fieldset disabled={busy}>
            {tab === 0 && (
              <>
                <div className="box">
                  <div className="identity">
                    <div className="portrait large">
                      {avatar ? (
                        <img src={avatar} alt="Profile" />
                      ) : (
                        u.name[0].toUpperCase()
                      )}
                    </div>
                    <div>
                      <label className="pick">
                        <Camera size={17} />
                        {t("Upload photo", "फ़ोटो अपलोड करें")}
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) upload(f);
                            e.target.value = "";
                          }}
                        />
                      </label>
                      <small>JPG, PNG, WebP · 3 MB</small>
                    </div>
                    {avatar && (
                      <button onClick={() => upload()}>
                        {t("Remove", "हटाएँ")}
                      </button>
                    )}
                  </div>
                  <form
                    id="profile"
                    key={JSON.stringify([u.name, u.phone, u.gender])}
                    onSubmit={submit}
                  >
                    <label>
                      {t("Full name", "पूरा नाम")}
                      <input
                        name="name"
                        required
                        minLength={2}
                        maxLength={60}
                        defaultValue={u.name}
                      />
                    </label>
                    <label>
                      {t("Phone number", "फ़ोन नंबर")}
                      <input
                        type="tel"
                        name="phone"
                        pattern="[+]?[0-9]{7,15}"
                        placeholder="+91"
                        defaultValue={u.phone}
                      />
                    </label>
                    <label>
                      {t("Gender", "लिंग")}
                      <select name="gender" defaultValue={u.gender || ""}>
                        {[
                          "",
                          "Female",
                          "Male",
                          "Non-binary",
                          "Prefer not to say",
                        ].map((g, i) => (
                          <option key={g} value={g}>
                            {t(
                              g || "Optional",
                              [
                                "वैकल्पिक",
                                "महिला",
                                "पुरुष",
                                "नॉन-बाइनरी",
                                "बताना नहीं चाहते",
                              ][i],
                            )}
                          </option>
                        ))}
                      </select>
                    </label>
                    {saveButton}
                  </form>
                </div>
                <div className="box">
                  <h2>{t("Email address", "ईमेल पता")}</h2>
                  <p>
                    {u.email} ·{" "}
                    {u.verified
                      ? t("Verified", "सत्यापित")
                      : t("Unverified", "असत्यापित")}
                  </p>
                  {u.pendingEmail ? (
                    <p>
                      {t("Awaiting verification", "पुष्टि लंबित")} ·{" "}
                      {u.pendingEmail}
                    </p>
                  ) : (
                    !u.verified && (
                      <button
                        onClick={() =>
                          run(async () => {
                            await call("/auth/resend", "POST", {});
                            say("Verification link sent.");
                          })
                        }
                      >
                        {t("Resend verification email", "पुष्टि ईमेल फिर भेजें")}
                      </button>
                    )
                  )}
                  <details>
                    <summary>{t("Change email", "ईमेल बदलें")}</summary>
                    <form id="email" onSubmit={submit}>
                      <label>
                        {t("New email", "नया ईमेल")}
                        <input type="email" required name="email" />
                      </label>
                      {current}
                      <button className="solid">
                        {t("Send verification link", "पुष्टि लिंक भेजें")}
                      </button>
                    </form>
                  </details>
                </div>
              </>
            )}
            {tab === 1 && (
              <>
                {addresses.map((a) => (
                  <div className="box" key={a._id}>
                    <b>
                      {a.details.label && a.details.label + " · "}
                      {a.details.name}
                    </b>
                    <p>
                      {a.details.address} · {a.details.pin} · {a.details.phone}
                    </p>
                    <div className="actions">
                      <button onClick={() => choose(a)}>
                        {t("Edit", "संपादित करें")}
                      </button>
                      <button
                        onClick={() => {
                          if (
                            confirm(t("Delete this address?", "यह पता हटाएँ?"))
                          )
                            void run(async () => {
                              await call("/addresses/" + a._id, "DELETE");
                              choose(undefined);
                              await loadAddresses();
                            });
                        }}
                      >
                        {t("Delete", "हटाएँ")}
                      </button>
                    </div>
                  </div>
                ))}
                <div className="box">
                  <h2>
                    {edit
                      ? t("Edit address", "पता बदलें")
                      : t("Add address", "पता जोड़ें")}
                  </h2>
                  <form id="address" key={edit?._id || "new"} onSubmit={submit}>
                    <label>
                      {t("Label (optional)", "लेबल (वैकल्पिक)")}
                      <input
                        name="label"
                        placeholder="Home, Work…"
                        maxLength={32}
                        defaultValue={edit?.details.label}
                      />
                    </label>
                    <Coordinates />
                    {[
                      "name",
                      "phone",
                      "address",
                      "pin",
                      "latitude",
                      "longitude",
                    ].map((k, i) => (
                      <label key={k}>
                        {t(
                          [
                            "Recipient",
                            "Phone",
                            "Street address",
                            "PIN code",
                            "Latitude",
                            "Longitude",
                          ][i],
                          ["नाम", "फ़ोन", "पता", "पिन कोड", "अक्षांश", "देशांतर"][i],
                        )}
                        <input
                          required
                          name={k}
                          type={i >= 4 ? "number" : "text"}
                          step={i >= 4 ? "any" : undefined}
                          pattern={i === 3 ? "[0-9]{6}" : undefined}
                          defaultValue={edit?.details[k]}
                        />
                      </label>
                    ))}
                    <button className="solid">
                      {t("Save address", "पता सहेजें")}
                    </button>
                    {edit && (
                      <button type="button" onClick={() => choose(undefined)}>
                        {t("Cancel", "रद्द करें")}
                      </button>
                    )}
                  </form>
                </div>
              </>
            )}
            {tab === 2 && (
              <>
                <div className="box">
                  <h2>{t("Change password", "पासवर्ड बदलें")}</h2>
                  <form id="password" onSubmit={submit}>
                    {current}
                    <label>
                      {t("New password", "नया पासवर्ड")}
                      <input
                        name="password"
                        type="password"
                        required
                        minLength={10}
                        autoComplete="new-password"
                      />
                    </label>
                    <label>
                      {t("Confirm password", "पुष्टि करें")}
                      <input
                        required
                        type="password"
                        name="confirm"
                        autoComplete="new-password"
                      />
                    </label>
                    <small>
                      {t(
                        "At least 10 characters. Other devices will be signed out.",
                        "कम से कम 10 अक्षर। दूसरे डिवाइस साइन आउट होंगे।",
                      )}
                    </small>
                    <button className="solid">
                      {t("Update password", "पासवर्ड सहेजें")}
                    </button>
                  </form>
                </div>
                <div className="box">
                  <h2>{t("Active sessions", "सक्रिय सत्र")}</h2>
                  {devices.map((s) => (
                    <div className="device" key={s._id}>
                      <b>
                        {s.current
                          ? t("This device", "यह डिवाइस")
                          : t("Other device", "अन्य डिवाइस")}
                      </b>
                      <small>
                        {s.device} · {t("Expires", "समाप्ति")}{" "}
                        {new Date(s.expires).toLocaleString()}
                      </small>
                      {!s.current && (
                        <button
                          onClick={() =>
                            run(async () => {
                              await call("/users/sessions/" + s._id, "DELETE");
                              await loadDevices();
                            })
                          }
                        >
                          {t("End session", "सत्र बंद करें")}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </>
            )}
            {tab === 3 && (
              <div className="box">
                <form onSubmit={submit} id="preferences">
                  <label>
                    {t("Settings language", "सेटिंग्स की भाषा")}
                    <select name="language" defaultValue={u.language}>
                      <option value="en">English</option>
                      <option value="hi">हिन्दी</option>
                      <option value="te">తెలుగు</option>
                    </select>
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      name="dark"
                      defaultChecked={u.dark}
                    />
                    {t("Dark mode", "डार्क मोड")}
                  </label>
                  {customer && (
                    <label>
                      <input
                        type="checkbox"
                        name="priceAlerts"
                        defaultChecked={u.priceAlerts !== false}
                      />
                      {t(
                        "Price alerts for saved listings",
                        "पसंदीदा उत्पादों के दाम घटने पर सूचना",
                      )}
                    </label>
                  )}
                  <label>
                    <input
                      type="checkbox"
                      name="emailUpdates"
                      defaultChecked={u.emailUpdates !== false}
                    />
                    {t("Email notifications", "ईमेल सूचनाएँ")}
                  </label>
                  <small>
                    {t(
                      "Security messages and order confirmations stay on.",
                      "सुरक्षा संदेश और ऑर्डर पुष्टि जारी रहेंगी।",
                    )}
                  </small>
                  {saveButton}
                </form>
              </div>
            )}
            {tab === 4 && <CustomerSummary user={u} authorize={authorize} />}
          </fieldset>
        </div>
      </div>
    </div>
  );
}
