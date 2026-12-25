/**
 * The names that an address can have, checked while somebody types. The program decides; these are the
 * same rules in the same order, and `names.json` holds both to them.
 */
export type Wrong =
  | "length"
  | "wildcard"
  | "number"
  | "characters"
  | "localhost"
  | "kept"
  | "public";

const KEPT = "orcargo.localhost";

/** A name as it is kept: small letters, without a dot at its end. */
export const readName = (written: string) => written.replace(/\.$/, "").toLowerCase();

export function wrongName(written: string): Wrong | null {
  const text = readName(written);
  if (!text || new TextEncoder().encode(text).length > 253) return "length";
  if (text.includes("*")) return "wildcard";
  const parts = text.split(".");
  // Two colons or more: a number address of the newer form.
  const bare = text.replace(/^\[+|\]+$/g, "");
  if (/^[0-9]+$/.test(parts.at(-1) ?? "") || /^[0-9a-f.]*(:[0-9a-f.]*){2,}$/.test(bare)) {
    return "number";
  }
  if (!parts.every((part) => /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(part))) {
    return "characters";
  }
  if (text === "localhost") return "localhost";
  if (text === KEPT) return "kept";
  return text.endsWith(".localhost") ? null : "public";
}

export const WRONG: Record<Wrong, string> = {
  length: "A name has 1 to 253 characters.",
  wildcard: "A name with * is not supported.",
  number: "This is a number address, or ends in a number; an address needs a name.",
  characters:
    "Between dots: the letters a to z, digits and -, 1 to 63 of them, not starting or ending with -.",
  localhost: "localhost itself cannot be an address; choose one such as shop.localhost.",
  kept: `${KEPT} is kept for Orcargo itself.`,
  public: "The name has to end in .localhost: public names come later.",
};
