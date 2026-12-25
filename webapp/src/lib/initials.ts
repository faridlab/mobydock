const graphemes =
  typeof Intl !== "undefined" && "Segmenter" in Intl
    ? new Intl.Segmenter(undefined, { granularity: "grapheme" })
    : null;

/** The first character a reader sees: a whole emoji or accented letter, never half of one. */
function firstCharacter(word: string): string {
  if (graphemes) {
    for (const { segment } of graphemes.segment(word)) return segment;
    return "";
  }
  return Array.from(word)[0] ?? "";
}

/**
 * Initials for an avatar tile: the first character of the first two words, or
 * `fallback` when the name has no words at all.
 */
export function initialsOf(name: string, fallback = ""): string {
  return (
    name.split(/\s+/).filter(Boolean).slice(0, 2).map(firstCharacter).join("").toUpperCase() ||
    fallback
  );
}

/**
 * Initials for a record's tile. A record named by a date or an amount
 * ("08 Dec 2026 – 09 Dec 2026", "(Rp 18.500.000)") says nothing by its first
 * letters, so the tile names the kind of record instead.
 */
export function recordInitials(name: string, noun: string): string {
  // Words only: a separator ("Payslip · Rp …") is not a word to take a letter of.
  const words = name
    .trim()
    .split(/\s+/)
    .filter((w) => /^\p{L}/u.test(w));
  return initialsOf(/^[\d(]/.test(name.trim()) || words.length === 0 ? noun : words.join(" "));
}
