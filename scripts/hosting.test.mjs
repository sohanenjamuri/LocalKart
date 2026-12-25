import test from "node:test";
import assert from "node:assert/strict";
import { hosts, monitor, domains } from "./hosting.mjs";
const env = {
  WEB_ORIGIN: "https://shop.example.org",
  API_ORIGIN: "https://api.example.org",
  MONITOR_TOKEN: "m".repeat(48),
  RENDER_SERVICE_ID: "srv-test",
  VERCEL_PROJECT_ID: "prj_test",
};
test("domain preview is offline, requires both keys before writes, and attaches both hosts", async () => {
  let count = 0;
  const request = async (url, opts) => {
    count++;
    assert.equal(opts.redirect, "error");
    assert.equal(
      JSON.parse(opts.body).name,
      url.includes("render.com") ? "api.example.org" : "shop.example.org",
    );
    return new Response("{}", { status: 201 });
  };
  await domains(env, false, request);
  await assert.rejects(
    domains({ ...env, RENDER_API_KEY: "fake" }, true, request),
  );
  assert.equal(count, 0);
  await domains(
    { ...env, RENDER_API_KEY: "fake", VERCEL_TOKEN: "fake" },
    true,
    request,
  );
  assert.equal(count, 2);
  for (const API_ORIGIN of [
    "http://api.example.org",
    "https://other.invalid",
    "https://api.example.org/path",
    env.WEB_ORIGIN,
  ])
    assert.throws(() => hosts({ ...env, API_ORIGIN }));
});
test("monitor sends its token only to the API report and fails on unhealthy services", async () => {
  const check = async () => {};
  const probe = async (url, options) => {
    assert.equal(options.redirect, "error");
    if (url.endsWith("/monitor")) {
      assert.equal(
        options.headers.Authorization,
        "Bearer " + env.MONITOR_TOKEN,
      );
      return Response.json({ ok: true });
    }
    assert.equal(options.headers.Authorization, undefined);
    if (url.endsWith("/health"))
      return Response.json(
        { mongo: true, redis: true },
        { headers: { "access-control-allow-origin": env.WEB_ORIGIN } },
      );
    return new Response('<div id="root"></div>');
  };
  await monitor(env, probe, check);
  await assert.rejects(
    monitor(
      env,
      (url, opts) =>
        url.endsWith("/monitor")
          ? Response.json({ ok: false }, { status: 503 })
          : probe(url, opts),
      check,
    ),
  );
  await assert.rejects(
    monitor(env, probe, async () => {
      throw Error("expired");
    }),
  );
});
