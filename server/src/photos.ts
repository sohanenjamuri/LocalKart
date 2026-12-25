import { Router, raw } from "express";
import { rateLimit } from "express-rate-limit";
import sharp from "sharp";
import { destroyImage, enabled, uploadImage } from "./cloud.js";
import { Photo, Listing, Shop } from "./marketModels.js";
import { protect, role } from "./auth.js";
import { production } from "./config.js";
export const photos = Router();
export async function discardUnused(vendor: string, ids: string[]) {
  for (const id of new Set(ids.filter(Boolean))) {
    if (
      (await Listing.exists({ vendor, images: id })) ||
      (await Shop.exists({ vendor, $or: [{ logo: id }, { banner: id }] }))
    )
      continue;
    const photo = await Photo.findOne({ _id: id, vendor });
    if (!photo) continue;
    if (photo.publicId && !(await destroyImage(photo.publicId))) continue;
    await photo.deleteOne();
  }
}
photos.post(
  "/",
  protect,
  role("vendor"),
  rateLimit({ limit: 60, windowMs: 60000 }),
  raw({ type: ["image/jpeg", "image/png", "image/webp"], limit: "5mb" }),
  async (req, res) => {
    if (!Buffer.isBuffer(req.body))
      return res
        .status(415)
        .json({ message: "Choose a PNG, JPEG or WebP file." });
    let bytes: Buffer;
    try {
      const img = sharp(req.body, { limitInputPixels: 25000000 });
      const meta = await img.metadata();
      if (
        !["jpeg", "png", "webp"].includes(meta.format) ||
        !req.is("image/" + meta.format)
      )
        throw Error();
      bytes = await img
        .rotate()
        .resize(1800, 1800, { fit: "inside", withoutEnlargement: true })
        .webp({ quality: 85 })
        .toBuffer();
    } catch {
      return res
        .status(415)
        .json({ message: "Invalid image or larger than 25 megapixels." });
    }
    const vendor = res.locals.user.id;
    let url: string | undefined;
    let publicId: string | undefined;
    if (enabled) {
      ({ url, publicId } = await uploadImage(bytes, vendor));
    } else if (production)
      return res.status(503).json({ message: "Cloudinary is not configured." });
    const photo = await Photo.create({
      vendor,
      url,
      publicId,
      bytes: url ? undefined : bytes,
    }).catch(async (e) => {
      if (publicId) await destroyImage(publicId);
      throw e;
    });
    res.status(201).json({ id: photo.id });
  },
);
photos.get("/:id", async (req, res) => {
  if (!/^[a-f0-9]{24}$/.test(req.params.id)) return res.sendStatus(404);
  const photo = await Photo.findById(req.params.id).select("+bytes");
  if (!photo) return res.sendStatus(404);
  res.set("Cross-Origin-Resource-Policy", "same-site");
  if (photo.url) return res.redirect(photo.url);
  res.type("image/webp").send(photo.bytes);
});
