import {
  Alert,
  Box,
  Button,
  Fieldset,
  Group,
  SimpleGrid,
  Stack,
  Text,
  Tooltip,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconLock } from "@tabler/icons-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { type Control, type FieldErrors, type Resolver, useForm, useWatch } from "react-hook-form";
import { type ZodTypeAny, z } from "zod";
import { useCallerGrants } from "@/auth/callerGrants";
import { EditsMark, WasLines } from "@/components/FieldChanges";
import { auditEntries } from "@/components/form/molecules/AuditPanel";
import { ReferenceValue } from "@/components/form/molecules/ReferenceValue";
import { MarkdownView } from "@/components/markdown/MarkdownView";
import { Sheet } from "@/components/Sheet";
import { type MessageKey, useT } from "@/lib/i18n";
import {
  asNumber,
  blankOptionals,
  decimalString,
  dropRequiredBlanks,
  normalizeNumbers,
  optionalBlankStandIns,
} from "./coerce";
import { defaultCell } from "./columns";
import { derivationsOf, deriveText } from "./derive";
import { editableFieldsOf, whyReadOnly } from "./editability";
import { fieldLabel, valueWord } from "./fieldLabels";
import { callerCanRead } from "./fieldPermissions";
import { renderField } from "./fieldRegistry";
import { formLayout } from "./formLayout";
import type { FieldChange } from "./history";
import { MARKDOWN_INPUT_TOKENS, resolveInputToken } from "./inputTokens";
import {
  deriveFields,
  fieldHint,
  fieldsWithInput,
  formFields,
  isBlank,
  requiredFieldsOf,
} from "./introspect";
import { LabelLeftCard, LabelLeftRow } from "./LabelLeftForm";
import { drawsAsFieldsInline, editsInline, resolveMoleculeToken } from "./moleculeTokens";
import { isRawField } from "./rawFields";
import { readableFieldsOf, recordSchemaOf, showsInDetails } from "./recordSheet";
import { resolveRelation } from "./relations";
import { schemaResolver } from "./schemaErrors";
import { buildSections, type FormSection, fieldNameOf, groupFields } from "./sections";
import type { AnyResourceDescriptor, CellFormat, FieldMeta } from "./types";

/**
 * Cascading references: from a `child → parent` dependency map, build
 * `field → [every field that transitively depends on it]`. Used to clear a whole
 * subtree when an ancestor FK changes (country change → clear province + city).
 * Self/cyclic edges are ignored (a field can't be its own descendant).
 */
export function buildDescendants(deps: Map<string, string>): Map<string, string[]> {
  const children = new Map<string, string[]>();
  for (const [child, parent] of deps) {
    if (child === parent) continue;
    const arr = children.get(parent) ?? [];
    arr.push(child);
    children.set(parent, arr);
  }
  const walk = (node: string, acc: Set<string>) => {
    for (const c of children.get(node) ?? []) {
      if (!acc.has(c)) {
        acc.add(c);
        walk(c, acc);
      }
    }
  };
  const out = new Map<string, string[]>();
  for (const parent of children.keys()) {
    const acc = new Set<string>();
    walk(parent, acc);
    out.set(parent, [...acc]);
  }
  return out;
}

interface CrudFormProps {
  descriptor: AnyResourceDescriptor;
  mode: "create" | "edit";
  initial?: Record<string, unknown>;
  readOnly?: boolean;
  /**
   * Render as a record rather than a form: each field is its value until it is
   * clicked, and then the same input the form would have given it. The record
   * screen uses this, so the two screens show one shape and one set of inputs.
   */
  inline?: boolean;
  /** Inline only: the record screen's compact sheet — two fields a row split by
   *  hairlines, a field's explanation kept on its label as a hint. */
  compact?: boolean;
  /**
   * Inline only: each section in a card of its own, headed by its title, its fields as rows of a 200px label and
   * the value, a hairline between rows (the record screen's `cards` layout, `setRecordLook`). With `readOnly` the
   * values only read; without it each opens its input when clicked, as in the sheet.
   */
  cards?: boolean;
  /** Inline only: fields the screen already says above the record (its title, its status, the facts under
   *  its name). One that cannot be edited here is not listed again; an editable one keeps its row. */
  said?: ReadonlySet<string>;
  /** Inline only: each field's recorded changes, newest first, shown beside its value. */
  changes?: Readonly<Record<string, readonly FieldChange[]>>;
  /** Names an actor the changes recorded (a user id, or "system"). */
  nameOf?: (actor: string) => string;
  /** Inline only: one field was edited and left. Fires with the edited field's
   *  name and the write it implies, and only when the value actually changed.
   *
   *  `changes` is the whole write, not just that field: a cascading reference
   *  invalidates everything below it, so changing a country carries the province
   *  and city it just orphaned. The two travel together because they are one edit
   *  — a record whose country moved but whose city did not is a state no screen
   *  should be able to produce.
   *
   *  It may therefore NOT fire when a field is left: if the cascade emptied a
   *  level the schema requires, the edit is held until that level has a value
   *  again, and then fires once carrying all of it. `field` is the field whose
   *  change began the edit, not necessarily the last one filled. */
  onCommit?: (field: string, changes: Record<string, unknown>) => void;
  // biome-ignore lint/suspicious/noExplicitAny: values shape is per-resource
  onSubmit?: (values: any, ctx: SubmitContext) => Promise<void> | void;
  formId?: string;
  /**
   * What the server refused, by field, from the last submit. Each is put on
   * its field the way a schema error is, so the reason sits where the fix is;
   * a new object replaces the last. Fields the form does not render are left
   * to the caller's own notice.
   */
  serverErrors?: Record<string, string>;
  /**
   * Called once per `serverErrors` with the names of the errors the form put
   * on a field someone can see. Everything else in `serverErrors` — a child
   * row's field (`lines.3.amount`), a field the form hides or does not render —
   * is shown nowhere by the form, so the caller says it.
   */
  onServerErrorsPlaced?: (placed: string[]) => void;
  /**
   * Told whether the person has typed or chosen anything since the form opened, each time that changes: a page
   * that saves with a button of its own warns before leaving with it (`LeaveGuard`).
   */
  onDirtyChange?: (dirty: boolean) => void;
  /**
   * Told the form's values as they stand, once when it opens and on every change: a page that shows something
   * beside the form that follows what is filled in (`CompletenessRail`).
   */
  onValuesChange?: (values: Record<string, unknown>) => void;
}

/**
 * A section whose body may legitimately render nothing — a molecule shows only what the
 * record actually has, so `Reversal` on a journal that was never reversed, or `Origin`
 * on one with no source document, produces no content at all. Without this the
 * `<Fieldset>` shell survives as an empty titled box, and a form ends up with more
 * empty boxes than filled ones.
 *
 * Emptiness can only be known after the child renders, so it is measured rather than
 * predicted.
 */
/**
 * What a field looks like before anyone clicks it: the value, presented the way
 * the list presents the same field — a badge for an enum, a formatted amount for
 * money, a date in the locale's order. The point of the record screen is to be
 * read, so the read state is the one that has to be right.
 */
function InlineValue({
  control,
  meta,
  format,
  relation,
  resource,
}: {
  // biome-ignore lint/suspicious/noExplicitAny: form values shape varies per resource
  control: Control<any>;
  meta: FieldMeta;
  format?: CellFormat;
  relation?: { resource: string };
  /** The resource the field is on, so an enum reads in the resource's own words. */
  resource?: string;
}) {
  const value = useWatch({ control, name: meta.name });
  // A reference reads as the record it points at. `defaultCell` can't do this —
  // resolving a label means fetching the target row, which a plain formatter has
  // no way to do — so it falls through to `String(value)` and the screen shows
  // thirty-six characters of hex where a country name belongs. An authored
  // `format` still wins, and an empty value keeps the same dash as every other
  // field rather than the molecule's own.
  if (relation && format === undefined && typeof value === "string" && value !== "")
    return <ReferenceValue variant="inline" resource={relation.resource} id={value} />;
  return <>{defaultCell(meta, value, undefined, format, resource)}</>;
}

/**
 * The geometry a row has to match so nothing moves when a value is clicked:
 * Mantine's default (`sm`) input height, and the distance from its outer edge to
 * its text — a 1px border over 12px of padding. Read state and edit state draw
 * the same rectangle with the text in the same place.
 */
const INPUT_HEIGHT = 36;
const INPUT_TEXT_INSET = 13;

/**
 * One label-and-value row that becomes its own editor when clicked.
 *
 * There is no Save: the value is committed when the field is left, which is what
 * a person does anyway once they have typed it. Escape puts the old value back.
 * A field is never saved from under someone mid-keystroke — focus leaving the
 * row is the signal, and focus moving *within* a composite input (a stepper's
 * arrows, a select's dropdown) is not leaving it.
 */
function InlineRow({
  label,
  hint,
  display,
  editing,
  readOnly,
  onEdit,
  onCommit,
  onCancel,
  children,
  compact = false,
  detail = false,
  lockedWhy,
  history,
}: {
  /** What this field was before, who changed it and when (newest first), with how to read a value. */
  history?: {
    changes: readonly FieldChange[];
    nameOf: (actor: string) => string;
    render: (value: unknown) => React.ReactNode;
  };
  label: string;
  hint?: string;
  /** Read-only: why, said by a lock beside the value. */
  lockedWhy?: string;
  /** Label beside value with no hint line under it: the hint is the label's title. */
  compact?: boolean;
  /** A detail card's row: a 200px label, the value in body size, a hairline under it (`CrudForm cards`). */
  detail?: boolean;
  display: React.ReactNode;
  editing: boolean;
  readOnly?: boolean;
  onEdit: () => void;
  onCommit: () => void;
  onCancel: () => void;
  children: React.ReactNode;
}) {
  const t = useT();
  const box = useRef<HTMLDivElement>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const changed = history && history.changes.length > 0 ? history : undefined;

  // Focus has to actually land in the input, or blur — the only thing that
  // commits — can never fire.
  useEffect(() => {
    if (!editing) return;
    box.current
      ?.querySelector<HTMLElement>(
        "input:not([type=hidden]), textarea, select, [role=combobox], [contenteditable=true]",
      )
      ?.focus();
  }, [editing]);

  return (
    <Box
      style={{
        display: "grid",
        gridTemplateColumns: detail
          ? // 200px for the label on a wide card; on a phone at most a third of the row, so the value keeps room.
            "minmax(0, min(200px, 34%)) minmax(0, 1fr)"
          : compact
            ? "minmax(88px, 140px) minmax(0, 1fr)"
            : "minmax(96px, 170px) minmax(0, 1fr)",
        gap: detail ? "clamp(12px, 4%, 24px)" : compact ? 10 : 16,
        alignItems: changed ? "start" : detail ? "baseline" : "center",
        padding: detail ? "8px 0" : compact ? "6px 14px" : "10px 0",
        background: compact ? "var(--bb-surface)" : undefined,
        height: compact ? "100%" : undefined,
      }}
    >
      {/* The explanation belongs to the label, not to the value: the value cell
          swaps for an input when clicked, and text under it would make the row
          change height at the moment the person is trying to type in it. */}
      <Box>
        <Text
          fz={detail ? 14 : 13}
          c={detail ? "var(--bb-muted)" : "var(--bb-dim)"}
          title={compact || detail ? hint : undefined}
          mt={changed ? 9 : undefined}
        >
          {label}
        </Text>
        {changed ? (
          <EditsMark
            label={label}
            count={changed.changes.length}
            open={historyOpen}
            onToggle={() => setHistoryOpen((o) => !o)}
          />
        ) : null}
        {hint && !compact && !detail && (
          <Text
            fz={11}
            c="var(--bb-faint)"
            title={hint}
            mt={2}
            style={{
              display: "-webkit-box",
              WebkitBoxOrient: "vertical",
              WebkitLineClamp: 2,
              overflow: "hidden",
              lineHeight: 1.35,
            }}
          >
            {hint}
          </Text>
        )}
      </Box>
      {/* Both states occupy the same height, so clicking a value edits it where
          it sits instead of pushing everything below it down the screen. The
          floor is an input's own height; a textarea is free to grow past it. */}
      <Box style={{ minHeight: INPUT_HEIGHT, display: "flex", alignItems: "center", minWidth: 0 }}>
        {editing ? (
          <Box
            ref={box}
            className="bb-inline-input"
            style={{ flex: 1, minWidth: 0 }}
            onBlurCapture={(e) => {
              if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
              onCommit();
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                onCancel();
              }
              // Enter commits rather than submitting the surrounding form, which
              // on a record screen would mean re-POSTing the whole record.
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                onCommit();
              }
            }}
          >
            {children}
          </Box>
        ) : (
          <Group
            className={readOnly ? undefined : "bb-hover-soft"}
            justify="space-between"
            gap={8}
            wrap="nowrap"
            onClick={readOnly ? undefined : onEdit}
            style={{
              flex: 1,
              minWidth: 0,
              // The read box occupies the exact rectangle the input will, and
              // insets its text by the same border-plus-padding, so clicking a
              // value opens an editor around it rather than moving it. The
              // highlight on hover is then a preview of where the field is.
              minHeight: INPUT_HEIGHT,
              alignItems: "center",
              padding: `0 ${INPUT_TEXT_INSET}px`,
              borderRadius: 9,
              cursor: readOnly ? "default" : "text",
            }}
          >
            <Box style={{ minWidth: 0, fontSize: detail ? 16 : 13.5 }}>{display}</Box>
            {readOnly && lockedWhy ? (
              <Tooltip
                label={lockedWhy}
                withArrow
                events={{ hover: true, focus: true, touch: true }}
              >
                <Box
                  component="span"
                  tabIndex={0}
                  aria-label={t("form.locked", { why: lockedWhy })}
                  style={{ display: "inline-flex", color: "var(--bb-faint)", flex: "none" }}
                >
                  <IconLock size={13} aria-hidden />
                </Box>
              </Tooltip>
            ) : null}
          </Group>
        )}
      </Box>
      {/* What the value was, under it in both states, so opening the editor does
          not move the rows below. */}
      {changed ? (
        <Box style={{ gridColumn: 2, padding: `0 ${INPUT_TEXT_INSET}px`, marginTop: -4 }}>
          <WasLines
            changes={changed.changes}
            open={historyOpen}
            nameOf={changed.nameOf}
            render={changed.render}
          />
        </Box>
      ) : null}
    </Box>
  );
}

/** A Markdown field's value, read formatted. */
function MarkdownValue({
  control,
  name,
}: {
  // biome-ignore lint/suspicious/noExplicitAny: form values shape varies per resource
  control: Control<any>;
  name: string;
}) {
  const value = useWatch({ control, name });
  return <MarkdownView source={typeof value === "string" ? value : ""} />;
}

/**
 * A Markdown field on the record: its label, then the text read formatted across the whole width, and an Edit
 * button that opens the editor in a dialog. A page of text is not edited in place in a row: the dialog gives it the
 * room, and Save commits it as a field left in place does.
 */
function MarkdownRow({
  label,
  hint,
  display,
  editing,
  readOnly,
  lockedWhy,
  onEdit,
  onCommit,
  onCancel,
  children,
  compact = false,
}: {
  label: string;
  hint?: string;
  display: React.ReactNode;
  /** The record's compact sheet: the field takes the sheet's white ground and its padding. */
  compact?: boolean;
  editing: boolean;
  readOnly?: boolean;
  lockedWhy?: string;
  onEdit: () => void;
  onCommit: () => void;
  onCancel: () => void;
  children: React.ReactNode;
}) {
  const t = useT();
  return (
    <Box
      data-markdown-field
      style={{
        // In the record's compact sheet it sits on the sheet's hairline grid like any other field.
        padding: compact ? "10px 14px 14px" : "10px 0",
        background: compact ? "var(--bb-surface)" : undefined,
      }}
    >
      <Group justify="space-between" gap={8} wrap="nowrap" mb={6}>
        <Text fz={13} c="var(--bb-dim)" title={hint}>
          {label}
        </Text>
        {readOnly ? (
          lockedWhy ? (
            <Tooltip label={lockedWhy} withArrow events={{ hover: true, focus: true, touch: true }}>
              <Box
                component="span"
                tabIndex={0}
                aria-label={t("form.locked", { why: lockedWhy })}
                style={{ display: "inline-flex", color: "var(--bb-faint)" }}
              >
                <IconLock size={13} aria-hidden />
              </Box>
            </Tooltip>
          ) : null
        ) : (
          <Button variant="default" h={30} size="xs" onClick={onEdit}>
            {t("common.edit")}
          </Button>
        )}
      </Group>
      <Box style={{ minWidth: 0 }}>{display}</Box>
      <Sheet
        opened={editing}
        onClose={onCancel}
        title={label}
        size="xl"
        footer={
          <>
            <Button variant="default" onClick={onCancel}>
              {t("common.cancel")}
            </Button>
            <Button onClick={onCommit}>{t("common.save")}</Button>
          </>
        }
      >
        {children}
      </Sheet>
    </Box>
  );
}

/**
 * A titled section: its position, its name, and what it holds, over a rule. An untitled one is its fields alone.
 *
 * The heading replaces a boxed fieldset because a form is read down a column,
 * and a border drawn around every group turns that column into a stack of
 * boxes to enter and leave. It still hides itself when every field inside was
 * filtered out, so a group that claims nothing leaves no empty heading.
 */
function NumberedSection({
  n,
  title,
  description,
  disabled,
  children,
}: {
  n: string;
  title: string;
  description?: string;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  const body = useRef<HTMLDivElement>(null);
  const [empty, setEmpty] = useState(false);
  useLayoutEffect(() => {
    setEmpty((body.current?.childElementCount ?? 0) === 0);
  });
  return (
    <Fieldset
      variant="unstyled"
      disabled={disabled}
      style={empty ? { display: "none" } : undefined}
    >
      {/* Headed by its title alone: the sections of a form are groups to scan,
          not steps to take in order, so they carry no numbers. A section with no
          title has no heading: the one section of a dialog's form, which the
          dialog's own title already names. */}
      {title ? (
        <Group
          gap="2px 10px"
          align="baseline"
          wrap="wrap"
          pb={8}
          mb={14}
          className="bb-rule-under"
          data-section={n}
        >
          <Text fz={13.5} fw={600}>
            {title}
          </Text>
          {description && (
            // Too long to stand beside the title, it goes under it, whole.
            <Text fz={12} c="var(--bb-faint)">
              {description}
            </Text>
          )}
        </Group>
      ) : null}
      <div ref={body}>{children}</div>
    </Fieldset>
  );
}

/** One resolved form section: an authored `FieldGroup` with its fields looked up. */

/** Extra submit metadata so callers can send only what the user changed (PATCH). */
export interface SubmitContext {
  /** Field names the user actually edited (React Hook Form dirty tracking). */
  dirtyFields: string[];
}

function emptyFor(meta: FieldMeta): unknown {
  // A schema `.default(...)` is the most accurate seed (e.g. `sort_order` → 0,
  // `status` → 'active'), and crucially keeps the value's TYPE correct.
  // A decimal's default is the string the service would write ("0"); the
  // number input, and every molecule reading the form, holds the number.
  if (meta.defaultValue !== undefined)
    return meta.kind === "number"
      ? (asNumber(meta.defaultValue) ?? meta.defaultValue)
      : meta.defaultValue;
  switch (meta.kind) {
    case "boolean":
      return false;
    case "enum":
      // A choice the record must have starts on its first option. An optional
      // one starts unset: seeded with its first option, an empty blood type read
      // as "A" on the record, and a create that skipped it would save "A".
      return meta.required ? (meta.enumValues?.[0] ?? "") : undefined;
    case "number":
      // No default → leave unset (NumberInput still shows its `min`/0). Never
      // seed "" — `z.number()` rejects a string ("Expected number, received
      // string") and silently blocks submit for any untouched number field.
      return undefined;
    case "json":
      // Hidden record fields (e.g. required `metadata: z.record()`) aren't
      // rendered, so seed a valid empty object — a "" default fails `z.record()`
      // validation and silently blocks submit.
      return {};
    default:
      return "";
  }
}

/** Default values cover ALL schema fields (including the hidden id for
 * update), seeded from `initial`, so non-edited values are still submitted. */
function buildValues(all: FieldMeta[], initial?: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const m of all) {
    const v = initial?.[m.name];
    if (v === undefined || v === null) {
      out[m.name] = emptyFor(m);
      continue;
    }
    // A decimal arrives from the wire as a string (see `asNumber`). Seeding that
    // string would make the field invalid before it was touched, show its full
    // stored precision in the input, and count as dirty against a number the
    // moment anything else on the form changed. A value that is not a number at
    // all is left as it came, so its own validator can say so.
    out[m.name] = m.kind === "number" ? (asNumber(v) ?? v) : v;
  }
  return out;
}

/**
 * The schema a form checks its values with: the generated one, with each json field that its resource draws
 * with an input of its own (`descriptor.fields[].input`) taking any value, since the generator reads every json
 * field as an object and such an input often holds a list. The input and the service check that field.
 */
export function ownInputJsonLoose(
  schema: ZodTypeAny,
  metas: readonly FieldMeta[],
  descriptor: Pick<AnyResourceDescriptor, "fields">,
): ZodTypeAny {
  const own = fieldsWithInput(descriptor);
  const loose = metas.filter((m) => m.kind === "json" && own.has(m.name)).map((m) => m.name);
  const extend = (
    schema as unknown as { extend?: (shape: Record<string, ZodTypeAny>) => ZodTypeAny }
  ).extend;
  if (loose.length === 0 || typeof extend !== "function") return schema;
  return extend.call(schema, Object.fromEntries(loose.map((name) => [name, z.any()])));
}

/**
 * Generic CRUD form. Fields and validation are derived from the GENERATE
 * schema (create/update). `readOnly` is used by the detail (show) page. The
 * submit button is placed by the page via `form={formId}`.
 */
export function CrudForm({
  descriptor,
  mode,
  initial,
  readOnly,
  inline,
  compact = false,
  cards = false,
  said,
  changes,
  nameOf,
  onCommit,
  onSubmit,
  formId = "crud-form",
  serverErrors,
  onServerErrorsPlaced,
  onDirtyChange,
  onValuesChange,
}: CrudFormProps) {
  const t = useT();
  // A record read in place goes through `recordSchemaOf`: a verbs-only record still lists its fields.
  const schema =
    mode === "create"
      ? descriptor.schema.create
      : inline
        ? recordSchemaOf(descriptor)
        : descriptor.schema.update;
  const allMetas = useMemo(() => deriveFields(schema), [schema]);
  // The session's grants, so the field-permission gating below (and inside
  // editableFieldsOf / buildSections, which read the same store) re-derives
  // when the signed-in caller changes.
  const grants = useCallerGrants((s) => s.grants);
  // biome-ignore lint/correctness/useExhaustiveDependencies: editableFieldsOf gates fields on the grants store
  const editable = useMemo(() => editableFieldsOf(descriptor), [descriptor, grants]);

  // What a cascade may leave empty. Not from the schema above — `schema.update`
  // reports every field optional, since there "absent" means "leave this alone".
  const requiredFields = useMemo(() => requiredFieldsOf(descriptor), [descriptor]);
  // A create or edit form in the product's chosen layout (`setFormLayout`); the record screen keeps its rows.
  const labelLeft = !inline && formLayout() === "label-left";
  // A field the caller lacks the permission to read never renders: the service
  // redacts it to null and refuses a write naming it, so an input here would
  // only collect a refusal.
  // A record read in place keeps its plumbing out of sight: a key that names no record it can show,
  // the version counter and a morph type (`rawFields.ts`). A form being filled in still has them.
  // biome-ignore lint/correctness/useExhaustiveDependencies: gating reads the grants store, not the grants variable
  const visible = useMemo(() => {
    // In place, an empty value nobody can fill in here and a fact the screen already says are left out
    // (`recordSheet.ts`), so a record never lists a run of dashes.
    if (inline) {
      const none = new Set<string>();
      return readableFieldsOf(descriptor, allMetas).filter((m) =>
        showsInDetails(m.name, initial?.[m.name], editable, said ?? none),
      );
    }
    const names = allMetas.map((m) => m.name);
    return formFields(allMetas, fieldsWithInput(descriptor)).filter(
      (m) =>
        callerCanRead(descriptor, m.name) &&
        !(
          inline && isRawField(descriptor, m.name, names, () => !!resolveRelation(descriptor, m))
        ) &&
        // A place set by dragging (`reorder`) is read on the record, never asked for in a form.
        !(!inline && descriptor.reorder?.field === m.name),
    );
  }, [allMetas, descriptor, grants, inline, initial, editable, said]);
  const overrides = useMemo(
    () => new Map((descriptor.fields ?? []).map((f) => [f.field, f])),
    [descriptor.fields],
  );

  const values = useMemo(() => buildValues(allMetas, initial), [allMetas, initial]);

  // Validation reads the wire's numbers as numbers. The schema is the generated
  // one, untouched; only what is handed to it is normalised, so nothing here can
  // widen what the entity actually accepts — a field the schema calls a number is
  // still rejected when the text in it is not one.
  const numericFields = useMemo(
    () => new Set(allMetas.filter((m) => m.kind === "number").map((m) => m.name)),
    [allMetas],
  );
  // The numbers the service keeps exact: validated as the decimal string they
  // are, and handed on as one (the schema's own output) rather than a float.
  const decimalFields = useMemo(
    () => new Set(allMetas.filter((m) => m.decimal).map((m) => m.name)),
    [allMetas],
  );
  // What the schema itself requires, per the form's own mode — so an update,
  // where every field is optional because absent means "leave this alone",
  // requires nothing and keeps sending only what was edited.
  const requiredBySchema = useMemo(
    () => new Set(allMetas.filter((m) => m.required).map((m) => m.name)),
    [allMetas],
  );
  // An optional reference or date left empty is submitted as cleared, not as
  // the malformed `""` its input holds.
  const blankStandIns = useMemo(() => optionalBlankStandIns(schema), [schema]);
  // A json field drawn with an input of its resource's own (a list of choices) holds what that input holds,
  // often a list, where the generated schema reads every json field as an object. That input and the service
  // check it; the rest of the record is checked by the schema as generated.
  const checked = useMemo(
    () => ownInputJsonLoose(schema, allMetas, descriptor),
    [schema, allMetas, descriptor],
  );
  const resolver = useMemo<Resolver<Record<string, unknown>>>(() => {
    const make = (target: ZodTypeAny) =>
      schemaResolver<Record<string, unknown>>(target, (v) =>
        blankOptionals(
          dropRequiredBlanks(normalizeNumbers(v, numericFields, decimalFields), requiredBySchema),
          blankStandIns,
        ),
      );
    const full = make(checked);
    // A field drawn only for some answers (`when`) is not checked while it is not drawn: a required one the
    // person cannot see would otherwise hold the form back with a refusal shown nowhere. It is not sent either
    // (see `submit`).
    const conditional = (descriptor.fields ?? []).filter((o) => o.when);
    const omit = (checked as unknown as { omit?: (mask: Record<string, true>) => ZodTypeAny }).omit;
    if (!conditional.length || typeof omit !== "function") return full;
    const shape = (checked as unknown as { shape?: Record<string, unknown> }).shape ?? {};
    const narrowed = new Map<string, Resolver<Record<string, unknown>>>();
    return (values, context, options) => {
      const hidden = conditional
        .filter((o) => o.field in shape && !o.when?.(values))
        .map((o) => o.field)
        .sort();
      if (!hidden.length) return full(values, context, options);
      const key = hidden.join(",");
      let resolve = narrowed.get(key);
      if (!resolve) {
        resolve = make(omit.call(checked, Object.fromEntries(hidden.map((f) => [f, true]))));
        narrowed.set(key, resolve);
      }
      return resolve(values, context, options);
    };
  }, [checked, numericFields, decimalFields, requiredBySchema, blankStandIns, descriptor.fields]);

  const {
    control,
    handleSubmit,
    watch,
    setValue,
    getValues,
    getFieldState,
    reset,
    resetField,
    trigger,
    setError,
    formState: { dirtyFields },
  } = useForm({
    resolver,
    values,
    // Validate a field when it is left, not only when the form is submitted, so
    // a required field you tabbed past says so at the field rather than after
    // you reach for the button. `onTouched` waits for a first blur — validating
    // from the first keystroke would mark a field you have only started filling
    // in as wrong. Re-validation then follows every change, so the message
    // clears as the field is fixed.
    mode: "onTouched",
  });

  // Whether anything was typed, for a page that warns before it is left; a derived value set without marking the
  // field changed does not count.
  const dirty = Object.values(dirtyFields).some(Boolean);
  useEffect(() => onDirtyChange?.(dirty), [onDirtyChange, dirty]);

  // What is filled in, for a page that follows it beside the form.
  useEffect(() => {
    if (!onValuesChange) return;
    onValuesChange(getValues());
    const sub = watch((values) => onValuesChange(values as Record<string, unknown>));
    return () => sub.unsubscribe();
  }, [onValuesChange, watch, getValues]);

  // A new record's address name follows its name (`derived`) until the person types one of their own: set
  // without marking it changed, so their own typing is what stops it.
  const derivations = useMemo(
    () => (mode === "create" && !inline && !readOnly ? derivationsOf(descriptor, allMetas) : []),
    [mode, inline, readOnly, descriptor, allMetas],
  );
  useEffect(() => {
    if (derivations.length === 0) return;
    const sub = watch((all, info) => {
      for (const rule of derivations) {
        if (info?.name !== rule.from || getFieldState(rule.field).isDirty) continue;
        const next = deriveText(String(all[rule.from] ?? ""), rule.style);
        if (getValues(rule.field) === next) continue;
        setValue(rule.field, next, { shouldDirty: false, shouldValidate: false });
      }
    });
    return () => sub.unsubscribe();
  }, [derivations, watch, getFieldState, getValues, setValue]);
  const derivedFrom = useMemo(
    () => new Map(derivations.map((r) => [r.field, r.from])),
    [derivations],
  );

  // The form's values, read while a field is drawn only for some of them (`when`): a choice of type shows or
  // hides the fields that belong to it as it changes.
  const conditional = useMemo(
    () => (descriptor.fields ?? []).some((f) => f.when),
    [descriptor.fields],
  );
  const watchedValues = conditional ? (watch() as Record<string, unknown>) : undefined;

  // The sections are built where the record screen builds them too, so a form
  // and the record it creates cannot drift into different shapes.
  // biome-ignore lint/correctness/useExhaustiveDependencies: buildSections gates fields on the grants store
  const sections = useMemo(
    () => buildSections(descriptor, visible, allMetas),
    [descriptor, visible, allMetas, grants],
  );

  // The fields the form draws, which are the only places an error can be read:
  // the authored sections' fields, or the default column, less any a resource
  // hides.
  const shownFields = useMemo(() => {
    const drawn = sections
      ? sections.groups.flatMap((s) => [...s.metas, ...s.rows.flatMap((r) => r.metas)])
      : visible;
    return new Set(drawn.map((m) => m.name).filter((n) => !overrides.get(n)?.hidden));
  }, [sections, visible, overrides]);

  // Read through a ref so a caller's inline callback does not re-run the effect.
  const placedRef = useRef(onServerErrorsPlaced);
  placedRef.current = onServerErrorsPlaced;

  useEffect(() => {
    if (!serverErrors) return;
    const placed: string[] = [];
    for (const [name, message] of Object.entries(serverErrors)) {
      // An error put on a field nobody sees is an error lost: it is left for
      // the caller to say instead.
      if (!shownFields.has(name)) continue;
      placed.push(name);
      setError(name, { type: "server", message }, { shouldFocus: placed.length === 1 });
    }
    // An inline field closes when its edit is committed; a refused one opens
    // again, holding what was typed, so its error is read beside the input.
    // Only that one field is open, so only its error is in view.
    if (inline && placed[0]) setEditing(placed[0]);
    placedRef.current?.(inline ? placed.slice(0, 1) : placed);
  }, [serverErrors, shownFields, setError, inline]);

  // Cascading references (`dependsOn` in the entity's FieldGroups): map each FK
  // field to the parent it depends on, and the reverse (parent → its children).
  const relationDeps = useMemo(() => {
    const m = new Map<string, string>();
    for (const g of descriptor.groups ?? [])
      for (const item of groupFields(g.fields))
        if (typeof item !== "string" && item.dependsOn) m.set(item.name, item.dependsOn);
    return m;
  }, [descriptor.groups]);

  // field → every field that (transitively) depends on it. Changing a country
  // clears its province AND that province's city in one pass.
  const descendantsOf = useMemo(() => buildDescendants(relationDeps), [relationDeps]);

  // When a parent FK changes, null its whole descendant subtree. Guarded on a
  // present, non-empty value → no loop; the initial `values` reset (name ===
  // undefined) is ignored so loading an existing record doesn't wipe its FKs.
  //
  // A form clears as you go, because nothing is written until you submit and the
  // subtree has to be visibly empty for you to refill it. The record screen
  // instead clears at the moment it writes (`commitField`), so that a field you
  // opened and then abandoned leaves the record exactly as it was.
  useEffect(() => {
    if (inline || descendantsOf.size === 0) return;
    const sub = watch((_all, info) => {
      const changed = info?.name;
      if (!changed) return;
      for (const child of descendantsOf.get(changed) ?? []) {
        // Clear to `null` (not ""): Mantine's <Select> only drops its displayed
        // selection on a nullish value, so the child visually resets to empty and
        // the user re-picks from scratch.
        if (getValues(child) != null && getValues(child) !== "")
          setValue(child, null, { shouldDirty: true, shouldValidate: false });
      }
    });
    return () => sub.unsubscribe();
  }, [inline, watch, getValues, setValue, descendantsOf]);

  // Surface validation failures so a blocked submit is never silent — Zod errors
  // otherwise just stop `handleSubmit` from calling `onSubmit` with no feedback.
  const onInvalid = (errors: FieldErrors) => {
    const names = Object.keys(errors)
      .map((f) => fieldLabel(descriptor, f))
      .join(", ");
    notifications.show({
      color: "red",
      title: t("form.invalid.title"),
      message: names ? t("form.invalid.fields", { names }) : t("form.invalid.some"),
    });
  };

  const submit = onSubmit
    ? handleSubmit(async (raw) => {
        // A field the caller lacks the permission to read was never offered,
        // so whatever it holds is a seed (the server's redacted null), not an
        // answer — and the service refuses a write naming it. Leave it out.
        const v = { ...raw };
        for (const name of Object.keys(descriptor.fieldPermissions ?? {})) {
          if (!callerCanRead(descriptor, name)) delete v[name];
        }
        // A field drawn only for some answers (`when`) and not drawn for these is not sent: a unit kept from a
        // number type is no answer for a text one.
        for (const o of descriptor.fields ?? []) {
          if (o.when && !o.when(raw)) delete v[o.field];
        }
        onSubmit(v, { dirtyFields: Object.keys(dirtyFields).filter((k) => dirtyFields[k]) });
      }, onInvalid)
    : (e: React.FormEvent) => e.preventDefault();

  // Almost every entity carries a server-maintained `metadata` audit blob (237 of
  // 240), and no resource config would sensibly opt out of showing it — so the engine
  // attaches the panel itself instead of making 237 configs repeat the declaration.
  // Skipped when a group already claims `metadata` (an explicit config wins) and when
  // the record has nothing recorded yet, so a create form shows no empty section.
  const auditBind = useMemo(() => {
    const claimed = (descriptor.groups ?? []).some((g) =>
      groupFields(g.fields).some((f) => fieldNameOf(f) === "metadata"),
    );
    if (claimed || !allMetas.some((m) => m.name === "metadata")) return undefined;
    return auditEntries(initial?.metadata).length ? { metadata: "metadata" } : undefined;
  }, [descriptor.groups, allMetas, initial]);

  // Which field is open for editing, when the screen edits one at a time.
  const [editing, setEditing] = useState<string | null>(null);

  /**
   * An inline edit that is not allowed to be written yet.
   *
   * A cascade empties the levels under the one that changed, and a level the
   * schema declares required cannot be written empty — the service rejects the
   * null, and it is right to. So the edit is HELD instead: the fields it will
   * write are remembered, the ones still needing a value are named on screen, and
   * one write goes out when the last of them is filled.
   *
   * Nothing has reached the server while this is set, which is the point: the
   * record keeps the placement it had until there is a complete one to replace it.
   */
  const [staged, setStaged] = useState<{
    /** the field whose change started this, named in the confirmation at the end. */
    origin: string;
    /** everything the eventual write will carry. */
    fields: string[];
    /** those of them that are required and still empty. */
    awaiting: string[];
  } | null>(null);

  /**
   * Commit one field.
   *
   * Validated against the same schema the whole form uses, so a value the server
   * would reject never leaves the screen — an invalid field stays open with its
   * own error showing. An untouched field writes nothing: leaving a row you only
   * looked at must not count as a change.
   */
  async function commitField(name: string) {
    if (!(await trigger(name))) return;

    // Committing one of the fields a held edit is waiting on continues that edit
    // rather than starting a new one. Any other field is its own write, and goes
    // out immediately even while an edit is held.
    const continuing = staged?.fields.includes(name) ?? false;
    if (!dirtyFields[name] && !continuing) {
      setEditing(null);
      return;
    }

    // What this write will carry: the field just edited, whatever a cascade
    // orphaned, and whatever a held edit already had in hand.
    const fields = new Set<string>(continuing ? (staged?.fields ?? []) : []);
    fields.add(name);
    // A cascading reference is only as good as what it writes. Moving a record's
    // country leaves its province, city and district pointing outside it, so they
    // are emptied here and travel in the same write — a screen that blanked them
    // without saying so would show a record the server does not have.
    for (const child of descendantsOf.get(name) ?? []) {
      if (isBlank(getValues(child))) continue;
      // Not dirty: the clear is part of this write, not a further pending edit.
      setValue(child, null, { shouldDirty: false, shouldValidate: false });
      fields.add(child);
    }

    // A required field cannot be written empty. Sending the null anyway is what
    // produced "invalid type: null, expected a formatted UUID string" — the
    // service refusing a value its own schema forbids. So the edit waits here
    // until every level it emptied has a value again.
    const awaiting = [...fields].filter((f) => requiredFields.has(f) && isBlank(getValues(f)));
    if (awaiting.length) {
      setStaged({
        origin: continuing ? (staged?.origin ?? name) : name,
        fields: [...fields],
        awaiting,
      });
      // Open the next one to fill, so completing the placement is one motion
      // rather than a hunt. Only when this commit made progress: reopening the
      // field someone just left empty would trap them in it.
      setEditing(awaiting.includes(name) ? null : (awaiting[0] ?? null));
      return;
    }

    const changes: Record<string, unknown> = {};
    for (const f of fields) {
      const v = getValues(f) ?? null;
      // The input holds a number; the service keeps the decimal exact.
      changes[f] = decimalFields.has(f) && v !== null ? (decimalString(v) ?? v) : v;
    }
    const origin = continuing ? (staged?.origin ?? name) : name;
    setStaged(null);
    setEditing(null);
    onCommit?.(origin, changes);
  }

  /**
   * Commit several fields as one write: a molecule that owns a group (a latitude and a longitude) sets them, then
   * asks for them to be saved together. Checked against the schema like any one field; nothing is written when
   * none of them changed.
   */
  async function commitFields(names: string[]) {
    if (!(await trigger(names))) return;
    if (!names.some((n) => dirtyFields[n])) return;
    const changes: Record<string, unknown> = {};
    for (const n of names) changes[n] = getValues(n) ?? null;
    onCommit?.(names[0] ?? "", changes);
  }

  /** Abandon a held edit: every field it touched goes back to what the record
   *  says, which is still what the server holds. */
  function discardStaged() {
    if (!staged) return;
    // `reset`, not a field-by-field `resetField`: the inline screen mounts a
    // field's input only while that field is open, and `resetField` does nothing
    // for a field RHF never registered — so a level nobody opened would keep the
    // null the cascade gave it. Resetting to the record's own values puts every
    // level back at once and clears the edit's dirty state with it.
    reset(values);
    setStaged(null);
    setEditing(null);
  }

  function cancelField(name: string) {
    // While an edit is held, putting one of its fields back on its own would show
    // a city belonging to a province that is no longer selected. The way out of a
    // held edit is Discard, which puts all of it back together.
    if (!staged?.fields.includes(name)) resetField(name);
    setEditing(null);
  }

  function renderOne(meta: FieldMeta, token?: string) {
    const o = overrides.get(meta.name);
    if (o?.hidden) return null;
    if (o?.when && !o.when(watchedValues ?? {})) return null;
    // Belt-and-braces over the section/visible filtering: a field the caller
    // cannot read never draws, whatever path handed its meta in.
    if (!callerCanRead(descriptor, meta.name)) return null;
    // On the record, a field is edited in place only when the same rule that
    // governs list cells and bulk edit allows it (`editableFieldsOf`): a verb-only
    // status or a read-only field reads as its value and is not offered.
    const fixed = readOnly || (inline && !editable.has(meta.name));
    const label = o?.label ?? fieldLabel(descriptor, meta.name);
    const from = derivedFrom.get(meta.name);
    const hint = from
      ? t("form.derived.hint", { from: fieldLabel(descriptor, from).toLowerCase() })
      : o?.hint
        ? t(o.hint as MessageKey)
        : fieldHint(meta);
    const baseRelation = resolveRelation(descriptor, meta, o?.relation);
    const dependsOn = relationDeps.get(meta.name);
    const props = {
      control,
      name: meta.name,
      label,
      meta,
      disabled: fixed,
      options: o?.options,
      resource: descriptor.name,
      relation: baseRelation && dependsOn ? { ...baseRelation, dependsOn } : baseRelation,
    };
    // Precedence: descriptor override > group token > domain-regex/kind switch.
    const Pinned = o?.input ?? resolveInputToken(token);
    const input = Pinned ? <Pinned {...props} /> : renderField(props);
    // A Markdown field (pinned to a Markdown input, or formatted as Markdown) reads formatted, edited in a dialog.
    const markdown =
      (token !== undefined && MARKDOWN_INPUT_TOKENS.has(token)) ||
      descriptor.formats?.[meta.name] === "markdown";
    if (inline && markdown)
      return (
        <MarkdownRow
          key={meta.name}
          label={label}
          hint={hint}
          editing={editing === meta.name}
          readOnly={fixed}
          lockedWhy={fixed && !readOnly ? whyReadOnly(descriptor, meta.name) : undefined}
          onEdit={() => setEditing(meta.name)}
          onCommit={() => commitField(meta.name)}
          onCancel={() => cancelField(meta.name)}
          compact={compact}
          display={<MarkdownValue control={control} name={meta.name} />}
        >
          {input}
        </MarkdownRow>
      );
    if (!inline && labelLeft)
      return (
        <LabelLeftRow
          key={meta.name}
          label={label}
          hint={hint}
          required={requiredFields.has(meta.name)}
          width={o?.width}
          stacked={o?.stacked}
        >
          {input}
        </LabelLeftRow>
      );
    if (!inline)
      return (
        <div key={meta.name}>
          {input}
          {hint && (
            <Text fz={11} c="var(--bb-faint)" mt={4} style={{ lineHeight: 1.35 }}>
              {hint}
            </Text>
          )}
        </div>
      );
    return (
      <InlineRow
        key={meta.name}
        label={label}
        hint={hint}
        editing={editing === meta.name}
        readOnly={fixed}
        onEdit={() => setEditing(meta.name)}
        onCommit={() => commitField(meta.name)}
        onCancel={() => cancelField(meta.name)}
        compact={compact}
        detail={cards}
        lockedWhy={fixed && !readOnly ? whyReadOnly(descriptor, meta.name) : undefined}
        history={
          changes?.[meta.name]?.length
            ? {
                changes: changes[meta.name],
                nameOf:
                  nameOf ?? ((a) => (a === "system" ? t("form.history.system") : a.slice(0, 8))),
                // An earlier value reads the way the field reads its value now: a
                // reference by the name of what it pointed at, the rest as a cell.
                render: (v) =>
                  baseRelation && typeof v === "string" ? (
                    <ReferenceValue resource={baseRelation.resource} id={v} variant="inline" />
                  ) : meta.kind === "enum" ? (
                    // A choice as words, not as the pill its cell draws: a pill
                    // struck through reads as a symbol, not as what it was.
                    valueWord(descriptor, meta.name, v)
                  ) : (
                    defaultCell(meta, v, undefined, descriptor.formats?.[meta.name], descriptor)
                  ),
              }
            : undefined
        }
        display={
          <InlineValue
            control={control}
            meta={meta}
            format={descriptor.formats?.[meta.name]}
            resource={descriptor.name}
            // The same target the field's own picker edits, so the value shown and
            // the options offered can never point at different resources.
            relation={baseRelation}
          />
        }
      >
        {input}
      </InlineRow>
    );
  }

  /**
   * The record screen's compact sheet: two fields a row, split by hairlines (the
   * grid's 1px gap over a rule-coloured ground), a long text across both. A short
   * field left alone on its row takes the whole row, so no empty cell shows.
   * A render function, not a component: declared inside the form, a component
   * would remount its fields on every render and drop the focus mid-edit.
   */
  function compactSheet(metas: readonly FieldMeta[]) {
    const shown = metas.filter((m) => !overrides.get(m.name)?.hidden);
    const wide = shown.map((m) => m.kind === "text" || m.kind === "json");
    let col = 0;
    shown.forEach((_m, i) => {
      if (wide[i]) {
        if (col === 1) wide[i - 1] = true;
        col = 0;
      } else col ^= 1;
    });
    if (col === 1 && shown.length) wide[shown.length - 1] = true;
    return (
      <Box
        style={{
          display: "grid",
          // Two columns only while each gets 320px; a narrower record column
          // (the record beside its context rail) keeps one field a row rather
          // than cutting its values short. Never more than two, and never wider
          // than the card: on a phone the one column is the card's own width, so
          // the rules between rows stop at the same inset on both sides.
          gridTemplateColumns:
            "repeat(auto-fit, minmax(min(100%, max(320px, calc((100% - 1px) / 2))), 1fr))",
          gap: 1,
          background: "var(--bb-rule)",
          borderBlock: "1px solid var(--bb-rule)",
        }}
      >
        {shown.map((m, i) => (
          <Box key={m.name} style={{ gridColumn: wide[i] ? "1 / -1" : undefined, minWidth: 0 }}>
            {renderOne(m, sections?.tokens.get(m.name))}
          </Box>
        ))}
      </Box>
    );
  }

  /** A section is drawn by its molecule when it declares a resolvable one, else by
   *  the per-field grid. An unknown token falls through to the grid rather than
   *  rendering nothing, so a typo costs layout, never data. */
  function renderSection(s: FormSection) {
    const Molecule =
      inline && drawsAsFieldsInline(s.component) ? undefined : resolveMoleculeToken(s.component);
    if (Molecule)
      return (
        <Molecule
          control={control}
          bind={s.bind}
          fields={s.metas}
          metas={Object.fromEntries(s.metas.map((m) => [m.name, m]))}
          descriptor={descriptor}
          // A molecule owns a whole section, so there is no field-at-a-time
          // commit to hang on it — inline, it shows its values rather than
          // offering edits nothing would save, unless it is one that saves its
          // own fields together (`commitFields`).
          disabled={readOnly || (inline && !editsInline(s.component))}
          commit={inline && !readOnly && editsInline(s.component) ? commitFields : undefined}
        />
      );
    if (inline && compact) return compactSheet(s.rows.flatMap((r) => r.metas));
    // A row per authored row: one field wide unless the group asked for a pair.
    // Inline, the rule between rows belongs to the row and not to the fields in
    // it — drawn per field it breaks at the gap between a pair, and the first one
    // lands on top of the rule already under the section heading.
    // Label-left rows are one field each: the label column is the row's own, so a pair would read as one field.
    if (labelLeft)
      return (
        <>
          {s.rows.flatMap((row) =>
            row.metas.map((meta) => renderOne(meta, sections?.tokens.get(meta.name))),
          )}
        </>
      );
    return (
      <Stack gap={inline ? 0 : "md"}>
        {s.rows.map((row, i) => (
          <SimpleGrid
            key={row.metas.map((m) => m.name).join("+")}
            cols={{ base: 1, sm: row.metas.length }}
            spacing={inline ? 24 : "md"}
            style={inline && i > 0 ? { borderTop: "1px solid var(--bb-rule-soft)" } : undefined}
          >
            {row.metas.map((meta) => renderOne(meta, sections?.tokens.get(meta.name)))}
          </SimpleGrid>
        ))}
      </Stack>
    );
  }

  const AuditMolecule = auditBind ? resolveMoleculeToken("audit-panel") : undefined;

  return (
    <form id={formId} onSubmit={submit} className="bb-form-fields">
      {/* A form is filled down a column, so the column is given a width the eye
          can track instead of stretching a lone input across the panel. The
          record screen sets its own width — its rows are label and value, not
          a field to type into. */}
      <Stack gap={labelLeft ? 20 : "lg"} maw={inline || labelLeft ? undefined : 760}>
        {/* A held edit has to say so. Nothing has been written, the record still
            holds its old placement, and the only way anyone can know that is if
            the screen says it plainly and names what is missing. */}
        {staged && (
          <Alert
            color="yellow"
            variant="light"
            title={t("form.staged.title")}
            styles={{ title: { fontWeight: 600 } }}
          >
            <Group justify="space-between" align="flex-start" gap="md" wrap="nowrap">
              <Text fz={13}>
                {t("form.staged.body", {
                  origin: fieldLabel(descriptor, staged.origin),
                  fields: staged.awaiting.map((f) => fieldLabel(descriptor, f)).join(", "),
                  count: staged.awaiting.length,
                })}
              </Text>
              <Button size="compact-xs" variant="default" onClick={discardStaged}>
                {t("form.staged.discard")}
              </Button>
            </Group>
          </Alert>
        )}
        {inline && cards ? (
          (sections
            ? sections.groups
            : [{ title: "", description: undefined, rows: [{ metas: visible }] }]
          ).map((g) => (
            <section key={g.title || "fields"} className="bb-detail-card">
              {g.title ? (
                <header className="bb-detail-card-head">
                  <h2>{g.title}</h2>
                </header>
              ) : null}
              <div className="bb-detail-card-body">
                {g.rows.flatMap((r) =>
                  r.metas.map((meta) => renderOne(meta, sections?.tokens.get(meta.name))),
                )}
              </div>
            </section>
          ))
        ) : sections && labelLeft ? (
          sections.groups.map((s) => (
            <LabelLeftCard key={s.title} title={s.title} description={s.description}>
              {renderSection(s)}
            </LabelLeftCard>
          ))
        ) : !sections && labelLeft ? (
          <LabelLeftCard>{visible.map((meta) => renderOne(meta))}</LabelLeftCard>
        ) : sections ? (
          sections.groups.map((s) => (
            <NumberedSection
              key={s.title}
              n={s.n}
              title={s.title}
              description={s.description}
              disabled={readOnly}
            >
              {renderSection(s)}
            </NumberedSection>
          ))
        ) : // No authored groups: the same single column, with no headings over it.
        // On the record screen, the same hairline sheet a grouped record gets.
        inline && compact ? (
          compactSheet(visible)
        ) : (
          <Stack gap={inline ? 0 : "md"}>{visible.map((meta) => renderOne(meta))}</Stack>
        )}
        {/* Inline, the record screen places the audit trail itself — it belongs
            under the record, not inside its details. */}
        {!inline && AuditMolecule && auditBind && (
          <Fieldset legend={t("form.audit")} variant="default">
            <AuditMolecule
              control={control}
              bind={auditBind}
              fields={[]}
              metas={{}}
              descriptor={descriptor}
              disabled
            />
          </Fieldset>
        )}
      </Stack>
    </form>
  );
}
