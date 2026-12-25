import { useState, useEffect, useRef } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Send } from "lucide-react";
import { Inbox, type Authorize } from "./Activity";
import { marketRequest, type User } from "./store";
import { useWords } from "./Words";
type Row = { _id: string; sender: string; body: string; createdAt: string };
type Thread = Row & { name: string };
type Page = { title: string; more: boolean; rows: Row[] };
export default function Chat({
  user,
  authorize,
}: {
  user: User;
  authorize: Authorize;
}) {
  const t = useWords(),
    [params] = useSearchParams(),
    peer = params.get("with") || "";
  const [threads, list] = useState<Thread[]>(),
    [page, set] = useState<Page>(),
    [error, fail] = useState(""),
    [busy, lock] = useState(false),
    [text, type] = useState("");
  const seen = useRef("");
  const pane = useRef<HTMLDivElement>(null);
  const call = <T,>(path: string, method = "GET", data?: object) =>
    authorize(() => marketRequest<T>("/chat" + path, method, data));
  const route = "/" + peer;
  const [version, refresh] = useState(0);
  useEffect(() => {
    let live = true,
      sequence = 0;
    async function load() {
      const ticket = ++sequence;
      try {
        const [all, next] = await Promise.all([
          call<Thread[]>(""),
          peer ? call<Page>(route) : undefined,
        ]);
        if (!live || ticket !== sequence) return;
        list(all);
        if (next) {
          const box = pane.current,
            scroll =
              !box || box.scrollHeight - box.scrollTop - box.clientHeight < 72;
          set((prev) => {
            if (!prev?.rows.length || !next.rows.length) return next;
            const first = prev.rows.findIndex(
              (r) => r._id === next.rows[0]._id,
            );
            return first > 0
              ? {
                  ...next,
                  more: prev.more,
                  rows: [...prev.rows.slice(0, first), ...next.rows],
                }
              : next;
          });
          if (scroll)
            requestAnimationFrame(() =>
              pane.current?.scrollTo(0, pane.current.scrollHeight),
            );
          const newest = next.rows.at(-1);
          if (
            newest &&
            document.visibilityState === "visible" &&
            newest._id !== seen.current
          ) {
            seen.current = newest._id;
            void call(route + "/read", "PATCH", {})
              .then(() => window.dispatchEvent(new Event("lk-read")))
              .catch(() => {
                seen.current = "";
              });
          }
        }
      } catch (e) {
        if (live) fail((e as Error).message);
      }
    }
    void load();
    window.addEventListener("lk-activity", load);
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, 8000);
    return () => {
      live = false;
      clearInterval(timer);
      window.removeEventListener("lk-activity", load);
    };
  }, [peer, version]);
  async function send() {
    if (!text.trim() || busy) return;
    lock(true);
    fail("");
    try {
      await call(route, "POST", { body: text });
      type("");
      pane.current?.scrollTo(0, pane.current.scrollHeight);
      refresh((n) => n + 1);
    } catch (e) {
      fail((e as Error).message);
    } finally {
      lock(false);
    }
  }
  return (
    <div className="chatShell">
      <header>
        <Link to={user.role === "vendor" ? "/vendor/dashboard" : "/"}>
          ← LocalKart
        </Link>
        <h1>{t("Messages")}</h1>
        <Inbox authorize={authorize} />
      </header>
      {error && <p role="alert">{error}</p>}
      <div className={"chatGrid " + (peer ? "selected" : "")}>
        <div className="threads">
          {!threads ? (
            t("Loading…")
          ) : !threads.length ? (
            <p>{t("No messages yet")}</p>
          ) : (
            threads.map((th) => (
              <Link
                key={th._id}
                to={"/messages?with=" + th._id}
                aria-current={peer === th._id ? "page" : undefined}
              >
                <strong>{th.name}</strong>
                <span>{th.body}</span>
              </Link>
            ))
          )}
        </div>
        {peer ? (
          <div className="conversation">
            <div>
              <Link to="/messages">← {t("Messages")}</Link> ·{" "}
              <strong>{page?.title}</strong>
            </div>
            <div className="chatLog" ref={pane} role="log">
              {page?.more && (
                <button
                  onClick={async () => {
                    try {
                      const older = await call<Page>(
                        route + "?before=" + page.rows[0]._id,
                      );
                      set((prev) => ({
                        ...older,
                        rows: [...older.rows, ...(prev?.rows || [])],
                      }));
                    } catch (e) {
                      fail((e as Error).message);
                    }
                  }}
                >
                  {t("Earlier messages")}
                </button>
              )}
              {page && !page.rows.length && <p>{t("Start a conversation")}</p>}
              {page?.rows.map((r) => (
                <div key={r._id} className={r.sender === user.id ? "sent" : ""}>
                  {r.body}
                  <time>{new Date(r.createdAt).toLocaleString()}</time>
                </div>
              ))}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void send();
              }}
            >
              <input
                aria-label={t("Message")}
                value={text}
                onChange={(e) => type(e.target.value)}
                placeholder={t("Write a message")}
                maxLength={1500}
                disabled={!page || busy}
              />
              <button aria-label={t("Send")} disabled={busy || !text.trim()}>
                <Send size={18} />
              </button>
            </form>
          </div>
        ) : (
          <p>{t("Choose a conversation")}</p>
        )}
      </div>
    </div>
  );
}
