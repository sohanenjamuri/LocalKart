import { useState, type FormEvent } from "react";
import { apiRoot } from "./store";
import type { Shop, Data, Item, Save, Request } from "./marketTypes";
export const image = (id: string) => apiRoot + "/photos/" + id;
export const values = (e: FormEvent<HTMLFormElement>) => {
  e.preventDefault();
  return Object.fromEntries(new FormData(e.currentTarget)) as Record<
    string,
    string
  >;
};
function Photos({
  label,
  ids,
  set,
  request,
  max = 1,
}: {
  label: string;
  ids: string[];
  set: (ids: string[]) => void;
  request: Request;
  max?: number;
}) {
  const [busy, working] = useState(false),
    [error, fail] = useState("");
  return (
    <div className="wide">
      <strong>{label}</strong>
      <div className="row">
        {ids.map((id, i) => (
          <div key={id}>
            <img width="105" src={image(id)} alt={label} />
            <button
              type="button"
              onClick={() => set(ids.filter((_, n) => n !== i))}
              disabled={busy}
            >
              Remove
            </button>
          </div>
        ))}
      </div>
      {ids.length < max && (
        <input
          aria-label={label}
          type="file"
          multiple={max > 1}
          disabled={busy}
          accept="image/webp,image/png,image/jpeg"
          onChange={async (e) => {
            const files = Array.from(e.target.files || []);
            e.target.value = "";
            working(true);
            fail("");
            try {
              if (ids.length + files.length > max)
                throw Error("Choose up to " + max + " images.");
              const next = [...ids];
              for (const file of files) {
                if (file.size > 5242880)
                  throw Error("Each file must be 5 MB or smaller.");
                next.push(
                  (await request<{ id: string }>("/photos", "POST", file)).id,
                );
              }
              set(next);
            } catch (err) {
              fail((err as Error).message);
            } finally {
              working(false);
            }
          }}
        />
      )}
      {busy && <span role="status">Uploading…</span>}
      {error && <span role="alert">{error}</span>}
    </div>
  );
}
function Field({
  name,
  label,
  value,
  type = "text",
  required = true,
  min,
  max,
  step,
}: {
  name: string;
  label: string;
  value?: string | number;
  type?: string;
  required?: boolean;
  min?: number;
  max?: number;
  step?: string;
}) {
  return (
    <label>
      {label}
      <input
        name={name}
        type={type}
        min={min}
        max={max}
        step={step}
        required={required}
        defaultValue={value}
        maxLength={100}
      />
    </label>
  );
}
type Props = { data: Data; save: Save; request: Request };
function Categories({ data, selected }: { data: Data; selected?: string }) {
  return (
    <label>
      Category
      <select name="category" required defaultValue={selected || ""}>
        <option value="">Choose a category</option>
        {data.categories.map((c) => (
          <option key={c._id} value={c._id}>
            {c.name}
          </option>
        ))}
      </select>
    </label>
  );
}
export function Application({
  data,
  save,
  request,
  name,
  email,
}: Props & { name: string; email: string }) {
  const s = data.shop;
  const [tagline, setTagline] = useState(s?.tagline || ""),
    [accent, setAccent] = useState(s?.accent || "#5046df");
  const [logo, setLogo] = useState(s?.logo ? [s.logo] : []),
    [banner, setBanner] = useState(s?.banner ? [s.banner] : []);
  return (
    <form
      className="panel fields"
      onSubmit={(e) => {
        const d = values(e);
        void save(
          "/vendors/apply",
          "POST",
          {
            ...d,
            latitude: +d.latitude,
            longitude: +d.longitude,
            radius: +d.radius,
            pickup: !!d.pickup,
            logo: logo[0] || "",
            banner: banner[0] || "",
          },
          "/vendor/application-status",
        );
      }}
    >
      <h2 className="wide">{s ? "Edit store" : "Open your store"}</h2>
      {s?.status === "approved" && (
        <p className="wide">
          Submitting changes hides your store until an administrator approves it
          again.
        </p>
      )}
      <Field label="Owner name" name="owner" value={s?.owner || name} />
      <Field label="Business name" name="name" value={s?.name} />
      <Categories data={data} selected={s?.category} />
      <Field name="phone" label="Phone" value={s?.phone} type="tel" />
      <Field
        name="email"
        label="Business email"
        value={s?.email || email}
        type="email"
      />
      <Field name="hours" label="Operating hours" value={s?.hours} />
      <label className="wide">
        Description
        <textarea
          name="description"
          required
          maxLength={1500}
          defaultValue={s?.description}
        />
      </label>
      <label className="wide">
        Store address
        <textarea
          name="address"
          required
          maxLength={1500}
          defaultValue={s?.address}
        />
      </label>
      <Field
        label="Latitude"
        name="latitude"
        type="number"
        step="any"
        min={-90}
        max={90}
        value={s?.location.coordinates[1]}
      />
      <Field
        label="Longitude"
        name="longitude"
        type="number"
        step="any"
        min={-180}
        max={180}
        value={s?.location.coordinates[0]}
      />
      <Field
        label="Delivery radius (km, 0 for none)"
        name="radius"
        type="number"
        step="any"
        min={0}
        max={500}
        value={s?.radius}
      />
      <label>
        <input
          type="checkbox"
          name="pickup"
          defaultChecked={s?.pickup ?? true}
        />{" "}
        Store pickup
      </label>
      <Photos label="Store logo" ids={logo} set={setLogo} request={request} />
      <Photos
        label="Cover image"
        ids={banner}
        set={setBanner}
        request={request}
      />
      <label>
        Store tagline
        <input
          name="tagline"
          maxLength={90}
          value={tagline}
          placeholder="A short welcome for shoppers"
          onChange={(e) => setTagline(e.target.value)}
        />
      </label>
      <label>
        Tagline colour
        <select
          name="accent"
          value={accent}
          onChange={(e) => setAccent(e.target.value)}
        >
          <option value="#5046df">Indigo</option>
          <option value="#106b61">Teal</option>
          <option value="#983b54">Berry</option>
          <option value="#254d82">Blue</option>
        </select>
      </label>
      <div className="wide">
        <h3>Storefront preview</h3>
        {banner[0] && (
          <img className="cover" alt="Cover preview" src={image(banner[0])} />
        )}
        {logo[0] && (
          <img className="thumb" alt="Logo preview" src={image(logo[0])} />
        )}
        {tagline && (
          <div className="storeTag" style={{ background: accent }}>
            {tagline}
          </div>
        )}
      </div>
      <button className="solid">Submit for review</button>
    </form>
  );
}
export function ProductEditor({
  data,
  save,
  request,
  item,
  shop,
}: Props & { item?: Item; shop: Shop }) {
  const [images, set] = useState(item?.images || []),
    [catalog, choose] = useState(item?.catalog || "");
  const product = data.catalog.find((p) => p._id === item?.catalog);
  return (
    <form
      className="panel fields"
      onSubmit={(e) => {
        const d = values(e);
        void save(
          "/vendor/products" + (item ? "/" + item._id : ""),
          item ? "PATCH" : "POST",
          {
            ...d,
            catalog: catalog || undefined,
            price: +d.price,
            original: +d.original,
            threshold: +d.threshold,
            stock: item ? undefined : +d.stock,
            images,
            pickup: !!d.pickup,
            delivery: !!d.delivery,
          },
          "/vendor/products",
        );
      }}
    >
      <h2 className="wide">{item ? "Edit listing" : "Add a listing"}</h2>
      <label className="wide">
        Shared catalog
        <select value={catalog} onChange={(e) => choose(e.target.value)}>
          <option value="">Create a separate product</option>
          {data.catalog.map((p) => (
            <option key={p._id} value={p._id}>
              {p.name} · {p.brand} ·{" "}
              {data.categories.find((c) => c._id === p.category)?.name} ·{" "}
              {p._id.slice(-6)}
            </option>
          ))}
        </select>
      </label>
      {!catalog && (
        <>
          <Field name="name" label="Product name" value={product?.name} />
          <Field
            name="brand"
            label="Brand"
            required={false}
            value={product?.brand}
          />
          <Categories data={data} selected={product?.category} />
        </>
      )}
      <Field name="sku" label="SKU" value={item?.sku} />
      <Field
        name="variant"
        label="Variant (one SKU per variant)"
        required={false}
        value={item?.variant}
      />
      <label className="wide">
        Description
        <textarea
          name="description"
          required
          maxLength={1500}
          defaultValue={item?.description}
        />
      </label>
      <Field
        name="specs"
        label="Specifications"
        required={false}
        value={item?.specs}
      />
      <Field
        name="tags"
        label="Search tags"
        required={false}
        value={item?.tags}
      />
      <Field
        name="original"
        label="Original price (₹)"
        type="number"
        min={0.01}
        step="0.01"
        value={item?.original}
      />
      <Field
        name="price"
        label="Selling price (₹)"
        type="number"
        min={0.01}
        step="0.01"
        value={item?.price}
      />
      {!item && (
        <Field
          name="stock"
          label="Opening stock"
          type="number"
          min={0}
          value={0}
        />
      )}
      <Field
        name="threshold"
        label="Low stock alert at"
        type="number"
        min={0}
        value={item?.threshold ?? 5}
      />
      {shop.pickup && (
        <label>
          <input
            name="pickup"
            type="checkbox"
            defaultChecked={item?.pickup ?? true}
          />{" "}
          Pickup
        </label>
      )}
      {!!shop.radius && (
        <label>
          <input
            name="delivery"
            type="checkbox"
            defaultChecked={item?.delivery ?? true}
          />{" "}
          Delivery
        </label>
      )}
      <Photos
        label="Product images"
        ids={images}
        set={set}
        request={request}
        max={6}
      />
      <label>
        Visibility
        <select name="status" defaultValue={item?.status}>
          <option value="draft">Draft</option>
          <option value="published">Published</option>
          <option value="archived">Archived</option>
        </select>
      </label>
      <button className="solid">Save listing</button>
    </form>
  );
}
