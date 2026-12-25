// Content-based recommender. Fit TF-IDF on the live catalog and rank by
// cosine similarity to a recency-weighted profile of the shopper's interests.
type Product = {
  productKey: string;
  category: string;
  name: string;
  brand: string;
  tags: string;
  description: string;
  price: number;
  available: number;
  rating: number;
};
export function recommend<T extends Product>(
  catalog: T[],
  signals: T[],
  saved: T[],
  cart: T[],
) {
  const docs = catalog.map(
    (i) =>
      new Set([
        "category:" + i.category,
        "price:" + Math.floor(Math.log2(Math.max(i.price, 1))),
        ...(i.brand ? ["brand:" + i.brand] : []),
        ...([i.name, i.tags, i.description]
          .join(" ")
          .toLowerCase()
          .match(/[\p{L}\p{N}][\p{L}\p{N}\p{M}]+/gu) || []),
      ]),
  );
  const df = new Map<string, number>();
  for (const doc of docs)
    for (const word of doc) df.set(word, (df.get(word) || 0) + 1);
  const vectors = new Map(
    catalog.map((i, index) => {
      const weights = [...docs[index]].map(
        (w) =>
          [
            w,
            (1 + Math.log((1 + docs.length) / (1 + df.get(w)!))) *
              (w.startsWith("category:")
                ? 3
                : w.startsWith("brand:")
                  ? 1.5
                  : 1),
          ] as const,
      );
      const norm = Math.hypot(...weights.map(([, v]) => v));
      return [i.productKey, new Map(weights.map(([w, v]) => [w, v / norm]))];
    }),
  );
  const profile = new Map<string, number>(),
    seen = new Set<string>();
  function learn(items: T[], strength: number) {
    items.forEach((item, n) => {
      seen.add(item.productKey);
      for (const [w, v] of vectors.get(item.productKey) || [])
        profile.set(w, (profile.get(w) || 0) + (v * strength) / (1 + n * 0.16));
    });
  }
  learn(signals, 1);
  learn(saved, 2);
  learn(cart, 3);
  const norm = Math.hypot(...profile.values()) || 1;
  return catalog
    .filter((i) => i.available > 0 && !seen.has(i.productKey))
    .map((i) => {
      let score = 0;
      for (const [w, v] of vectors.get(i.productKey)!)
        score += (v * (profile.get(w) || 0)) / norm;
      return { i, score: score + i.rating * 0.01 };
    })
    .sort((a, b) => b.score - a.score)
    .map((r) => r.i);
}
