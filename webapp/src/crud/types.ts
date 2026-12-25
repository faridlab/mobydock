import type { ComponentType, ReactNode } from "react";
import type { Control } from "react-hook-form";
import type { ZodTypeAny } from "zod";
import type { Permission } from "@/auth/rbac";
import type { VerbField } from "@/components/verb/VerbFields";
import type { CrudRepository } from "@/generated/shared/crud/CrudRepository";
import type { CrudService } from "@/generated/shared/crud/CrudService";
import type { Locale } from "@/lib/i18n/core";
import type { ReorderSpec } from "./reorder";

/**
 * Generic CRUD type engine (inspired by sugar-react), but its "model" comes
 * from the GENERATE contract: Zod schema + repository port. The per-resource
 * descriptor is fairly thin — most fields/columns/validation are derived from the schema.
 */

/** Field classification from Zod schema introspection. */
export type FieldKind =
  | "string"
  | "text"
  | "number"
  | "boolean"
  | "enum"
  | "date"
  | "uuid"
  | "relation"
  | "json";

export interface FieldMeta {
  name: string;
  kind: FieldKind;
  required: boolean;
  enumValues?: string[];
  /** for a relation (a field named `*_id`). */
  relationField?: string;
  /**
   * A `date` kind that is a DATE, not a datetime — `z.string().date()` rather
   * than `z.string().datetime()`.
   *
   * The two collapse into one kind because they are edited alike, but they are
   * not submitted alike: a date-only column accepts `YYYY-MM-DD` and rejects a
   * timestamp. The distinction used to be recovered from the field's name (an
   * `_at` suffix), which is right for most fields and wrong for the many called
   * `check_in`, `date_begin` or `due_date`. The schema states it outright, so it
   * is carried rather than guessed; absent means the name heuristic still
   * decides (a bare `z.date()` says nothing either way).
   */
  dateOnly?: boolean;
  /**
   * A `number` kind the service keeps as an exact decimal (decimal, money,
   * percentage). Typed and shown as a number; its schema hands the value on as
   * the decimal string the service reads, so nothing written has to pass
   * through a float. Absent for a plain number.
   */
  decimal?: boolean;
  /** Value from the schema's `.default(...)`, if any — used to seed the form so
   *  a defaulted field (e.g. `sort_order` → 0) submits its real typed default
   *  instead of an empty string. */
  defaultValue?: unknown;
  /** The field's own explanation, from the schema's `.describe(...)` — what this
   *  field is FOR, written where the field is defined. Rendered beside the field
   *  by `fieldHint`, which drops the ones that only restate the label. */
  description?: string;
  /** A number's upper bound, as the schema's own check states it; absent when
   *  the schema states none. An input never assumes a range the schema lacks. */
  max?: number;
}

/** Props received by input components (default & custom) in the generic form. */
export interface CrudFieldInputProps {
  // biome-ignore lint/suspicious/noExplicitAny: form values shape varies per resource
  control: Control<any>;
  name: string;
  label: string;
  meta: FieldMeta;
  disabled?: boolean;
  /** options for enum/select; relations populate this asynchronously. */
  options?: { value: string; label: string }[];
  relation?: RelationConfig;
  /** The resource the field is on, so its labels and choices read in the resource's own words. */
  resource?: string;
}

/**
 * Props received by a composite section component ("molecule") — one that owns a
 * whole `FieldGroup` rather than a single field (see `FieldGroup.component`).
 *
 * A molecule resolves its inputs through `bind`, never by hard-coding field names:
 * the same date-range component serves `date_start`/`date_end` and `valid_from`/
 * `valid_to`. Slots it cannot resolve are absent from `bind` — render only what is
 * bound, so a partially-bound group degrades instead of showing empty inputs.
 */
export interface CrudMoleculeProps {
  // biome-ignore lint/suspicious/noExplicitAny: form values shape varies per resource
  control: Control<any>;
  /** logical slot → real field name (identity over the group's fields by default). */
  bind: Record<string, string>;
  /** schema metadata for the group's fields, in the order the group declared them. */
  fields: FieldMeta[];
  /** the same metas keyed by field name, for slot lookups. */
  metas: Record<string, FieldMeta>;
  /** the entity being rendered — a molecule needs it to resolve a FK's target
   *  resource (`relationTargetOf`) the same way the form engine does. */
  descriptor: AnyResourceDescriptor;
  disabled?: boolean;
  /**
   * On a record screen, where each value is saved on its own as it is changed, a molecule that edits (see
   * `editsInline` in `moleculeTokens.tsx`) is given this: call it with the names of the fields it just set,
   * and the engine checks them against the schema and writes them together, once. Absent on a form that saves
   * as a whole, and on a screen that only reads.
   */
  commit?: (names: string[]) => Promise<void>;
}

export interface RelationConfig {
  /** key of another resource in the registry (the source of options). */
  resource: string;
  /** field shown as the option label. */
  labelField: string;
  /** Cascading reference: a sibling form field this one depends on. While
   *  `dependsOn` is empty the field is disabled; once it has a value, this field's
   *  options are filtered by it (`<dependsOn>[eq]=<value>`, so the parent field
   *  name must match the child resource's FK column). Changing the parent clears
   *  this field (and anything that transitively depends on it). */
  dependsOn?: string;
}

/** A LIST-cell display formatter: a string TOKEN (resolved by `formatTokens`,
 *  e.g. "currency" | "percent" | "datetime") or a `(value, row) => ReactNode`
 *  function. Authored per field in the resource's `formats` config
 *  (`src/resources/<name>/index.ts`) or a Tier-2 override. */
export type CellFormat<T = Record<string, unknown>> =
  | string
  | ((value: unknown, row: T) => ReactNode);

export interface ColumnOverride<T> {
  field: string;
  header?: string;
  cell?: (row: T) => ReactNode;
  hidden?: boolean;
  sortable?: boolean;
  /** override the kind-derived filterable default. */
  filterable?: boolean;
  /** present in the table but hidden until toggled on via "Manage columns". */
  defaultHidden?: boolean;
  /**
   * Where the cell's words sit: `start` or `end`. Absent: amounts at the end, everything else at the start. For a
   * column whose field is an amount but whose cell says more than it (a discount drawn as "Diskon 12%").
   */
  align?: "start" | "end";
  /**
   * The width the column needs, in pixels, for a cell the resource draws itself (a switch needs less than its
   * field's kind suggests). The list fits its columns by these widths. Absent: estimated from the field's kind.
   */
  width?: number;
  /**
   * The cell is a control the row must keep in reach (a switch the resource draws, a link to another record): a
   * phone row, which otherwise shows only the two values that matter most, draws it on a line of its own under
   * them, with its header, on every row. A yes/no field switched in its cell is one already. Absent: the cell is a
   * value like any other.
   */
  control?: boolean;
  /**
   * A phone row shows this value on every row, after the two that matter most, where its priority would leave it
   * off (a product's stock beside its prices). Absent: the phone row picks its values by priority alone.
   */
  phone?: boolean;
}

/** A reference (FK) relation shown as a label column instead of the raw uuid.
 *  E.g. provider_services → `{ name: "provider", fk: "provider_id",
 *  resource: "provider", label: "business_name" }`.
 *
 *  WHO expands it is decided by the schema, not the entry: a relation the
 *  resource's module declares (the generated `includableRelations`) is hydrated
 *  by the service via `?include=`; any other is resolved in the webapp, its
 *  target records read by id from the target resource's own route (see
 *  `relations.ts` — `serviceIncludes` / `clientIncludes`). The label of a
 *  service-hydrated object is camelCase (it skips the casing bridge); a
 *  client-read record is snake_case, and the engine accepts both. */
export interface IncludeConfig {
  /** Relation name returned by the API (`?include=<name>`); also the column id. */
  name: string;
  /** Local FK field (snake_case) — informational. */
  fk: string;
  /** Target resource route key (for linking to its detail). */
  resource: string;
  /** Field of the included object shown as the label. */
  label: string;
}

/** One sort key, encoded on the wire as `field[orderby]=dir` (see docs/search.md §3). */
export interface SortSpec {
  field: string;
  dir: "asc" | "desc";
}

/**
 * One column filter, encoded on the wire as `field[op]=value` (docs/search.md §1).
 * `op` MUST be an exact backbone keyword (eq, ne, contain, between, in, …) — unknown
 * operators are silently dropped by the parser.
 */
export interface FilterSpec {
  field: string;
  op: string;
  value: string;
}

/** Metadata carried on each column (via TanStack `columnDef.meta.fieldMeta`) so the
 *  per-column filter editor knows which input to render. */
export interface ColumnFilterMeta {
  kind: FieldKind;
  enumValues?: string[];
  field: string;
  /** The resource the column belongs to, so an enum filter offers the resource's own words. */
  resource?: string;
  /** For a `relation` column: the editor fetches its options from this resource's
   *  endpoint and filters the FK (`field`) by the chosen record id(s). */
  relation?: { resource: string; labelField: string };
}

/** The value stored in a column's TanStack filter state by the filter editor. */
export interface ColumnFilterValue {
  op: string;
  value: string;
}

export interface FieldOverride {
  field: string;
  label?: string;
  hidden?: boolean;
  /**
   * replace this field's input component (a customization escape hatch). A `json` field, which forms leave out
   * since no generic input can edit one, is drawn when it names an input here (a list of choices, a picker).
   */
  input?: ComponentType<CrudFieldInputProps>;
  /**
   * Draw the field only while this answers true for the form's values (a unit only for a number, choices only
   * for a choice type). A field it hides is not sent. Absent: always drawn.
   */
  when?: (values: Record<string, unknown>) => boolean;
  /** One line under the field saying what it is for (a message key or plain text). Absent: the schema's. */
  hint?: string;
  options?: { value: string; label: string }[];
  relation?: RelationConfig;
  /**
   * How wide the field's input is drawn in a form, in pixels, for a short value (a position, a code) that reads
   * oddly across a whole column. Absent: the column's width. A phone always draws the full width.
   */
  width?: number;
  /**
   * In a `label-left` form, the field's name above its input and the input across the whole card, for a value that
   * needs the room (long text with its toolbar, a list of rows). Absent: the name beside the input.
   */
  stacked?: boolean;
}

/**
 * Props received by a CUSTOM inline-cell editor — the escape hatch for a field
 * whose editing is not a text box, a select or a date.
 *
 * The component owns the whole interaction and reports back through `commit`
 * (which PATCHes that one field and closes the editor) or `cancel` (which
 * abandons the edit). It receives the row so an editor can read siblings — a
 * price editor that needs the currency, a quantity editor that needs the unit —
 * and the descriptor so it can reach the resource's schema without importing it.
 */
export interface CustomCellEditorProps<T = Record<string, unknown>> {
  /** the cell's current value, as the row holds it. */
  value: unknown;
  /** what the editor holds now: the value until the person changes it. Also on `useCellEditor()`. */
  draft: unknown;
  /** change what the editor holds without saving it yet. */
  setDraft: (next: unknown) => void;
  /** save this value (or, with no argument, the draft) for the field and close. */
  commit: (next?: unknown) => void;
  /** abandon the edit and go back to the read-only cell. */
  cancel: () => void;
  /** what the last save attempt was refused for, shown under the field; null when nothing is wrong. */
  error: string | null;
  /** true while a save is in flight — the editor must not accept another commit. */
  pending: boolean;
  /** the snake_case field being edited (for a relation, its FK). */
  field: string;
  meta: FieldMeta;
  row: T;
  descriptor: ResourceDescriptor<T>;
  /** the same as `pending`, kept for editors written before it. */
  disabled: boolean;
}

/**
 * How one field is edited from the LIST.
 *
 * Nothing here is required: the engine already picks an editor per kind. Declare
 * an entry only to change that — to move a field into a dialog, to pin a
 * specialized form input, or to take the interaction over entirely.
 *
 * - `mode` — `"inline"` edits in the cell, `"dialog"` opens a modal over the row.
 *   Absent → the kind decides (see `src/crud/editability.ts`).
 * - `input` — an `inputTokens` token, honoured by the DIALOG (which renders real
 *   form inputs). The in-row editors are per-kind and ignore it.
 * - `component` — a custom editor, rendered in the cell or inside the dialog
 *   depending on `mode`. Wins over `input`.
 */
export interface CellEditor<T = Record<string, unknown>> {
  mode?: "inline" | "dialog";
  input?: string;
  component?: ComponentType<CustomCellEditorProps<T>>;
  /**
   * How a number field stores its percent: `"fraction"` (0.125), `"percent"` (12.5) or `"bps"` (1250). With it
   * the cell edits the field as a percent. A `*_bps` field is read as basis points without saying so.
   */
  percent?: "fraction" | "percent" | "bps";
  /**
   * Why this row's value cannot be changed in its cell, in words, or nothing when it can: a price kept on each of
   * a product's variants rather than on the product, an amount fixed once a document is posted. A locked cell shows
   * its value read-only with the reason as its title, and the phone's edit sheet leaves the field out for that row.
   */
  locked?: (row: T) => string | undefined;
}

/** A `CellEditor`, or just an input token as shorthand for `{ input: token }`. */
export type CellEditorSpec<T = Record<string, unknown>> = string | CellEditor<T>;

/** One field inside a form group: a bare field name, or a name with a pinned
 *  input chosen by string TOKEN (resolved to a component by `src/crud/inputTokens.ts`).
 *  A token (not a component) is used so this config can live in a generated schema's
 *  CUSTOM block without importing React — keeping `src/generated/**` pure. */
export type FieldGroupField =
  | string
  | {
      name: string;
      input?: string;
      /** Cascading reference: the sibling field whose value filters/enables this
       *  one (see `RelationConfig.dependsOn`). Only meaningful for FK fields. */
      dependsOn?: string;
    };

/**
 * One entry in a group's `fields`: a single field, or an array of fields that
 * share one row.
 *
 * A form is filled top to bottom, and every field placed beside another is one
 * the eye has to come back for, so a single column is the default and a row is
 * the exception — worth it only where two fields carry one piece of information
 * together (a country's ISO code and its dialling prefix; a start date and its
 * end). Two is the ceiling: a third turns the column back into a grid.
 */
export type FieldGroupItem = FieldGroupField | readonly FieldGroupField[];

/** One titled form section (rendered as a Mantine `<Fieldset>`). Authored as a
 *  pure-data `<entity>FieldGroups` export in the generated schema's CUSTOM block. */
export interface FieldGroup {
  title: string;
  /** optional subtitle under the legend. */
  description?: string;
  /** ordered field names; bare string, or `{ name, input: token }` to pin a component. */
  fields: FieldGroupItem[];
  /** Render this whole section with ONE composite component ("molecule") instead of
   *  field-by-field, resolved by string TOKEN via `src/crud/moleculeTokens.tsx` (a
   *  token, not a component, so this config stays pure data). Absent → the normal
   *  per-field grid. A molecule OWNS its fields, so it may claim fields the form
   *  hides by default (`metadata`, `id`, json records). */
  component?: string;
  /** Map the molecule's logical slots to real field names, for entities that spell
   *  the same concept differently (`date_start`/`date_end` vs `valid_from`/`valid_to`).
   *  Defaults to an identity map over `fields`; an entry here overrides or adds to it. */
  bind?: Record<string, string>;
}

export interface DetailTab<T> {
  label: string;
  /** tab = list of a related sub-resource, filtered by foreignKey = parent id. */
  resource?: string;
  foreignKey?: string;
  /** or a fully custom component. */
  component?: ComponentType<{ item: T }>;
}

/**
 * The permission each action on a resource needs. An action with none is open to everyone who reaches the
 * screen; the server stays the authority either way.
 *
 * `write` is the one permission older configs name for every change: it stands in for `create`, `update` and
 * `restore` when those are not named. `purge` is the permanent delete from the trash; it falls back to `delete`.
 */
export interface ResourcePermissions {
  read?: Permission;
  create?: Permission;
  update?: Permission;
  delete?: Permission;
  restore?: Permission;
  purge?: Permission;
  /** Stands in for `create`, `update` and `restore` when those are not named. */
  write?: Permission;
}

export interface ResourceDescriptor<T = Record<string, unknown>> {
  /** route & registry key, e.g. "layanan". */
  name: string;
  label: { singular: string; plural: string };
  /** nav icon (optional). */
  icon?: ComponentType<{ size?: number | string }>;
  /** show in the sidebar nav (default: true). */
  nav?: boolean;
  // biome-ignore lint/suspicious/noExplicitAny: each resource has its own input/output types
  repository: () => CrudRepository<T, any, any, any, any>;
  /** The generated CRUD service (API-client port) — carries batch operations
   *  (bulkDelete / bulkPatch / bulkUpdate / …) the repository port doesn't. */
  // biome-ignore lint/suspicious/noExplicitAny: each resource has its own input/output types
  service?: () => CrudService<T, any, any, any, any>;
  /**
   * `filter` is the generated list-filter schema (`<entity>ListFilterSchema`): the fields the backend filters a list
   * on. A resource that names no `filters` is offered those (see `resolveFilters`).
   */
  schema: { create: ZodTypeAny; update: ZodTypeAny; entity?: ZodTypeAny; filter?: ZodTypeAny };
  idField?: keyof T & string;
  /** title field (breadcrumb/detail), e.g. "name". */
  labelField?: keyof T & string;
  /**
   * What the caller must hold to see and change this resource (`crud/permissions.ts`). Left out, the resource
   * takes the generated defaults (`<entity>:read`, `:create`, `:update`, `:delete`, `:restore`, `:purge`); a
   * config's own `permissions` replaces them whole, so an action it does not name is not gated.
   */
  permissions?: ResourcePermissions;

  // ── overrides (all optional; defaults are derived from the schema) ──
  columns?: ColumnOverride<T>[];
  /** Fields shown by default in the LIST (2–5). Every other column starts hidden
   *  (still toggleable via "Manage columns"). The DETAIL view always shows all
   *  fields, subject to server-side `@private` field security. Sourced from a
   *  `listSchema` (Zod `.pick`) in `src/resources/<name>/index.ts`; absent → all
   *  columns shown. */
  listFields?: (keyof T & string)[];
  /** An explicit WHITELIST of inline-editable fields, replacing the default
   *  policy entirely (`src/crud/editability.ts` — every field the update schema
   *  accepts is editable unless taken out). Rarely needed: prefer `readOnlyFields`
   *  to remove a few. For a relation, name the FK (e.g. `provider_id`). */
  editableFields?: (keyof T & string)[];
  /** Fields whose cells stay READ-ONLY, taken out of the default editable set —
   *  a value the record owns but a user must not retype (a posted total, a
   *  gateway's own reference, a status a workflow moves). Authored as a
   *  `readOnlyFields` export in `src/resources/<name>/index.ts`. */
  readOnlyFields?: (keyof T & string)[];
  /**
   * The fields whose LIST cells edit in place (a price, a stock count, a date, a position), narrowed from the
   * editable fields. Under `setListEditing("named")` only these cells edit; under the default `"all"` naming
   * them narrows the list the same way. The record page is not affected. Authored as a `cellFields` export.
   */
  cellFields?: readonly (keyof T & string)[];
  /** Per-field editing overrides: move a field into a dialog, pin a specialized
   *  form input for the dialog to render, or supply a custom editor component.
   *  Authored as an `editors` export in `src/resources/<name>/index.ts`. */
  editors?: Record<string, CellEditorSpec<T>>;
  /** Reference (FK) fields to expand via `?include=` and render as a label
   *  column instead of the raw uuid. Authored as an `includes` export in
   *  `src/resources/<name>/index.ts`. */
  includes?: IncludeConfig[];
  /** Relations the service's ?include= accepts (generated `IncludableRelations`). */
  includableRelations?: readonly string[];
  /** Fields a permission gates (generated `<entity>FieldPermissions`, keys
   *  normalized to the engine's snake_case field names): the service redacts
   *  each to `null` for a caller without the permission and refuses a write
   *  naming it, so every generic surface omits the field rather than offering
   *  an input or a column of nulls (see `src/crud/fieldPermissions.ts`). */
  fieldPermissions?: Record<string, string>;
  /** The entity name this resource was generated from (PascalCase). Its own
   *  identity in the schema, which is what a `relationTargets` entry names. */
  entity?: string;
  /** The generated module it came from — breaks the tie when two modules define
   *  an entity of the same name. */
  module?: string;
  /** field → the entity it points at, from the generated `<entity>RelationTargets`
   *  map: what the schema says a reference targets, for the many `*_id` fields
   *  whose name does not say (`reverses_id`, `matched_source_id`) and the
   *  reference fields that are not named `*_id` at all (`approved_by`). */
  relationTargets?: Record<string, string>;
  /** The fields a state machine moves, from the generated `<entity>StateFields`: only
   *  the machine's verbs change them, and the service refuses a generic write that does. */
  stateFields?: readonly string[];
  /** LIST-cell display formatting, keyed by field name. Value is a token string
   *  ("currency" | "percent" | "date" | "datetime" | "relative" | "number") or a
   *  `(value, row) => ReactNode` function. An explicit entry overrides the name/kind
   *  heuristic. A key that is NOT a schema field (and not an include name or column
   *  override id) becomes a virtual, display-only computed column (no sort/filter)
   *  rendered after the real columns. Authored as a `formats` export in
   *  `src/resources/<name>/index.ts`. */
  formats?: Record<string, CellFormat<T>>;
  /** Form sections (Mantine `<Fieldset>`) for the detail/create/edit screens.
   *  Authored as a `fieldGroups` export in `src/resources/<name>/index.ts`.
   *  Absent → fields render as today's flat 2-column grid. */
  groups?: FieldGroup[];
  fields?: FieldOverride[];
  /**
   * `false` for a resource whose service has no search: its list draws no search box (and no "/" shortcut), the
   * palette does not look into it and a record's neighbours list has no search field. Absent: searchable. Authored
   * as a `search` export. (An array of field names, which the engine derived once, is still accepted and unread.)
   */
  search?: (keyof T & string)[] | false;
  /** date column the list's date-range filter targets (default: "created_at"). */
  dateFilterField?: string;
  detail?: { tabs: DetailTab<T>[] };
  /** How a record of this resource is named on screen (`RecordIdentity`). */
  identity?: RecordIdentity<T>;
  /**
   * Field names in each language, `{ id: { price_amount: "Harga" } }`: list headers, filters, the record and
   * form labels read them. A field left out is worded from its name. Authored as a `fieldLabels` export.
   */
  fieldLabels?: Partial<Record<Locale, Record<string, string>>>;
  /**
   * Enum values in each language, by field: `{ id: { status: { pending_payment: "Menunggu pembayaran" } } }`.
   * Cells, filters, tabs, pills and the record read them. A value left out is worded by the general rule.
   * Authored as a `valueLabels` export.
   */
  valueLabels?: Partial<Record<Locale, Record<string, Record<string, string>>>>;
  /** The field whose value only the service's verbs move (`Lifecycle`). */
  lifecycle?: Lifecycle;
  /** What a person can do to one record, beyond reading it (`RecordAction`). */
  actions?: RecordAction<T>[];
  /**
   * What a person can do to the rows selected on the list, from the selection bar (`BulkAction`): a verb run once
   * for each row, or one call for all of them. Joined by the `actions` that opt in with `bulk: true`. The
   * generic edit and delete stay in the bar only where the service can batch them. A list with no bulk move at
   * all draws no selection column. Authored as a `bulkActions` export.
   */
  bulkActions?: BulkAction<T>[];
  /**
   * `false` hides the record page's History tab, its "Recent changes" in the pane beside it and the per-field
   * change marks, for a record with no audit worth reading (a log line, a join row). Absent: shown. Authored
   * as a `history` export.
   */
  history?: boolean;
  /**
   * The words of the list's "New …" button, a message key or plain text ("Add a product"); absent: "New {noun}".
   * The empty list's create button uses it too. Authored as a `createLabel` export.
   */
  createLabel?: string;
  /**
   * One line under the list's title saying what the records are for, a message key or plain text ("order sets the
   * place in the shop"); absent: none. Authored as a `blurb` export.
   */
  blurb?: string;
  /**
   * The line under the create form's title, a message key or plain text ("A new category shows in the shop once
   * saved"); absent: the skeleton's own. Authored as a `createSub` export.
   */
  createSub?: string;
  /**
   * List columns kept even when every row on the page leaves them empty, by column id (a field name). By default
   * a column that is empty on the whole page is left out (it is offered in the column picker, and a column the
   * person ticked there stays). Name the columns whose emptiness is itself the point, or that a person fills in
   * from the list.
   */
  keepEmpty?: readonly string[];
  /** Which generic writes the service accepts for this resource (`WritePolicy`). */
  writes?: WritePolicy;
  /**
   * The collections worth offering on a record, as child registry keys
   * (`"timeoff-request"`) or key and foreign key (`"employee-bank-account:employee_id"`),
   * in the order they should appear. Absent: every collection the schema
   * derives, in `childRelations.ts` order.
   */
  related?: readonly string[];
  /**
   * The sections of the context pane beside a record, in order: the generic
   * tokens (`approval`, `lifecycle`, `refs`, `children`, `history`) or a key of
   * `contextSections`. Absent: `approval`, `refs`, `children`, `history`.
   */
  context?: readonly string[];
  /** The field that hangs a record under another of its kind, when the schema's
   *  own `parent…_id` rule does not find it; `false` for none (`crud/tree.ts`). */
  tree?: string | false;
  /** Context sections this resource authors itself, keyed by the token `context` names. */
  contextSections?: Record<string, ComponentType<ContextSectionProps>>;
  /**
   * Tabs of the record screen this resource draws itself, after Overview and History and before the collections:
   * a history the service keeps for the record, a read of something that hangs off it that is not a resource of
   * its own. Offered only to a caller who holds the tab's `permission`. Authored as a `recordTabs` export.
   */
  recordTabs?: readonly RecordTab[];
  /** Rows that hang under each list row (a product's variants), drawn beneath it (`NestedRows`). */
  nested?: NestedRows;
  /**
   * A report on the collection (`/:app/:resource/report`), offered in the list's menu: a row of figures, a ranking,
   * the last months as columns and a link to the records that need a look. The resource reads its own numbers
   * (`ResourceReport.load`). Absent: no report.
   */
  report?: ResourceReport;
  /**
   * Fields a create form asks for beyond the entity's own, by name and check (a key that pictures picked before the
   * record exists are uploaded under). Drawn by the resource's own input (`fields[].input`, or `hidden` for one an
   * input sets), sent with the create only, and never part of the record, its list or its edit form.
   */
  createExtras?: Record<string, ZodTypeAny>;
  /**
   * The list's "Import" (when the build offers it, `setTransferPages({ import: true })`): the service takes the
   * import routes for this resource (`{resource}/import/template`, `/import/check`, `/import/apply`). Absent: no
   * import, since a service imports only what it was built to.
   */
  imports?: boolean;
  /**
   * The resource's own dialog for "Edit selected", in place of the generic one that sets one scalar field across the
   * selection through `PATCH {resource}/bulk`. For a change the generic dialog cannot make: a reference or a list of
   * them (a brand, several showcases), one that also reaches the rows' children, or a service whose batch route is
   * its own. Absent: the generic dialog.
   */
  bulkEdit?: ComponentType<BulkEditProps>;
  /**
   * The view the list opens in when the resource offers it ("Tree" for a hierarchy such as categories); the
   * person can still switch. Absent: the table.
   */
  defaultView?: "Table" | "Tree" | "Board";
  /**
   * The words at the end of a tree row (`TreeList`), read off the row and the number of records under it: what
   * the row holds in its owner's terms ("3 sub · 412 products"). Undefined for a row leaves the default words,
   * how many records hang under it. Absent: those words on every row that has some.
   */
  treeFacts?: (row: Record<string, unknown>, children: number) => string | undefined;
  /**
   * The words of a tree row's "Add child" menu item, in the resource's terms ("Add subcategory"): a message key
   * or plain text. The item opens the create form with the parent field already set to the row
   * (`?parent=<id>` on the create screen). Absent: "Add child".
   */
  addChildLabel?: string;
  /**
   * A calm line over the list of the resource's own, drawn above its tabs while the list (not its trash) is in
   * view: a suggestion the rows lead to, with the way to act on it ("13 categories may not belong here —
   * review"). It renders nothing when there is nothing to say. Absent: none.
   */
  notice?: ComponentType;
  /**
   * A short note after the list's count line (`setListLook({ countLine: true })`), worked out by the product's own
   * hook: "7 to process". It renders nothing when there is nothing to say. Absent: the count line alone.
   */
  countNote?: ComponentType;
  /**
   * The list page's heading where it differs from its menu entry: a sidebar's "Order list" under "Orders", with
   * the page headed "Orders". A message key or plain text. Absent: the menu's name, as everywhere else.
   */
  listTitle?: string;
  /**
   * Where the way into the trash sits when the list's options are in its header (`setListLook({ listMenu:
   * "header" })`): `header`, a button of its own beside them (the default), or `menu`, an item of their ⋯ menu.
   */
  trashIn?: "header" | "menu";
  /**
   * Buttons of the resource's own in the list's header, before the create button: moves on the whole list
   * rather than on one record ("Print labels"). `primary` fills the one that leads; the rest are outline. Each
   * opens a screen (`to`) or runs (`run`); a refusal it throws is said as a notice. Shown only to a caller who
   * holds its `permission`, and never on the trash.
   */
  pageActions?: readonly PageAction[];
  /**
   * The views the list offers, lower case (`["table"]`, `["table", "tree"]`). Absent: the table, plus the
   * tree for a resource whose records hang under one another. Board, calendar and timeline show only when
   * named here.
   */
  views?: readonly ListView[];
  /** Named filters over the list, as status tabs with counts (`ListTabs`). Absent: one tab per status value. */
  tabs?: ListTabs;
  /**
   * The tab the list opens on when it holds rows (a "needs you" tab such as "Waiting"); with nothing in it the
   * list opens on its first tab. A `?tab=` in the address always wins. Absent: the first tab.
   */
  defaultTab?: string;
  /**
   * The filters the list toolbar offers (`ListFilter`), replacing the default ones whole. Absent: every field the
   * backend filters on (the generated list-filter schema), else the list's enum and date fields.
   */
  filters?: readonly ListFilter[];
  /**
   * Filters composed onto the default ones, for a resource that keeps the default and adds to it: they lead the
   * list in their order, so they are the first in the toolbar, and one naming a default field takes its place (a
   * label, a related record, choices) rather than repeating it. Ignored when `filters` is named.
   */
  filterExtras?: readonly ListFilter[];
  /** Default filters to leave out (a field the backend filters on that readers never pick). Ignored with `filters`. */
  filterOmit?: readonly string[];
  /**
   * Conditions every read of the list carries: its rows, its tab counts and its status counts. For a resource
   * that lists one slice of an entity shared with another screen (one kind of record, the rest listed elsewhere).
   * Never shown as a filter and never cleared. Absent: the whole entity.
   */
  where?: readonly ListTabCondition[];
  /**
   * Facts a row needs from elsewhere to be named and drawn (a batch's product, read by its id): read once for a
   * page of rows, keyed by row id, and merged into each row before its title, picture and cells are worked out.
   * The record's own page and side panel read them for their one record too. A failed read leaves the rows as
   * they came. Absent: the rows as the service sends them.
   */
  enrich?: (
    rows: readonly Record<string, unknown>[],
  ) => Promise<Record<string, Record<string, unknown>>>;
  /**
   * One line under an empty list's sentence saying what the list is for, so the first record has a reason
   * (a message key or plain text). Shown only while the list holds nothing at all, beside the create button.
   */
  emptyHint?: string;
  /**
   * How this list draws a row's next move (the forward move a row offers in its own column, and on a phone row
   * under its values). `lead`: filled, as the list's one obvious step. `outline`: an outline button. Absent: the
   * product's list look (`setListLook({ nextMove })`), which is `outline` unless the product chose otherwise, so a
   * list that does not ask looks as it always did. The button runs the same move as the row menu does, with the
   * same permission check and confirm.
   */
  nextMove?: "outline" | "lead";
  /**
   * The order the list opens in. Absent: newest first on the list's own date (`crud/defaultSort.ts`). `false`: no
   * opening order, so the list reads in the backend's own order until the reader picks one.
   */
  defaultSort?: SortSpec | false;
  /** The named orders the sort control offers (`ListSort`). Absent: derived from the list's fields. */
  sorts?: readonly ListSort[];
  /**
   * Technical fields this resource shows anyway. By default a raw key (`*_id` that names no labelled
   * record), `version` and a morph type (`*_type` beside its `*_id`) stay out of the list, the record and
   * the panel (`crud/rawFields.ts`).
   */
  rawFields?: readonly string[];
  /**
   * How much each list column matters when the list is short of room, by column id: a field name, a
   * nested column as `nested:<id>`, or `__next` for the row's next move. 1 stays longest, 3 goes first.
   * Absent for a column: derived from its kind (`crud/columnFit.ts`).
   */
  columnPriority?: Readonly<Record<string, ColumnPriority>>;
  /**
   * A screen of the resource's own that creates and edits a record, for a record too rich for the generic
   * form (`RecordEditor`). With `edit`, a list row opens it (a small "peek" button keeps the side panel) and
   * the record page sends the reader on to it; with `create`, the list offers "New …" even when the
   * resource takes no generic writes. Authored as an `editor` export.
   */
  editor?: RecordEditor;
  /**
   * Where the generic form opens: on a page of its own (`"page"`, the default) or in a dialog over the list
   * (`"dialog"`), for a record of a few fields such as a saved reply. With `"dialog"`, "New …" and a row's
   * click open `RecordFormDialog`. Authored as a `formIn` export.
   */
  formIn?: "page" | "dialog";
  /**
   * `false`: the resource takes no create from the generic screens. Its records come from elsewhere (a review a
   * buyer writes after an order) or its service refuses a new one, so the screens offer no "New …", no Duplicate,
   * no "Add child", no quick create in the search, and the create screen is not found. Reading, changing and
   * deleting are unaffected. Absent: records are created as usual. Authored as a `creates` export.
   */
  creates?: false;
  /**
   * `false`: the resource takes no delete from the generic screens. Its service refuses one, or a delete there would
   * undo more than the record (a role taken off every user who holds it), so the screens offer no Delete on a row,
   * on the record or on a selection, and no delete for good in the trash. Reading, creating and changing are
   * unaffected. Absent: records are deleted as usual. Authored as a `deletes` export.
   */
  deletes?: false;
  /**
   * `false`: the resource takes no change from the generic screens. Its records are kept as they were written (a
   * buyer's cart, a log entry), so the screens offer no edit form, no edit in a list cell or the side panel, no
   * Edit on a row or the record, and no bulk edit. Reading, deleting, restoring and deleting for good are
   * unaffected (each still gated by `creates` / `deletes` and the caller's permissions). Absent: records are
   * changed as usual. Authored as an `edits` export.
   */
  edits?: false;
  /**
   * The records keep a place of their own in a number field (`ReorderSpec`), and the list offers an ordering mode
   * where they are dragged into place. The list then opens in that order, and the field is never typed into: it
   * stays out of the forms and the cells, read-only on the record. Authored as a `reorder` export.
   */
  reorder?: ReorderSpec;
  /**
   * Fields a new record's form fills in from another while the person has not typed in them (`crud/derive.ts`):
   * `{ code: { from: "label", style: "snake" } }`. The person can still change them. Absent: a `slug` from the
   * record's name, title or label, where the form has both.
   */
  derived?: Record<string, { from: string; style?: "slug" | "snake" }>;
  /**
   * How a change to a record is sent: `"put"` for a service with no PATCH route whose PUT takes only the fields
   * it is sent. Absent: a PATCH of the changed fields.
   */
  patchMethod?: "put";
}

/** Where a resource's own create and edit screen lives. Both are app paths, never API endpoints. */
export interface RecordEditor {
  /** The create screen ("/catalog/widget/new"). */
  create?: string;
  /** The edit screen of one record ("/catalog/widget/<id>/edit"). */
  edit?: (id: string) => string;
}

/** How long a list column holds its place as the list narrows: 1 stays longest, 3 is hidden first. */
export type ColumnPriority = 1 | 2 | 3;

/** A way a list can be read. */
export type ListView = "table" | "tree" | "board" | "calendar" | "timeline";

/** One condition of a tab: `field[op]=value` on the wire (`docs/search.md` §1). */
export interface ListTabCondition {
  field: string;
  /** A backbone keyword: `eq`, `in`, `ne`, `isnull`, … (`in` takes a comma list). */
  op: string;
  value: string;
}

/**
 * One status tab: a named filter. `all` has no `where`. `label` is a message key or plain text.
 * `attention` draws the count as a pill, for the tab that holds work waiting on the reader. `sort` is the
 * order the tab opens in while the reader has chosen none: a queue oldest first, where the list itself opens
 * newest first.
 */
export interface ListTab {
  id: string;
  label: string;
  where?: readonly ListTabCondition[];
  attention?: boolean;
  sort?: SortSpec;
  /**
   * Leaves the tab out of the row while this answers true, for a tab that only matters sometimes (a queue that
   * is empty, a rule the store has switched off). It is read on every draw with the tab's count (undefined
   * while it is unknown or could not be read). The tab the list stands on is always drawn, so a link to a
   * hidden tab still shows where it is; a rule that throws leaves the tab drawn.
   */
  hidden?: (ctx: ListTabHideContext) => boolean;
  /**
   * The tab lists rows outside the list's own slice (`descriptor.where`): unpaid orders beside a list of paid
   * ones. While it is chosen, and when it is counted, its own `where` stands in place of the list's; every
   * filter and the search set on screen still apply. Absent: the tab narrows within the list's slice.
   */
  outsideWhere?: boolean;
}

/** What a tab's `hidden` rule is handed. */
export interface ListTabHideContext {
  /** Rows the tab holds, within the search and filters the list stands in; undefined while unknown. */
  count: number | undefined;
}

/**
 * What a tab-count function is handed: the filters and search the list stands in, minus its tab, with the list's
 * own slice (`descriptor.where`) among the filters.
 */
export interface ListTabCountContext {
  descriptor: AnyResourceDescriptor;
  tabs: readonly ListTab[];
  filters: readonly FilterSpec[];
  search: string;
}

/**
 * A resource's status tabs, in the order they show. `counts`: `"aggregate"` reads every count from one
 * status aggregate; a function answers the counts itself; absent, a plain status tab is summed from the
 * aggregate and any other tab is counted on its own, in parallel.
 */
export interface ListTabs {
  items: readonly ListTab[];
  counts?: "aggregate" | ((ctx: ListTabCountContext) => Promise<Record<string, number>>);
}

/** How a named filter is chosen. Absent: from the field's kind. */
export type ListFilterControl = "enum" | "date" | "reference" | "boolean" | "number";

/** One filter the list toolbar offers. `label` is a message key or text; absent, the field's own name. */
export interface ListFilter {
  field: string;
  label?: string;
  control?: ListFilterControl;
  /**
   * Where a reference filter reads its choices from, for a field that is not one of the resource's own: a column
   * of a related record, spelt with a dot (`showcases.showcase_id`, the showcases a product is placed in). A field
   * of the resource's own finds its target by itself.
   */
  relation?: { resource: string; labelField: string };
  /** One choice at a time, for a filter the service can only match by equality (a related record's column). */
  single?: boolean;
  /**
   * The choices, read when the filter is drawn, for a field whose values are not a fixed list in the schema but
   * one the service keeps (the groups the records fall into, read from an endpoint that lists them). Each is a
   * value, or a value and the words that show it. A filter with choices is an `enum`: a tick list, or a picker of
   * one with `single`.
   */
  choices?: () => Promise<readonly ListFilterChoice[]>;
}

/** One choice a `ListFilter.choices` reads: the value itself, or the value and its words. */
export type ListFilterChoice = string | { value: string; label: string };

/** One named order of the sort control ("Newest", "Price, low to high"). `label` is a message key or text. */
export interface ListSort {
  id: string;
  label: string;
  field: string;
  dir: "asc" | "desc";
}

/** One child of a list row, as the service returned it. */
export type NestedChild = Record<string, unknown>;

/**
 * Rows that hang under each row of a list: a product's variants under the
 * product. The list reads them with the rows (`include`), draws the first few
 * beneath their parent with "Show N more", and never makes them selectable, so a
 * bulk action can only reach the parents. Table view only.
 */
export interface NestedRows {
  /**
   * The include the list read asks for, so every row arrives with its children. Absent when the rows bring them
   * another way (the resource's `enrich`, which reads them for the whole page at once).
   */
  include?: string;
  /** The children of a row, as read. */
  of: (row: Record<string, unknown>) => readonly NestedChild[] | undefined;
  /** What one child is called, and several: `{ one: "variant", many: "variants" }`. */
  noun: { one: string; many: string };
  key: (child: NestedChild) => string;
  /** The child's name, in the parent's name column. */
  title: (child: NestedChild) => string;
  /** The line under its name (a SKU). */
  sub?: (child: NestedChild) => string | undefined;
  /**
   * A short tag beside its name ("Main"): words, drawn in a quiet pill, or a node of the resource's own (a badge in
   * its own colour), drawn as it is.
   */
  tag?: (child: NestedChild) => ReactNode;
  /** Its state, in the parent's status column. Left out when it is the parent's own, so a list of active
   *  variants under an active product does not say "Active" on every line (`showSameStatus` keeps it). */
  status?: (child: NestedChild) => string | undefined;
  /** Draw a child's state even when it is the same as its parent's (default false). */
  showSameStatus?: boolean;
  /** Children in the order they show; a lead child first. */
  order?: (a: NestedChild, b: NestedChild) => number;
  /** How many show before "Show N more" (default 2). */
  shown?: number;
  /** Draw a row's only child (default true). False where a lone child is the row itself, as a product's single variant. */
  showSingle?: boolean;
  /**
   * Columns parent and children share (price, stock): each child shows its own
   * value, and the parent row a summary of its children's (a price range, a total).
   */
  columns?: readonly NestedColumn[];
  /**
   * Facts about the children on screen read in one go (their stock), merged into
   * each child by its key before the columns draw it. One read per page.
   */
  enrich?: (children: readonly NestedChild[]) => Promise<Record<string, Record<string, unknown>>>;
}

export interface NestedColumn {
  id: string;
  header: string;
  /**
   * The row's own column the child's value is drawn in, by its id (a field the row also has, such as `price`, or
   * the status column), instead of a column of the children's own. The row keeps that column's cell, its sorting
   * and its editing; only the child rows read `child`. `parent` and `money` are unused then. Absent: a column of
   * its own, `nested:<id>`, whose row cell summarises the children.
   */
  column?: string;
  /** Lines up its digits on the right. */
  numeric?: boolean;
  /** Holds money: it keeps its place longest as the list narrows, and a phone row shows it without its header. */
  money?: boolean;
  /** The child's cell; `row` is the row it hangs under, for a cell that depends on it (a switch its state locks). */
  child: (child: NestedChild, row: Record<string, unknown>) => ReactNode;
  /** The parent row's cell, from all its children (not only the ones shown). */
  parent?: (children: readonly NestedChild[]) => ReactNode;
  /** Lets a child's value be changed in its cell, and in the phone's edit sheet (`NestedCellEdit`). */
  edit?: NestedCellEdit;
}

/**
 * How a child's value in a nested column is edited in place (a variant's price, its stock): the same cell
 * editor, keyboard and save-with-undo as a field of the row, written through the resource's own call rather
 * than a PATCH of the row, because the child is not the row.
 */
export interface NestedCellEdit {
  /** The editor: an amount of money in the configured currency, or a whole number. */
  kind: "money" | "number";
  /** The child's current value; undefined while it is unknown (not editable then). */
  value: (child: NestedChild) => number | undefined;
  /** Why this child cannot be changed here, in words, or nothing when it can. */
  locked?: (child: NestedChild) => string | undefined;
  /**
   * Write the new value. `before` is the value it replaces, so a call that takes a difference (a stock
   * adjustment) can send one. It resolves when the service has taken it; a refusal rejects with the API error.
   * Undo calls it again with the two swapped.
   */
  save: (input: {
    child: NestedChild;
    row: Record<string, unknown>;
    next: number;
    before: number;
  }) => Promise<unknown>;
  /** Smallest value allowed (default 0). */
  min?: number;
}

// biome-ignore lint/suspicious/noExplicitAny: registry holds heterogeneous descriptors
export type AnyResourceDescriptor = ResourceDescriptor<any>;

/**
 * What a bulk move needs to know of the list it runs on: its name (the lists a run makes stale are keyed by it), how
 * its records are called, the field that holds a record's id and the lifecycle a move's `from` reads. Every resource
 * descriptor is one; a screen that is no resource (a hand-written list over its own endpoints) gives a small object
 * of this shape to run its moves through the same dialog and run.
 */
export type BulkScope = Pick<AnyResourceDescriptor, "name" | "label" | "idField" | "lifecycle">;

/**
 * How a record is named on screen: its title, the line under it, and which
 * field its status pill reads. Each falls back to what `planFields` derives
 * from the schema when absent or when it returns nothing for a row.
 */
export interface RecordIdentity<T = Record<string, unknown>> {
  /** The record's name as a person says it ("Cuti Tahunan · 6–8 Oct 2026"). */
  title?: (row: T) => string | undefined;
  subtitle?: (row: T) => string | undefined;
  /**
   * The line under the name where one record is read on its own, in a record drawer (`setPanelLook({ chrome:
   * "drawer" })`): it can say more than a list row has room for ("9 Nov 2026, 09.12 · Andi Saputra"). Absent:
   * the subtitle.
   */
  byline?: (row: T) => string | undefined;
  /**
   * A short word set beside the name in a quiet pill, for the one record that stands out among its kind
   * ("Default", "Main"); undefined for the rest. The list's name cell shows it, and the field it reads is not
   * repeated as a column.
   */
  tag?: (row: T) => string | undefined;
  /** The field the status pill reads, or `false` for a resource that has none
   *  (an employee's gender is not a status). */
  status?: string | false;
  /**
   * The words of a record's status when they depend on more than the status value: an open payment that waits
   * for cash, not for an online payment, reads differently by its method. Returns the word to show in place of
   * the status field's own value label, or undefined to keep it. A record page's band, the record panel and
   * any other surface reading the row's status show it; the stored value (and so the filters and tabs) is not
   * touched. Give the word a tone with `setStatusTones({ word: "warn" }, resource)`.
   */
  statusWord?: (row: T) => string | undefined;
  /**
   * Small marks under the record's name on the list (badges in the resource's own colours, from facts the page's
   * `enrich` read: "Instant", "Cargo only"); undefined, null or false for none. The list's name cell only.
   */
  marks?: (row: T) => ReactNode;
  /**
   * The record's picture (a product photo, a brand logo): a URL, or null when it has none, which draws a
   * grey "no photo" tile. Drawn before the name on the list, the record panel, the record page and the
   * search palette.
   */
  image?: (row: T) => string | null | undefined;
  /** The picture's shape: `square` (40 by 40, the default) or `wide` (80 by 45, a banner). */
  imageShape?: "square" | "wide";
  /**
   * A person: a round avatar. `true` draws the title's initials; a function returns a photo URL, with the
   * initials beneath for a record that has none.
   */
  avatar?: true | ((row: T) => string | null | undefined);
  /**
   * The fields `title` and `subtitle` read, so the list does not show them again as columns. Absent: worked
   * out by calling them once on an empty record and noting the fields they touch.
   */
  fields?: readonly string[];
}

/**
 * A field the service moves only through its verbs: a hand-set lifecycle
 * status. It is read-only on every generic surface (list cells, the record's
 * inline form, bulk edit), and the record offers its actions instead. Mirrors
 * a `state_machines` entry of the module's hook schema.
 */
export interface Lifecycle {
  field: string;
  /** The states in order, for the stepper; the hook schema's `states`. */
  states?: readonly string[];
  /** States the record does not leave. */
  terminal?: readonly string[];
  /**
   * The states are a sequence a record moves along, one after another (an order is paid, packed, sent,
   * delivered), so the record draws them as a road with the steps done and the ones ahead. Absent: the states
   * are only conditions a record is in (active, inactive, suspended), and no road is drawn; the status pill
   * says where it stands.
   */
  sequence?: boolean;
}

/**
 * Which generic writes the service accepts for a resource.
 *
 * - `full` (default): create, inline edit, bulk edit, delete.
 * - `verbs-only`: nothing generic; a record changes through its `actions`.
 *   For a table the service writes itself (a payslip is produced by its run)
 *   or mounts read-only, where a generic write would bypass its rules.
 * - `readonly`: no writes of any kind from the generic screens.
 */
export type WritePolicy = "full" | "verbs-only" | "readonly";

/** What one action does when it runs. */
export interface RecordVerb<T = Record<string, unknown>> {
  /** The endpoint, relative to the API root (`api/v1/timeoff/requests/<id>/cancel`). */
  path: (row: T) => string;
  /** PUT only where a module mounts its verb as one (an attendee's answer). */
  method?: "POST" | "PUT" | "PATCH" | "DELETE";
  /** Absent with `fields`: the fields' values, blanks dropped (`bodyOf`). */
  body?: (row: T, input: { reason?: string; values?: Record<string, unknown> }) => unknown;
}

/** A button of a resource's own in its list's header (`AnyResourceDescriptor.pageActions`). */
export interface PageAction {
  id: string;
  /** A message key or plain text. */
  label: string;
  icon?: ComponentType<{ size?: number | string; stroke?: number }>;
  primary?: boolean;
  permission?: Permission;
  to?: string;
  run?: () => void | Promise<void>;
}

/** What a record's move is to it: a step along (`forward`), a side move (`neutral`), or one that undoes or ends something (`danger`). */
export type ActionRole = "forward" | "neutral" | "danger";

/**
 * Something a person can do to one record: a lifecycle move backed by a
 * service verb, a file to fetch, or a screen to go to. The service decides;
 * the action only asks, and its refusal is shown as the service words it.
 */
export interface RecordAction<T = Record<string, unknown>> {
  id: string;
  label: string;
  /**
   * What the move is to the record (`ActionRole`): `forward` takes it a step along (Approve, Ship), the one
   * filled pill on the record and the move a list row offers; `neutral` (the default) is an outline pill;
   * `danger` undoes or ends something (Reject, Cancel), an outline pill like a neutral one that always asks
   * first, with the red kept for its dialog's final button: the red is where the step is taken, never on the
   * way to it.
   */
  role?: ActionRole;
  /** Lifecycle states it applies from; absent applies from any. */
  from?: readonly string[];
  /**
   * What the caller must hold to make this move. A caller without it is not shown the move at all (no button, no
   * row action, no bulk action, no "next" on a list), as for a move that cannot apply. Left out: open to anyone
   * who reaches the record. UX only: the service refuses a move a role may not make.
   */
  permission?: Permission;
  /** Offered only when this holds for the record. */
  when?: (row: T) => boolean;
  /**
   * Whether a list row offers it as the row's next move. Absent: a `forward` move is offered, a neutral or
   * danger one is not, so a rare or harmful move (Suspend, Cancel) is never presented as the next thing to
   * do. `false` keeps a forward move off the list too ("Make default", which would fill a column of every
   * row); `true` offers a neutral one. A resource with no move on the list gets no next-move column. The
   * record still offers every move.
   */
  inList?: boolean;
  /** Why `when` does not hold, for a record whose reader would look for the
   *  action: the record says this under its road, in place of the button, which
   *  is never drawn for a move that cannot run. Answering nothing (or leaving it
   *  out) says nothing, as for a record that took another route (decided in the
   *  approvals inbox, not here). */
  whyNot?: string | ((row: T) => string | undefined);
  verb?: RecordVerb<T>;
  /** A screen to open instead of a call. */
  to?: (row: T) => string;
  /**
   * Anything else, such as a download, or a call the product makes itself. It is handed what the person filled in
   * on the dialog (`input.reason`, and `input.values` by field key; both empty for a move with no dialog), as a
   * bulk move's `run` is, so a move needs no verb route to receive them; a `run` that takes only the row keeps working.
   * Once it has run, the resource's lists (and any `touches`) are read again, as after a verb.
   */
  run?: (row: T, input: BulkInput) => Promise<void>;
  /** What running it will do, said before it runs. A function may answer
   *  nothing for a row that needs no warning (confirming probation on its due
   *  date, where early confirmation does). */
  confirm?: string | ((row: T) => string | undefined);
  /** Asks for a reason first, passed to `verb.body`. */
  reason?: "required" | "optional";
  /**
   * Words the person types before a move that cannot be undone (the record's name), so a slip of the hand
   * cannot take it: the run waits until what is typed matches, ignoring case and the spaces around it. What
   * is typed is never sent. Answering nothing asks nothing. Only the record's dialog asks it; an action that
   * has one is not offered from the selection bar.
   */
  confirmPhrase?: (row: T) => string | undefined;
  /** The facts the verb needs before it can run (a structure to generate from,
   *  the accounts to post to), asked in the same form the desk uses. A function reads them off the record, for
   *  a form that depends on it: one quantity per line of an order, choices worded with the record's amounts. */
  fields?: readonly VerbField[] | ((row: T) => readonly VerbField[]);
  /** What is still wrong with the values that a single field cannot say (a
   *  renewal needs its new end date); the run waits while it answers. It also receives
   *  the record, for a rule that compares the answer with what the record holds (a new
   *  stock figure against the one on the shelf). */
  check?: (values: Record<string, unknown>, row: T) => string | undefined;
  /**
   * The values the form opens with, read off the record (the amount still owed, today's date), by field key.
   * A field's own `defaultValue` is the fallback for one this leaves out. What a person types replaces them.
   */
  defaults?: (row: T) => Record<string, unknown>;
  /**
   * A calm line under the fields worked out from what has been typed so far ("Stock becomes 12", "A refund of
   * Rp 40.000 goes back to the buyer"). Answering nothing shows nothing. Unlike `check` it never blocks the run.
   */
  hint?: (values: Record<string, unknown>, row: T) => string | undefined;
  /**
   * Ready-made reasons, offered as chips over the reason box: picking one fills the box, which can still be
   * edited. Only drawn for an action that takes a `reason`. Each is a message key or plain text.
   */
  reasons?: readonly string[];
  /**
   * Also offered from a list row's ⋮ menu, after the generic items (View, Edit), and on a phone from the same
   * menu. On the record's own page it waits behind a ⋯ button beside the other moves instead of being a button
   * of its own. Absent: only the record offers it, as a button (and the row's next-move button, for a `forward`
   * move). The same dialog, reason and answer everywhere.
   */
  inMenu?: boolean;
  /**
   * Also offered from the list's selection bar, run once for every selected row it applies to (`from` and
   * `when` decide that, row by row; rows it does not apply to are skipped and said). It needs a `verb` or a
   * `run`. A move that needs a different call for many rows is a `bulkActions` entry instead.
   */
  bulk?: boolean;
  /**
   * The input described as a Zod object instead of a hand-listed `fields`: the form is derived
   * from it (`verbFieldsOf`) and what it refuses is shown before the call (`actionCheck`). A
   * `fields` list, when given, wins.
   */
  schema?: ZodTypeAny;
  /**
   * The state the record is in once this has run, as the fields it changes, for a server that
   * finishes the work after it answers. Shown at once and read again until the server agrees,
   * so the row does not offer the same command twice while it is being carried out.
   */
  settle?: (row: T) => Record<string, unknown>;
  /**
   * Said once it has run. A function reads what the server answered (and the record), for a
   * verb whose answer carries something to hand on: a pickup code that is shown once. The line
   * a function builds stays on screen longer than a fixed one.
   */
  done?: string | ((answer: unknown, row: T) => string | undefined);
  /**
   * The service cannot tell this verb sent twice from two moves (a payment, a part taken off a balance). When its
   * answer is lost (no reply, a timeout, a server fault) the dialog says it may have been done, offers no second
   * try, and the record is read again.
   */
  sendOnce?: boolean;
  /**
   * The verb's route takes an `Idempotency-Key`: each intended move sends one, kept while the same body is sent
   * again after no answer or while the first request still runs, and replaced after an edit or a refusal
   * (`crud/idempotency.ts`). For a `verb` run from the action's dialog. A service that may not honour the header
   * needs `sendOnce` too.
   */
  idempotent?: boolean;
  /**
   * The words for a refusal the product knows by the service's stable code, said in place of the service's own in
   * the action's dialog. Nothing back keeps the service's words.
   */
  refusal?: (code: string | undefined, row: T) => string | undefined;
  /** Other resources whose lists this changes (a leave moves its balance). */
  touches?: readonly string[];
  /** The figures the decision rests on, read off the record and shown before
   *  it runs: an amount, a run's totals, the dates asked. Three read best. */
  facts?: (row: T) => readonly ActionFact[];
  /**
   * The dialog's heading for this record, as the question it puts ("Accept order INV-12?"). Absent: the move's
   * label, with the record named under it. Only the plain dialog look (`setActionLook({ dialog: "plain" })`)
   * puts it first; the brief look keeps the label.
   */
  title?: string | ((row: T) => string | undefined);
  /**
   * The move's mark: in the plain dialog's round well, and as the icon button of a move placed in a record
   * drawer's header (`place: "header"`).
   */
  icon?: ComponentType<{ size?: number | string; stroke?: number }>;
  /** The colour of the mark's well in the plain dialog: `info` (the default), `good`, `warn` or `bad`. */
  tone?: "info" | "good" | "warn" | "bad";
  /**
   * Where a record drawer (`setPanelLook({ chrome: "drawer" })`) draws the move: `header`, an icon button beside
   * the close button (it needs an `icon`); `footer`, an outline button before the drawer's lead move. Absent:
   * the first forward move that can run is the footer's filled button and the rest wait in the header's ⋯ menu.
   * `list`: only a list row offers it, as its next move (with `inList`); the record does not, as for "View",
   * which opens the record the reader is already on.
   */
  place?: "header" | "footer" | "list";
}

/**
 * What a person can do to the rows selected on a list, from the selection bar (`descriptor.bulkActions`): a verb
 * run once for each row, or one call for the whole selection. Asks the same way a `RecordAction` does: a
 * confirmation, a reason, facts, and a button named for the move. The service decides; a refusal is shown as the
 * service words it, per row for `each`.
 */
export interface BulkAction<T = Record<string, unknown>> {
  id: string;
  label: string;
  /** `danger` always asks first and keeps the red for the dialog's final button; otherwise as `RecordAction.role`. */
  role?: ActionRole;
  /**
   * Which rows it applies to, by state and by rule, as on a `RecordAction`. A selected row it does not apply to is
   * skipped and counted in the answer ("2 skipped"); with none left the move is not offered.
   */
  from?: readonly string[];
  when?: (row: T) => boolean;
  /** What the caller must hold to make this move; without it the bar does not offer it (`RecordAction.permission`). */
  permission?: Permission;
  /** One call for each applicable row, run in turn: the row's own verb, as a `RecordAction.verb`. */
  each?: RecordVerb<T>;
  /**
   * Anything else done for each applicable row, in turn (a `RecordAction.run`). It is handed what the person
   * filled in on the dialog (`input.values`, and `input.reason`), so a move that takes figures needs no side
   * channel to read them; a `run` that takes only the row keeps working.
   */
  run?: (row: T, input: BulkInput) => Promise<void>;
  /**
   * Something done once for all the applicable rows together, in the browser (print their labels, open one
   * document of them all) or in one call that answers row by row; it stands or falls as one, like `batch`, unless
   * it resolves with the rows it could not reach (`BulkRefusals`), which are then shown one by one with their
   * reasons and left out of the count done. It is handed what the person filled in.
   */
  all?: (rows: readonly T[], input: BulkInput) => Promise<BulkRefusals | undefined>;
  /**
   * One call for all the applicable rows together, for a service with a batch route. `path` is relative to the API
   * root; the default body is `{ ids: [...] }`.
   */
  batch?: {
    path: string | ((rows: readonly T[]) => string);
    method?: "POST" | "PUT" | "PATCH" | "DELETE";
    body?: (
      rows: readonly T[],
      input: { reason?: string; values?: Record<string, unknown> },
    ) => unknown;
  };
  /** What running it will do, said before it runs; receives the rows it will reach. */
  confirm?: string | ((rows: readonly T[]) => string | undefined);
  reason?: "required" | "optional";
  /** Ready-made reasons, as `RecordAction.reasons`. */
  reasons?: readonly string[];
  fields?: readonly VerbField[];
  schema?: ZodTypeAny;
  /** The values the form opens with, read off the rows it will reach. */
  defaults?: (rows: readonly T[]) => Record<string, unknown>;
  /** A calm line under the fields worked out from what has been typed, as `RecordAction.hint`. */
  hint?: (values: Record<string, unknown>, rows: readonly T[]) => string | undefined;
  /** What is still wrong with the values; the run waits while it answers. */
  check?: (values: Record<string, unknown>, rows: readonly T[]) => string | undefined;
  /**
   * A component drawn under the fields, for a line that needs a reading of its own from the service while the person
   * fills the form (what a vehicle has left on the day typed). It is handed what has been typed and the rows the
   * move reaches, and may use hooks; it is advice only, never blocks the run (`check` does). Absent: nothing drawn.
   */
  aside?: ComponentType<BulkAsideProps<T>>;
  /** Other resources whose lists this changes. */
  touches?: readonly string[];
  /**
   * Said once it has run: a fixed line, or one built from how it went. Absent: "{done} done" and, when some were
   * refused or skipped, how many.
   */
  done?: string | ((outcome: BulkOutcome) => string | undefined);
  /**
   * The move's own dialog, in place of the generic one, for a move whose inputs or preview the generic dialog cannot
   * draw (changing figures with a before and after for every row). It is handed the rows the move applies to, does
   * its own saving, and calls `onDone` once something was saved: the selection clears and the list is read again.
   * `each`, `run`, `batch` and `all` are then not used.
   */
  dialog?: ComponentType<BulkMoveDialogProps>;
}

/** What a bulk move's `aside` receives: the values typed so far and the rows the move reaches. */
export interface BulkAsideProps<T = Record<string, unknown>> {
  values: Record<string, unknown>;
  rows: readonly T[];
}

/** What a bulk move's own dialog receives (`BulkAction.dialog`). */
export interface BulkMoveDialogProps {
  /** The list the move runs on. */
  descriptor: BulkScope;
  action: BulkAction;
  /** The selected rows the move applies to, as the service sent them, those on earlier pages included. */
  rows: readonly { id: string; name: string; raw: Record<string, unknown> }[];
  opened: boolean;
  onClose: () => void;
  /** Call once the change is saved. */
  onDone: () => void;
}

/** What a bulk move's dialog collected: the reason, and the fields' values by key (blanks as typed). */
export interface BulkInput {
  reason?: string;
  values?: Record<string, unknown>;
}

/** What an `all` move hands back when its one call refused some of the rows: each row's id and the reason. */
export interface BulkRefusals {
  failed: { id: string; said: string }[];
}

/** How a bulk move went: the rows it reached, the ones the service refused (with its words) and the ones skipped. */
export interface BulkOutcome {
  done: number;
  skipped: number;
  failed: { id: string; said: string }[];
}

/** One figure an action's dialog shows before it runs. */
export interface ActionFact {
  label: string;
  value: string;
  /** Marks a figure that argues against going ahead (over a limit, missing). */
  tone?: "bad" | "warn" | "good";
}

/** A tab a resource draws on its record screen (`recordTabs`). It receives what a context section does. */
export interface RecordTab {
  /** Names the tab among the resource's own; the screen keeps it apart from the fixed tabs and collections. */
  id: string;
  /** A message key or plain text. */
  label: string;
  /** What the caller must hold, every one of them, for the tab to be offered; absent: offered to everyone. */
  permission?: Permission | readonly Permission[];
  component: ComponentType<ContextSectionProps>;
}

/** What a context section receives. */
export interface ContextSectionProps {
  descriptor: AnyResourceDescriptor;
  /** The record as the API returned it. */
  row: Record<string, unknown>;
}

/** What a resource's own bulk-edit dialog receives (`bulkEdit`). */
export interface BulkEditProps {
  descriptor: AnyResourceDescriptor;
  /** The selected rows as the service sent them, those on earlier pages included. */
  rows: readonly { id: string; name: string; raw: Record<string, unknown> }[];
  opened: boolean;
  onClose: () => void;
  /** Call once the change is saved: the selection clears and the list is read again. */
  onApplied: () => void;
}

/** A figure at the top of a report: its value, and a few words beside it whose colour says how it reads. */
export interface ReportFigure {
  label: string;
  value: number | string;
  /** "+2 this month", "needs a look". */
  note?: string;
  /** How the note reads: `up` good (green), `down` needs a look (red), `flat` plain. */
  trend?: "up" | "down" | "flat";
}

/** What a report shows, as the resource reads it (`ResourceReport.load`). */
export interface ReportData {
  /** When the numbers were read; absent, the time the page read them. */
  updatedAt?: string;
  figures: readonly ReportFigure[];
  /** Named amounts, largest first, the first marked. */
  ranking?: {
    title: string;
    subtitle?: string;
    items: readonly { key: string; label: string; value: number }[];
  };
  /** A run of periods, oldest first, the newest marked; a caption under it. */
  periods?: {
    title: string;
    subtitle?: string;
    items: readonly { key: string; tick: string; value: number; title?: string }[];
    caption?: string;
  };
  /** A link to the list narrowed to the records that need a look. */
  link?: { label: string; where: readonly FilterSpec[] };
}

/** A collection's report (`report`): what it reads. */
export interface ResourceReport {
  load: () => Promise<ReportData>;
}
