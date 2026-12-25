import { v2 as cloud } from "cloudinary";
import { env } from "./config.js";
const {
  CLOUDINARY_CLOUD_NAME: cloud_name,
  CLOUDINARY_API_KEY: api_key,
  CLOUDINARY_API_SECRET: api_secret,
} = process.env;
export const enabled = !!(
  cloud_name &&
  api_key &&
  api_secret &&
  env.NODE_ENV !== "test"
);
if (enabled) cloud.config({ cloud_name, api_key, api_secret, secure: true });
export async function storageReady() {
  if (!enabled) return false;
  try {
    return (await cloud.api.ping({ timeout: 5000 })).status === "ok";
  } catch {
    return false;
  }
}
export function avatarLink(id: string) {
  if (!enabled) return "";
  return cloud.utils.private_download_url(id, "webp", {
    type: "authenticated",
    expires_at: Math.floor(Date.now() / 1000) + 300,
    attachment: false,
  });
}
export async function uploadImage(
  bytes: Buffer,
  folder: string,
  privateImage = false,
) {
  if (!enabled) throw Error("Cloudinary unavailable");
  const result = await cloud.uploader.upload(
    "data:image/webp;base64," + bytes.toString("base64"),
    {
      folder: "localkart/" + folder,
      type: privateImage ? "authenticated" : "upload",
      overwrite: false,
    },
  );
  if (!result.public_id || !result.secure_url?.startsWith("https://"))
    throw Error("Invalid image upload response");
  return { publicId: result.public_id, url: result.secure_url };
}
export async function destroyImage(id: string, privateImage = false) {
  if (!enabled) return false;
  try {
    const r = await cloud.uploader.destroy(id, {
      invalidate: true,
      type: privateImage ? "authenticated" : "upload",
    });
    return ["ok", "not found"].includes(r.result);
  } catch {
    console.warn("Cloud image cleanup failed");
    return false;
  }
}
