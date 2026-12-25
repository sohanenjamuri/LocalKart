import { model, Schema } from "mongoose";
const required = { type: String, required: true } as const;
export const Category = model(
  "Category",
  new Schema({
    name: required,
    key: { ...required, unique: true },
    active: { type: Boolean, default: true },
  }),
);
export const Shop = model(
  "Shop",
  new Schema(
    {
      vendor: { ...required, unique: true },
      slug: { ...required, unique: true },
      owner: required,
      tagline: String,
      accent: String,
      name: required,
      description: required,
      category: required,
      email: required,
      phone: required,
      address: required,
      location: {
        type: { type: String, default: "Point" },
        coordinates: [Number],
      },
      hours: required,
      radius: Number,
      pickup: Boolean,
      logo: String,
      banner: String,
      status: { type: String, default: "pending" },
      reason: String,
      decisions: {
        select: false,
        type: [
          {
            status: required,
            reason: String,
            at: { type: Date, default: Date.now },
          },
        ],
      },
    },
    { timestamps: true },
  ).index({ location: "2dsphere" }),
);
export const Catalog = model(
  "Catalog",
  new Schema(
    { name: required, brand: String, category: required, slug: required },
    { timestamps: true },
  ),
);
const listing = new Schema(
  {
    vendor: required,
    catalog: required,
    sku: required,
    description: required,
    specs: String,
    tags: String,
    variant: String,
    images: [String],
    pickup: Boolean,
    delivery: Boolean,
    price: Number,
    original: Number,
    stock: { type: Number, default: 0 },
    reserved: { type: Number, default: 0 },
    threshold: Number,
    status: required,
    blocked: { type: Boolean, default: false },
    movements: [{ delta: Number, reason: String, at: Date }],
  },
  { timestamps: true },
);
listing.index({ vendor: 1, sku: 1 }, { unique: true });
listing.index({ catalog: 1, status: 1 });
export const Listing = model("Listing", listing);
export const Photo = model(
  "Photo",
  new Schema(
    {
      vendor: required,
      bytes: { type: Buffer, select: false },
      url: String,
      publicId: String,
    },
    { timestamps: true },
  ),
);
