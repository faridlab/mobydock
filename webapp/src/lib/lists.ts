/** The list after moving the item at `index` one place up (-1) or down (1); at an end it stays. */
export function moved<T>(list: T[], index: number, by: -1 | 1): T[] {
  const to = index + by;
  if (index < 0 || index >= list.length || to < 0 || to >= list.length) return list;

  const next = [...list];
  [next[index], next[to]] = [next[to], next[index]];

  return next;
}

/** The list with the item at `index` replaced; the other items are kept as they are. */
export const replaced = <T>(list: T[], index: number, item: T): T[] =>
  list.map((existing, i) => (i === index ? item : existing));

/** The list without the item at `index`. */
export const removed = <T>(list: T[], index: number): T[] => list.filter((_, i) => i !== index);
