import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { parse } from "dotenv";
import mongoose from "mongoose";
import { v2 as cloud } from "cloudinary";
import sharp from "sharp";

const env = parse(readFileSync(".env"));
const apply = process.argv.includes("--apply");
const client = new mongoose.mongo.MongoClient(env.MONGODB_URI);
let stage = "configuration";
try {
  if (new URL(env.MONGODB_URI).pathname !== "/localkart") throw Error();
  if (apply) {
    const {
      CLOUDINARY_CLOUD_NAME: cloud_name,
      CLOUDINARY_API_KEY: api_key,
      CLOUDINARY_API_SECRET: api_secret,
    } = env;
    if (!cloud_name || !api_key || !api_secret) throw Error();
    cloud.config({ cloud_name, api_key, api_secret, secure: true });
    stage = "Cloudinary login";
    if ((await cloud.api.ping()).status !== "ok") throw Error();
  }
  for (const privateImage of [true, false]) {
    const name = privateImage ? "users" : "photos";
    const col = client.db().collection(name);
    const field = privateImage ? "avatar" : "bytes";
    const key = privateImage ? "avatarCloudId" : "publicId";
    const type = privateImage ? "authenticated" : "upload";
    let count = 0;
    const cursor = col.find(
      {
        [field]: { $type: "binData" },
        [key]: null,
        ...(privateImage ? {} : { url: null }),
      },
      { projection: { [field]: 1 } },
    );
    async function migrate(doc) {
      const bytes = Buffer.from(doc[field].value());
      if ((await sharp(bytes).metadata()).format !== "webp") throw Error();
      const hash = createHash("sha256").update(bytes).digest("hex");
      const id =
        "localkart/" +
        (privateImage ? "avatars" : "photos") +
        "/" +
        doc._id +
        "-" +
        hash.slice(0, 16);
      if (apply) {
        const result = await cloud.uploader.upload(
          "data:image/webp;base64," + bytes.toString("base64"),
          {
            public_id: id,
            asset_folder: privateImage
              ? "localkart/avatars"
              : "localkart/photos",
            type,
            overwrite: false,
            resource_type: "image",
          },
        );
        if (
          result.public_id !== id ||
          !result.secure_url?.startsWith("https://")
        )
          throw Error("Upload failed");
        const link = privateImage
          ? cloud.utils.private_download_url(id, "webp", {
              type,
              expires_at: Math.floor(Date.now() / 1000) + 300,
              attachment: false,
            })
          : result.secure_url;
        const response = await fetch(link, {
          signal: AbortSignal.timeout(30000),
        });
        if (
          !response.ok ||
          !bytes.equals(Buffer.from(await response.arrayBuffer()))
        )
          throw Object.assign(Error("Download verification failed"), {
            code: response.status,
          });
        const update = await col.updateOne(
          {
            _id: doc._id,
            [field]: doc[field],
            [key]: null,
            ...(privateImage ? {} : { url: null }),
          },
          {
            $set: {
              [key]: id,
              ...(privateImage ? {} : { url: result.secure_url }),
            },
            $unset: { [field]: 1 },
          },
        );
        if (update.modifiedCount !== 1) throw Error();
      }
      count++;
      if (apply && count % 20 === 0) console.log(name, count, "verified");
    }
    const batch = [];
    async function flush() {
      stage = name + " batch starting at " + (count + 1);
      const results = await Promise.allSettled(batch.splice(0).map(migrate));
      const failed = results.find((r) => r.status === "rejected");
      if (failed) throw failed.reason;
    }
    for await (const doc of cursor) {
      batch.push(doc);
      if (batch.length === (count === 0 ? 1 : 5)) await flush();
    }
    if (batch.length) await flush();
    console.log(name, count, apply ? "migrated" : "ready");
  }
} catch (e) {
  console.error("Stopped at", stage, e.name, e.http_code ?? e.code ?? "");
  process.exitCode = 1;
} finally {
  await client.close();
}
