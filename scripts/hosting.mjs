import { pathToFileURL } from "node:url";
import { isIP } from "node:net";
import { connect } from "node:tls";

export function hosts(env) {
  const read = (key) => {
    const value = env[key] || "";
    if (!/^https:\/\/[a-z0-9.-]+$/.test(value))
      throw Error("Provide an HTTPS origin in " + key);
    const u = new URL(value);
    if (
      u.origin !== value ||
      isIP(u.hostname) ||
      !u.hostname.includes(".") ||
      u.hostname
        .split(".")
        .some((s) => !s || s.startsWith("-") || s.endsWith("-"))
    )
      throw Error("Invalid custom domain in " + key);
    return u.hostname;
  };
  const web = read("WEB_ORIGIN"),
    api = read("API_ORIGIN");
  if (
    web === api ||
    !(
      api.endsWith("." + web) ||
      (api.split(".").slice(1).join(".") ===
        web.split(".").slice(1).join(".") &&
        web.split(".").length >= 3)
    )
  )
    throw Error("Use separate storefront and API hosts on the same domain.");
  return { web, api };
}
function required(env, key) {
  if (!env[key]?.trim()) throw Error("Missing " + key);
  return env[key];
}
export async function domains(env, apply = false, request = fetch) {
  const { web, api } = hosts(env);
  const service = required(env, "RENDER_SERVICE_ID"),
    project = required(env, "VERCEL_PROJECT_ID");
  if (!/^srv-[a-zA-Z0-9-]+$/.test(service) || !/^[-_a-zA-Z0-9]+$/.test(project))
    throw Error("Invalid hosting identifiers");
  const plans = [
    [
      api,
      "https://api.render.com/v1/services/" + service + "/custom-domains",
      "RENDER_API_KEY",
    ],
    [
      web,
      "https://api.vercel.com/v10/projects/" +
        project +
        "/domains" +
        (env.VERCEL_TEAM_ID
          ? "?teamId=" + encodeURIComponent(env.VERCEL_TEAM_ID)
          : ""),
      "VERCEL_TOKEN",
    ],
  ];
  if (!apply) return { web, api, action: "Preview only" };
  for (const [, , key] of plans) required(env, key);
  const results = [];
  for (const [name, url, key] of plans) {
    const response = await request(url, {
      method: "POST",
      redirect: "error",
      headers: {
        Authorization: "Bearer " + env[key],
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ name }),
      signal: AbortSignal.timeout(15000),
    });
    results.push({ name, status: response.status });
  }
  if (results.some((r) => r.status < 200 || r.status >= 300))
    throw Error(
      "Check provider domain bindings before retrying " +
        JSON.stringify(results),
    );
  return results;
}
function certificate(host) {
  return new Promise((resolve, reject) => {
    const socket = connect(
      { host, servername: host, port: 443, rejectUnauthorized: true },
      () => {
        const until = Date.parse(socket.getPeerCertificate().valid_to);
        socket.end();
        if (!Number.isFinite(until) || until < Date.now() + 7 * 86400000)
          reject(Error("TLS certificate expires within 7 days for " + host));
        else resolve();
      },
    );
    socket.setTimeout(10000, () => socket.destroy(Error("TLS timeout")));
    socket.on("error", reject);
  });
}
export async function monitor(env, request = fetch, checkTLS = certificate) {
  const { web, api } = hosts(env);
  const token = required(env, "MONITOR_TOKEN");
  if (token.length < 32) throw Error("Invalid monitoring credential");
  await Promise.all([checkTLS(web), checkTLS(api)]);
  const get = (url, headers = {}) =>
    request(url, {
      headers,
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    });
  const [front, ready, report] = await Promise.all([
    get(env.WEB_ORIGIN + "/"),
    get(env.API_ORIGIN + "/api/v1/health", { Origin: env.WEB_ORIGIN }),
    get(env.API_ORIGIN + "/api/v1/monitor", {
      Authorization: "Bearer " + token,
    }),
  ]);
  if (!front.ok || !(await front.text()).includes('id="root"'))
    throw Error("Storefront unavailable");
  if (
    !ready.ok ||
    ready.headers.get("access-control-allow-origin") !== env.WEB_ORIGIN
  )
    throw Error("API readiness or storefront origin failed");
  const health = await ready.json();
  if (health.mongo !== true || health.redis !== true)
    throw Error("Database or queue unavailable");
  if (![200, 503].includes(report.status))
    throw Error("Monitoring access failed: " + report.status);
  const m = await report.json();
  if (!report.ok || m.ok !== true)
    throw Error(
      "Check API, image storage and job health: " +
        ["mongo", "redis", "cloudinary", "failed", "overdue"]
          .map((k) => k + "=" + String(m[k]))
          .join(" "),
    );
  return "LocalKart storefront, TLS, API and dependencies healthy.";
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    const command = process.argv[2];
    if (command === "domains")
      console.log(await domains(process.env, process.argv[3] === "--apply"));
    else if (command === "monitor") console.log(await monitor(process.env));
    else throw Error("Specify domains or monitor");
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
