import { t } from "@/lib/i18n/core";
import { callerCanRead } from "./fieldPermissions";
import type { AnyResourceDescriptor, FieldGroupField, FieldGroupItem, FieldMeta } from "./types";

/** Flatten a group's `fields` to the fields it names, whether each entry is one
 *  field or a row of them. Anything reading the config field-by-field — cascade
 *  wiring, the audit-panel check, the guard tests — goes through here so a row
 *  never has to be special-cased twice. */
export function groupFields(items: readonly FieldGroupItem[]): FieldGroupField[] {
  return items.flatMap((item) => (Array.isArray(item) ? [...item] : [item as FieldGroupField]));
}

/** The name a group entry refers to. */
export function fieldNameOf(f: FieldGroupField): string {
  return typeof f === "string" ? f : f.name;
}

/**
 * Fields drawn side by side. One in the common case — a form reads top to
 * bottom, and a single column is what makes it read that way.
 */
export interface FieldRow {
  metas: FieldMeta[];
}

/** One titled section of a record: the same partition whether it is being
 *  filled in on a create form or read on the record's own screen. */
export interface FormSection {
  /** Position, shown beside the title ("01", "02" …). */
  n: string;
  title: string;
  description?: string;
  /** Every field the section claims, in declaration order — what a molecule
   *  receives, including fields the per-field grid would hide. */
  metas: FieldMeta[];
  /** What the grid draws, already split into rows. */
  rows: FieldRow[];
  component?: string;
  bind: Record<string, string>;
}

export interface SectionModel {
  groups: FormSection[];
  /** field → the input token pinned on it by its group, if any. */
  tokens: Map<string, string | undefined>;
}

/**
 * Two fields to a row, never three. Past two the reader stops tracking down a
 * column and starts scanning a grid, which is the layout this avoids.
 */
const MAX_PER_ROW = 2;

function toRows(metas: FieldMeta[]): FieldRow[] {
  const out: FieldRow[] = [];
  for (let i = 0; i < metas.length; i += MAX_PER_ROW)
    out.push({ metas: metas.slice(i, i + MAX_PER_ROW) });
  return out;
}

/**
 * Partition a resource's fields into its authored sections.
 *
 * This is the one place the shape of a record is decided, so the screen that
 * creates one and the screen that shows it cannot drift: same sections, same
 * order, same rows. Returns null for a resource with no authored groups — the
 * caller then renders one field per row, which is the same layout with no
 * headings over it.
 *
 * Fields not placed in any group fall into a trailing "Other" section, so a
 * partially grouped entity never silently loses a field.
 */
export function buildSections(
  d: AnyResourceDescriptor,
  visible: FieldMeta[],
  allMetas: FieldMeta[],
): SectionModel | null {
  if (!d.groups?.length) return null;

  const byName = new Map(visible.map((m) => [m.name, m]));
  const allByName = new Map(allMetas.map((m) => [m.name, m]));
  const visibleNames = new Set(visible.map((m) => m.name));
  const placed = new Set<string>();
  const tokens = new Map<string, string | undefined>();
  const out: FormSection[] = [];

  for (const g of d.groups) {
    // A molecule OWNS its whole group, so it may claim fields the form hides by
    // default (`metadata`, json records). A plain group still only sees `visible`.
    const lookup = g.component ? allByName : byName;
    const metas: FieldMeta[] = [];
    const rows: FieldRow[] = [];

    for (const item of g.fields) {
      const entries = (Array.isArray(item) ? item : [item]) as readonly FieldGroupField[];
      const rowMetas: FieldMeta[] = [];
      for (const entry of entries) {
        const fieldName = typeof entry === "string" ? entry : entry.name;
        // A field the caller lacks the permission to read is dropped from the
        // section entirely — grid AND molecule: the service redacts it to null,
        // so an input would collect a value the server refuses and a row would
        // show a null nobody can explain. Checked before the lookup so a
        // molecule (which reads `allMetas`, not `visible`) is gated the same.
        if (!callerCanRead(d, fieldName)) continue;
        const token = typeof entry === "string" ? undefined : entry.input;
        const meta = lookup.get(fieldName);
        if (!meta || placed.has(fieldName)) continue; // skip filtered/dupe fields
        placed.add(fieldName);
        tokens.set(fieldName, token);
        metas.push(meta);
        // The grid never renders what a molecule was allowed to claim.
        if (!g.component || visibleNames.has(fieldName)) rowMetas.push(meta);
      }
      // A row whose fields were all filtered out leaves no gap behind it: the
      // next field moves up rather than a blank row being drawn.
      if (rowMetas.length) rows.push(...toRows(rowMetas));
    }

    if (!metas.length) continue;
    // Identity over the group's own fields, then the authored overrides — so a
    // molecule finds `amount` whether the entity calls it `amount` or `amount_total`.
    // A slot a gated field would fill is dropped: molecules render from `bind`
    // alone (a phone input needs no meta), so an authored entry naming a field
    // the caller cannot read must not sneak it back in.
    const bind = { ...Object.fromEntries(metas.map((m) => [m.name, m.name])), ...g.bind };
    for (const [slot, field] of Object.entries(bind)) {
      if (!callerCanRead(d, field)) delete bind[slot];
    }
    out.push({
      n: String(out.length + 1).padStart(2, "0"),
      title: g.title,
      description: g.description,
      metas,
      rows,
      component: g.component,
      bind,
    });
  }

  const leftover = visible.filter((m) => !placed.has(m.name) && callerCanRead(d, m.name));
  if (leftover.length)
    out.push({
      n: String(out.length + 1).padStart(2, "0"),
      title: t("form.section.other"),
      metas: leftover,
      rows: leftover.map((m) => ({ metas: [m] })),
      bind: {},
    });

  return { groups: out, tokens };
}
