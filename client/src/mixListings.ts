// Keep the same order across renders and pages. Start each group with its
// highest-ranked offer, then spread its remaining offers over the list.
function interleave<T>(
  items: T[],
  key: (item: T) => string,
  prepare: (group: T[]) => T[] = (group) => group,
) {
  const buckets = new Map<string, T[]>();
  for (const item of items) {
    const id = key(item);
    const bucket = buckets.get(id);
    if (bucket) bucket.push(item);
    else buckets.set(id, [item]);
  }
  if (buckets.size === items.length) return items;
  const groups = Array.from(buckets.values(), (rows) => ({
    rows: prepare(rows),
    used: 0,
  }));
  const result: T[] = [];
  let previous: (typeof groups)[number] | undefined;
  while (groups.length) {
    let next = 0;
    let best = Infinity;
    for (let i = 0; i < groups.length; i++) {
      const group = groups[i];
      if (group === previous && groups.length > 1) continue;
      // A majority must go next to avoid leaving identical offers at the end.
      const remaining = group.rows.length - group.used;
      const score =
        remaining * 2 > items.length - result.length
          ? -1
          : group.used / group.rows.length;
      if (score < best) {
        best = score;
        next = i;
      }
    }
    previous = groups[next];
    result.push(previous.rows[previous.used++]);
    if (previous.used === previous.rows.length) groups.splice(next, 1);
  }
  return result;
}
export function mixListings<T>(
  items: T[],
  name: (item: T) => string,
  brand: (item: T) => string,
) {
  const normalize = (value: string) =>
    value.trim().toLowerCase().replace(/\s+/g, " ");
  return interleave(
    items,
    (item) => normalize(name(item)),
    (group) => interleave(group, (item) => normalize(brand(item))),
  );
}
