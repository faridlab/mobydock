import { Checkbox } from "@mantine/core";
import type { ColumnDef } from "@tanstack/react-table";
import type { ReactNode } from "react";
import { EditableCell } from "@/components/datatable/EditableCell";
import { RowActionsMenu } from "@/components/datatable/RowActionsMenu";
import type { DeskTone } from "@/components/desk";
import { isStateField, stateWord } from "@/components/desk/StateWord";
import { AuthedImage } from "@/components/form/AuthedImage";
import { YesNo } from "@/components/primitives";
import { camelToSnake } from "@/lib/casing";
import { isMoneyField } from "@/lib/currency";
import {
  formatCurrency,
  formatDate,
  formatDateTime,
  formatNumber,
  isLabelNumberField,
} from "@/lib/format";
import { t } from "@/lib/i18n/core";
import { percentScaleOf } from "@/lib/percent";
import { isImageField } from "./adaptInput";
import { columnFilterable, columnSortable } from "./columnFilters";
import { cellEditableFieldsOf, editModeOf, editorOf } from "./editability";
import {
  columnHeader,
  givenFieldLabel,
  type ResourceRef,
  resourceNameOf,
  valueWord,
} from "./fieldLabels";
import { callerCanRead } from "./fieldPermissions";
import { applyFormat } from "./formatTokens";
import { columnFields, deriveFields } from "./introspect";
import type { AnyResourceDescriptor, CellFormat, FieldMeta } from "./types";

/** Badge colours for the desk tones, so an enum reads the same everywhere. */
const _TONE_COLOR: Record<DeskTone, string> = {
  good: "teal",
  accent: "blue",
  warn: "yellow",
  crit: "red",
  neutral: "gray",
};

export interface RowHandlers<T> {
  onView?: (row: T) => void;
  onEdit?: (row: T) => void;
  /** open a create form prefilled from this row. */
  onDuplicate?: (row: T) => void;
  /** a tree row: open a create form with this row as the parent. */
  onAddChild?: (row: T) => void;
  /** the words of that item, when the resource has its own ("Add subcategory"). */
  addChildLabel?: string;
  onDelete?: (row: T) => void;
  /** trash view: restore a soft-deleted row. */
  onRestore?: (row: T) => void;
  /** trash view: permanently delete a row. */
  onPermanentDelete?: (row: T) => void;
  /**
   * A quick look at the row beside the list, for a list whose row opens a screen of its own: drawn as a
   * small button before the menu, not inside it.
   */
  onPeek?: (row: T) => void;
}

/** Records behind the FKs of includes the service cannot expand, resolved by
 *  the list that owns the rows (`useRefLookups`): fk field → id → record. */
export type IncludeLookups = ReadonlyMap<string, ReadonlyMap<string, Record<string, unknown>>>;

export interface BuildColumnsOptions {
  /** prepend a checkbox selection column (header select-all + per-row). */
  withSelection?: boolean;
  /** Render every cell as a reading, never an in-place editor — for a list
   *  that is for looking things up, where the record screen does the editing. */
  readOnly?: boolean;
  /** The client-resolved include records for the rows on screen. A column def
   *  cannot fetch for itself, so the list that owns the rows hands the resolved
   *  records in; absent, a client-resolved include shows the raw id. */
  lookups?: IncludeLookups;
}

/**
 * The checkbox selection column, shared by every list that offers bulk actions.
 *
 * `enableRowSelection` on the table only turns the FEATURE on — TanStack renders
 * no checkbox of its own — so a list without this column has selection state
 * that nothing on screen can ever set. Hand-built column arrays must prepend it
 * explicitly; `buildColumns({ withSelection: true })` does it for schema-driven
 * ones.
 *
 * The `__select` id is load-bearing: CSV export filters it out by that exact id
 * (DataTableToolbar), and `enableHiding: false` keeps it out of the "Manage
 * columns" menu, where hiding it would strand the same unreachable state.
 */
export function selectionColumn<T>(): ColumnDef<T, unknown> {
  return {
    id: "__select",
    enableSorting: false,
    enableColumnFilter: false,
    enableHiding: false,
    size: 36,
    header: ({ table }) => (
      <Checkbox
        aria-label={t("list.select.all")}
        checked={table.getIsAllPageRowsSelected()}
        indeterminate={table.getIsSomePageRowsSelected() && !table.getIsAllPageRowsSelected()}
        onChange={(e) => table.toggleAllPageRowsSelected(e.currentTarget.checked)}
      />
    ),
    cell: ({ row }) => (
      <Checkbox
        aria-label={t("list.select.row")}
        checked={row.getIsSelected()}
        disabled={!row.getCanSelect()}
        onChange={row.getToggleSelectedHandler()}
      />
    ),
  };
}

/** Default read-only presenter for a cell, by field kind (an override takes
 *  precedence). Exported so the inline editor (EditableCell) renders the exact
 *  same view when not editing. An explicit `format` (token or `(value,row)` fn)
 *  wins over the name/kind heuristic and is applied even for empty values, so a
 *  computed formatter (e.g. a full-name from other fields) still renders. */
export function defaultCell(
  meta: FieldMeta,
  value: unknown,
  row?: Record<string, unknown>,
  format?: CellFormat,
  resource?: ResourceRef,
): ReactNode {
  if (format !== undefined) return applyFormat(format, value, row ?? {});
  if (value === null || value === undefined || value === "")
    return <span style={{ opacity: 0.4 }}>—</span>;
  // Image fields store a relative bucket key (or a URL); show a small authed thumbnail
  // instead of the raw string. AuthedImage resolves /cdn keys with the bearer token.
  if (isImageField(meta.name))
    return <AuthedImage src={String(value)} alt="" w={28} h={28} radius="sm" fit="cover" />;
  switch (meta.kind) {
    case "boolean":
      // A yes or a no, in words: not every flag is "active" ("everyone can
      // see it", "carries forward").
      return <YesNo value={Boolean(value)} />;
    case "enum":
      // A state a record moves through reads as a dot in its tone and a word;
      // any other enum (a kind, a category) as the word alone. Never a pill on
      // every row.
      return isStateField(meta.name)
        ? stateWord(value, valueWord(resource, meta.name, value), resourceNameOf(resource))
        : valueWord(resource, meta.name, value);
    case "date":
      // A timestamp keeps its time: "30 Sep 2026" alone hides when a period
      // started and ended. A plain date stays a date.
      return meta.dateOnly === false ? formatDateTime(String(value)) : formatDate(String(value));
    case "number":
      // Not `String(value)`: a decimal arrives from the wire as a string carrying
      // its full stored precision, and printing that verbatim puts "15500.0000000000"
      // where a rate belongs. Reading it as the number it is drops the padding and
      // groups the digits the same way the list already does.
      if (isLabelNumberField(meta.name)) return String(value);
      // A rate kept in basis points reads as the percent it is: 1250 is "12,5%".
      if (percentScaleOf(meta.name) === "bps") return applyFormat("bps", value, row ?? {});
      return isMoneyField(meta.name) ? formatCurrency(Number(value)) : formatNumber(Number(value));
    default:
      return String(value);
  }
}

/**
 * Build ColumnDef[] from the GENERATE schema + descriptor overrides + an actions column.
 * A resource with no overrides still yields a sensible table.
 */
export function buildColumns<T extends Record<string, unknown>>(
  d: AnyResourceDescriptor,
  handlers: RowHandlers<T>,
  opts?: BuildColumnsOptions,
): ColumnDef<T, unknown>[] {
  // `columnFields` drops kinds that make poor default columns (uuid/json/text/
  // relation — e.g. a `z.string().max(255)` "name" classifies as `text`). But a
  // field the entity explicitly curates into its list/edit set is a deliberate
  // choice that must win over the heuristic, so add those back.
  const allFields = deriveFields(d.schema.entity ?? d.schema.update);
  // A field a resource declares an EDITOR for is meant to be reachable, even when
  // its kind (json, long text) is a poor default column — it arrives hidden and
  // the user turns it on from "Manage columns".
  const curated = new Set<string>([
    ...(d.listFields ?? []),
    ...(d.editableFields ?? []),
    ...Object.keys(d.editors ?? {}),
  ]);
  const defaultCols = new Set(columnFields(allFields).map((f) => f.name));
  const metas = allFields.filter((f) => defaultCols.has(f.name) || curated.has(f.name));

  // Honor the order the entity declares its columns in `*ListSchema`: those fields
  // lead, in listed order; everything else trails in schema order (stable sort).
  const listOrder = d.listFields ?? [];
  const rank = (name: string) => {
    const i = listOrder.indexOf(name);
    return i === -1 ? Number.MAX_SAFE_INTEGER : i;
  };
  metas.sort((a, b) => rank(a.name) - rank(b.name));
  const overrides = new Map((d.columns ?? []).map((c) => [c.field, c]));
  const idField = d.idField ?? "id";
  // Which cells edit in place: the policy in ./editability.ts (every patchable field, or only the ones the
  // resource names in `cellFields` when the webapp asks for named cells with `setListEditing("named")`).
  const editable = opts?.readOnly ? new Set<string>() : cellEditableFieldsOf(d);
  const rowId = (row: T) => String((row as Record<string, unknown>)[idField]);
  const formats = d.formats ?? {};

  // Reference (?include=) columns — show the expanded relation's label instead
  // of the raw FK uuid. The relation object is hydrated server-side via
  // `?include=<name>` (see useResourceList) for the relations the service
  // declares; the others are resolved in the webapp — the list that owns the
  // rows reads the target records by id (`opts.lookups`, see useRefLookups) —
  // and read as a dash when that read is refused (a reader without the target
  // resource's permission) or finds nothing.
  // Filtering targets the FK column (`inc.fk`), with options fetched from the
  // referenced resource's endpoint; the list page maps this column id →
  // `inc.fk` for the wire (see ResourceListPage).
  // We place each label column right after its FK's schema column (so a curated FK
  // and its resolved label sit adjacent, in `listFields` order); includes whose FK
  // isn't a rendered column trail at the end.
  type Inc = NonNullable<typeof d.includes>[number];
  const includeColumn = (inc: Inc): ColumnDef<T, unknown> => ({
    id: inc.name,
    // A word given for the key (`customer_id`) wins over one for what it points at (`customer`).
    header: givenFieldLabel(d, inc.fk) ?? columnHeader(d, inc.name),
    // Expose the FK as the accessor: TanStack's getCanFilter() suppresses the
    // filter UI on accessor-less display columns, so without this the relation
    // filter never renders. The label still comes from the custom cell below.
    accessorFn: (row) => (row as Record<string, unknown>)[inc.fk],
    enableSorting: false,
    enableColumnFilter: true,
    meta: {
      fieldMeta: {
        kind: "relation",
        field: inc.fk,
        relation: { resource: inc.resource, labelField: inc.label },
      },
    },
    cell: ({ row }) => {
      const rec = row.original as Record<string, unknown>;
      const fk = rec[inc.fk];
      // A hydrated include keeps the service's camelCase keys (it skips the
      // casing bridge); a record read through the repository went over the
      // bridge and carries snake_case — read both so either source labels.
      const obj = rec[inc.name] as Record<string, unknown> | null | undefined;
      const looked = opts?.lookups?.get(inc.fk)?.get(fk == null ? "" : String(fk));
      const label = obj?.[inc.label] ?? looked?.[camelToSnake(inc.label)] ?? looked?.[inc.label];
      // No name to show reads as a dash: a fragment of a uuid tells a reader nothing more.
      const presenter =
        label != null && label !== "" ? String(label) : <span style={{ opacity: 0.4 }}>—</span>;
      // Editing a relation targets the FK column; the dropdown lists related
      // records, and on commit the row refetches so the label re-hydrates.
      const editor = editorOf(d, inc.fk);
      if (!editable.has(inc.fk)) return presenter;
      return (
        <EditableCell
          descriptor={d}
          field={inc.fk}
          kind="relation"
          rowId={rowId(row.original)}
          value={(row.original as Record<string, unknown>)[inc.fk]}
          presenter={presenter}
          relation={{ resource: inc.resource, labelField: inc.label }}
          mode={editModeOf("relation", editor, inc.fk)}
          editor={editor}
          row={row.original as Record<string, unknown>}
        />
      );
    },
  });
  const includesByFk = new Map((d.includes ?? []).map((inc) => [inc.fk, inc]));
  const emittedIncludes = new Set<string>();

  const cols: ColumnDef<T, unknown>[] = [];

  if (opts?.withSelection) cols.push(selectionColumn<T>());

  for (const meta of metas) {
    const o = overrides.get(meta.name);
    if (o?.hidden) continue;
    // A field the caller lacks the permission to read is OMITTED, not hidden by
    // default: the service redacts its value to null, so a column would show a
    // lie, and "Manage columns" must not offer to bring the lie back. This also
    // covers a gated FK: its resolved include column reads the same null.
    if (!callerCanRead(d, meta.name)) continue;

    // If this field is an include's FK, render the resolved relation label in its
    // place — the raw uuid isn't human-useful — and keep the list order intact.
    const inc = includesByFk.get(meta.name);
    if (inc) {
      cols.push(includeColumn(inc));
      emittedIncludes.add(inc.name);
      continue;
    }

    const filterable = columnFilterable(d, meta.name, meta.kind);
    const editor = editorOf(d, meta.name);
    const editMode = editModeOf(meta.kind, editor, meta.name);
    const isEditable = !o?.cell && editable.has(meta.name) && editMode !== undefined;
    // An explicit `formats` entry reshapes this cell's display (overriding the
    // name/kind heuristic); it's also the read-only presenter while editing.
    const fmt = formats[meta.name];
    // A control a phone row keeps in reach: one the resource names, or a yes/no field switched in its cell.
    const control =
      Boolean(o?.control) ||
      (isEditable && meta.kind === "boolean" && !editor && editMode === "inline");
    cols.push({
      accessorKey: meta.name,
      header: o?.header ?? columnHeader(d, meta.name),
      enableSorting: columnSortable(d, meta.name, meta.kind),
      enableColumnFilter: filterable,
      meta:
        filterable || control || o?.phone
          ? {
              ...(filterable
                ? {
                    fieldMeta: {
                      kind: meta.kind,
                      enumValues: meta.enumValues,
                      field: meta.name,
                      resource: d.name,
                    },
                  }
                : {}),
              ...(control ? { control: true } : {}),
              ...(o?.phone ? { phone: true } : {}),
            }
          : undefined,
      cell: ({ row, getValue }) => {
        if (o?.cell) return o.cell(row.original);
        const v = getValue();
        if (!isEditable) return defaultCell(meta, v, row.original, fmt, d);
        // A row this field cannot change in its cell shows the value read-only, the reason as its title.
        const why = editor?.locked?.(row.original as never);
        if (why)
          return (
            <span title={why} data-locked-cell>
              {defaultCell(meta, v, row.original, fmt, d)}
            </span>
          );
        return (
          <EditableCell
            descriptor={d}
            field={meta.name}
            kind={meta.kind}
            rowId={rowId(row.original)}
            value={v}
            presenter={defaultCell(meta, v, row.original, fmt, d)}
            enumValues={meta.enumValues}
            mode={editMode}
            editor={editor}
            meta={meta}
            row={row.original as Record<string, unknown>}
          />
        );
      },
    });
  }

  // Override columns that add non-schema fields (e.g. a resolved relation).
  for (const o of d.columns ?? []) {
    if (overrides.has(o.field) && metas.some((m) => m.name === o.field)) continue;
    if (o.hidden) continue;
    // An override with no cell of its own on a `formats` key only tunes that column (`virtualFormats`).
    if (!o.cell && formats[o.field] !== undefined) continue;
    cols.push({
      id: o.field,
      header: o.header ?? columnHeader(d, o.field),
      enableSorting: o.sortable ?? false,
      enableColumnFilter: false,
      ...(o.control || o.phone
        ? { meta: { ...(o.control ? { control: true } : {}), ...(o.phone ? { phone: true } : {}) } }
        : {}),
      cell: ({ row }) => (o.cell ? o.cell(row.original) : null),
    });
  }

  // Trailing fallback: includes whose FK isn't a rendered column (not curated
  // into listFields/editableFields, e.g. a plain uuid) append here, in order.
  // A gated FK is left out here too, for the same reason as above.
  for (const inc of d.includes ?? []) {
    if (!emittedIncludes.has(inc.name) && callerCanRead(d, inc.fk)) cols.push(includeColumn(inc));
  }

  // Virtual computed columns: a `formats` key that isn't already a column id is a
  // display-only column derived from the whole row (no sort/filter, no listFields
  // anchor) — e.g. `full_name: (_, row) => `${row.first_name} ${row.last_name}``.
  // These trail the real columns, in declaration order. We skip any key that
  // collides with an existing column id — a schema field, an include name, or an
  // override field — so a virtual column never produces a duplicate TanStack id.
  const reservedIds = new Set<string>(allFields.map((f) => f.name));
  for (const inc of d.includes ?? []) reservedIds.add(inc.name);
  for (const o of d.columns ?? []) if (o.cell) reservedIds.add(o.field);
  for (const [key, spec] of Object.entries(formats)) {
    if (reservedIds.has(key)) continue;
    const tune = d.columns?.find((o) => o.field === key && !o.hidden);
    if (d.columns?.some((o) => o.field === key && o.hidden)) continue;
    cols.push({
      id: key,
      header: tune?.header ?? columnHeader(d, key),
      enableSorting: false,
      enableColumnFilter: false,
      ...(tune?.control || tune?.phone
        ? {
            meta: {
              ...(tune.control ? { control: true } : {}),
              ...(tune.phone ? { phone: true } : {}),
            },
          }
        : {}),
      cell: ({ row }) => applyFormat(spec, undefined, row.original as Record<string, unknown>),
    });
  }

  cols.push({
    id: "__actions",
    header: "",
    enableSorting: false,
    enableColumnFilter: false,
    enableHiding: false,
    cell: ({ row }) => (
      <RowActionsMenu row={row.original} handlers={handlers} permissions={d.permissions} />
    ),
  });

  return cols;
}

/**
 * The resource's own columns: each `formats` key that names no schema field, include or hand-rendered column, in
 * the order the resource wrote them, with how it reads a row. A column override with no `cell` of its own on such
 * a key does not take its place: it tunes the column (its width, its place on a phone row); one marked `hidden`
 * leaves the column out.
 */
export function virtualFormats(d: AnyResourceDescriptor): [string, CellFormat][] {
  const reserved = new Set<string>(
    deriveFields(d.schema.entity ?? d.schema.update).map((f) => f.name),
  );
  for (const inc of d.includes ?? []) reserved.add(inc.name);
  for (const o of d.columns ?? []) if (o.cell || o.hidden) reserved.add(o.field);
  return Object.entries(d.formats ?? {}).filter(([key]) => !reserved.has(key)) as [
    string,
    CellFormat,
  ][];
}
