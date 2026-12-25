export type Category = { _id: string; name: string; active: boolean };
export type Shop = {
  ratings?: { average: number; count: number };
  _id: string;
  vendor: string;
  owner: string;
  tagline?: string;
  accent?: string;
  name: string;
  slug: string;
  email: string;
  phone: string;
  address: string;
  category: string;
  description: string;
  hours: string;
  radius: number;
  pickup: boolean;
  location: { coordinates: number[] };
  logo: string;
  banner: string;
  status: string;
  reason: string;
  decisions?: { status: string; reason?: string; at: string }[];
};
export type Product = {
  _id: string;
  name: string;
  category: string;
  brand: string;
};
export type Item = {
  _id: string;
  vendor: string;
  catalog: string;
  sku: string;
  price: number;
  original: number;
  stock: number;
  reserved: number;
  threshold: number;
  status: string;
  description: string;
  variant: string;
  specs: string;
  tags: string;
  images: string[];
  pickup: boolean;
  delivery: boolean;
  blocked: boolean;
  movements: { at: string; reason: string; delta: number }[];
};
export type Data = {
  categories: Category[];
  shops: Shop[];
  shop?: Shop;
  catalog: Product[];
  items: Item[];
};
export type Request = <T>(
  path: string,
  method?: string,
  data?: object,
) => Promise<T>;
export type Save = (
  path: string,
  method: string,
  data?: object,
  redirect?: string,
) => Promise<void>;
