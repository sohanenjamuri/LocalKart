import test from "node:test";
import assert from "node:assert/strict";
import { checkHosted } from "../src/production.js";
test("hosted startup requires Atlas, TLS, monitoring and Cloudinary", () => {
  const env = {
    MONGODB_URI:
      "mongodb+srv://db.xyz.mongodb.net/localkart?retryWrites=true&w=majority",
    REDIS_URL: "rediss://cache.example.org",
    CLOUDINARY_CLOUD_NAME: "example",
    CLOUDINARY_API_KEY: "key",
    CLOUDINARY_API_SECRET: "secret",
    MONITOR_TOKEN: "t".repeat(48),
    SMTP_HOST: "mail.example.org",
    SMTP_FROM: "test@example.org",
  };
  checkHosted(env);
  const limited = {
    ...env,
    HOSTED_PROFILE: "limited",
    REDIS_URL: "",
    SMTP_HOST: "",
    SMTP_FROM: "",
  };
  checkHosted(limited);
  assert.throws(() =>
    checkHosted({
      ...limited,
      RESEND_API_KEY: "example",
      SMTP_FROM: "onboarding@resend.dev",
    }),
  );
  const internal = {
    ...limited,
    RENDER: "true",
    REDIS_URL: "redis://red-abc123:6379",
  };
  checkHosted(internal);
  assert.throws(() =>
    checkHosted({
      ...internal,
      REDIS_URL: "redis://red-abc123.example.org:6379",
    }),
  );
  assert.throws(() => checkHosted({ ...internal, RENDER: "false" }));
  assert.throws(() => checkHosted({ ...limited, RESEND_API_KEY: "example" }));
  checkHosted({
    ...limited,
    RESEND_API_KEY: "example",
    SMTP_FROM: "sales@example.org",
  });
  assert.throws(() =>
    checkHosted({ ...limited, REDIS_URL: "redis://insecure" }),
  );
  assert.throws(() => checkHosted({ ...limited, CLOUDINARY_API_SECRET: "" }));
  for (const MONGODB_URI of [
    "mongodb://localhost/localkart",
    "mongodb+srv://db.xyz.mongodb.net/",
    "mongodb+srv://db.xyz.mongodb.net/test",
    env.MONGODB_URI + "&tls=false",
    env.MONGODB_URI + "&tlsInsecure=true",
  ])
    assert.throws(() => checkHosted({ ...env, MONGODB_URI }));
  for (const key of Object.keys(env))
    assert.throws(() => checkHosted({ ...env, [key]: "" }));
});
