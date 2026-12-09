// Small list helpers shared by the engine, the server and the browser.

/** Code-point order, not locale order: IDs and codes sort the same on every device. */
export const compareText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export const byId = <T extends { id: string }>(a: T, b: T): number => compareText(a.id, b.id);

/** Appends a value to the list under a key, starting the list on first use. */
export function append<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

/** Groups items by key, as `valueOf` maps them, keeping their order within each group. */
export function groupBy<T, K, V>(
  items: readonly T[],
  keyOf: (item: T) => K,
  valueOf: (item: T) => V,
): Map<K, V[]> {
  const groups = new Map<K, V[]>();
  for (const item of items) append(groups, keyOf(item), valueOf(item));
  return groups;
}
