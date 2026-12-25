import { test } from "node:test";
import assert from "node:assert/strict";
import { v2 as cloud } from "cloudinary";
test("Cloudinary separates public listings from authenticated profile images", async (t) => {
  Object.assign(process.env, {
    NODE_ENV: "development",
    CLOUDINARY_CLOUD_NAME: "localkart-test",
    CLOUDINARY_API_KEY: "test",
    CLOUDINARY_API_SECRET: "testing-only",
  });
  const storage = await import("../src/cloud.js");
  const uploads: string[] = [];
  t.mock.method(
    cloud.uploader,
    "upload",
    async (_data: string, options: { type: string }) => {
      uploads.push(options.type);
      return {
        secure_url:
          "https://res.cloudinary.com/localkart-test/image/upload/file.webp",
        public_id: "file",
      };
    },
  );
  t.mock.method(cloud.api, "ping", async () => ({ status: "ok" }));
  t.mock.method(
    cloud.uploader,
    "destroy",
    async (_id: string, opts: { type: string }) => ({
      result: opts.type === "authenticated" ? "ok" : "error",
    }),
  );
  assert.equal(await storage.storageReady(), true);
  await storage.uploadImage(Buffer.from("test"), "shop");
  const photo = await storage.uploadImage(Buffer.from("test"), "avatars", true);
  assert.deepEqual(uploads, ["upload", "authenticated"]);
  const url = new URL(storage.avatarLink(photo.publicId));
  assert.equal(url.protocol, "https:");
  assert.equal(url.searchParams.get("type"), "authenticated");
  assert.ok(url.searchParams.get("signature"));
  const remaining =
    Number(url.searchParams.get("expires_at")) - Date.now() / 1000;
  assert.ok(remaining > 295 && remaining <= 300);
  assert.ok(await storage.destroyImage("file", true));
  assert.equal(await storage.destroyImage("file"), false);
});
