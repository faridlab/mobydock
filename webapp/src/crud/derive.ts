import type { AnyResourceDescriptor, FieldMeta } from "./types";

/**
 * A field a form fills in from another while the person has not typed in it: an address name (`slug`) from the
 * record's name, a code from its label. The person can still change it; from then on it is theirs.
 *
 * - `slug`: lower case words joined by "-" ("Mesin Bor 12V" → "mesin-bor-12v");
 * - `snake`: lower case words joined by "_", starting with a letter ("Daya listrik" → "daya_listrik").
 */
export type DeriveStyle = "slug" | "snake";

export interface Derivation {
  field: string;
  from: string;
  style: DeriveStyle;
}

/** The text a derived field takes from the words it is read off. */
export function deriveText(text: string, style: DeriveStyle): string {
  const sep = style === "snake" ? "_" : "-";
  const plain = text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " ")
    .replace(/[^a-z0-9]+/g, sep)
    .replace(new RegExp(`^${sep}+|${sep}+$`, "g"), "");
  if (style === "snake" && plain !== "" && !/^[a-z]/.test(plain)) return `x_${plain}`;
  return plain;
}

/** The fields a record is named by, in the order a slug is read off one. */
const NAMES = ["name", "title", "label"] as const;

/**
 * The fields a resource's form derives (`descriptor.derived`), each from a field the form has. Absent: a `slug`
 * from the record's name, title or label, where the form has both.
 */
export function derivationsOf(
  d: Pick<AnyResourceDescriptor, "derived">,
  metas: readonly FieldMeta[],
): Derivation[] {
  const has = new Set(
    metas.filter((m) => m.kind === "string" || m.kind === "text").map((m) => m.name),
  );
  const declared = d.derived
    ? Object.entries(d.derived).map(([field, rule]) => ({
        field,
        from: rule.from,
        style: rule.style ?? ("slug" as const),
      }))
    : has.has("slug")
      ? NAMES.filter((n) => has.has(n))
          .slice(0, 1)
          .map((from) => ({ field: "slug", from, style: "slug" as const }))
      : [];
  return declared.filter((r) => has.has(r.field) && has.has(r.from) && r.field !== r.from);
}
