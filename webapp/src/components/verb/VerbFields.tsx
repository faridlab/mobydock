import {
  Button,
  Checkbox,
  FileInput,
  type FileInputProps,
  Group,
  NumberInput,
  Radio,
  Select,
  Stack,
  Textarea,
  TextInput,
} from "@mantine/core";
import { DateInput, DateTimePicker } from "@mantine/dates";
import { useDebouncedValue } from "@mantine/hooks";
import { useQuery } from "@tanstack/react-query";
import dayjs from "dayjs";
import { useEffect, useMemo, useRef, useState } from "react";
import { sizeInWords } from "@/components/form/dropzoneRules";
import { useResourceList } from "@/crud/hooks";
import { getResource } from "@/crud/registry";
import type { FilterSpec } from "@/crud/types";
import { getErrorMessage } from "@/lib/api/client";
import { camelToSnake } from "@/lib/casing";
import { parseTypedDate } from "@/lib/dates/parseTypedDate";
import { useLocale, useT } from "@/lib/i18n";
import { shrinkToFit } from "@/lib/image/resizeImage";

/**
 * The form a verb needs before it can run: an offer's salary and start date, a
 * promotion's new level, an offboarding's last day.
 *
 * The generic create screen cannot collect these — the verb is not a table
 * write, and its body is not a row. So each action declares the few facts its
 * verb asks for, in fill order, and these render them one per row: in the
 * People desk's drawer (`VerbDrawer`) and in a record's own actions alike.
 *
 * Deliberately small: text, long text, a date, a number or an amount, a fixed
 * choice (a list, or a few cards side by side each with a line that explains it), a reference picked by name, an
 * employee found by search, a yes/no, a file.
 * A body that holds a `File` is sent as multipart form data (`toFormData` in `crud/verbCall.ts`).
 * Anything richer is a screen of its own, not a field kind here.
 */

export type VerbFieldKind =
  | "text"
  | "textarea"
  | "date"
  | "datetime"
  | "number"
  | "money"
  | "select"
  | "choice"
  | "ref"
  | "employee"
  | "check"
  | "file";

/**
 * The instant a date-time picker produced, as the verb takes it (RFC 3339). A
 * day picked into an empty field lands on midnight; it starts at the working
 * day's start (09:00) instead. Once the field holds a time, it is kept as
 * picked, so midnight can still be chosen on purpose.
 */
export function pickedInstant(picked: string | Date, hadValue: boolean): string {
  const at = dayjs(picked);
  const atMidnight = at.hour() === 0 && at.minute() === 0;
  return (!hadValue && atMidnight ? at.hour(9) : at).toISOString();
}

export interface VerbField {
  /** Body key, in the casing the verb speaks. */
  key: string;
  label: string;
  kind: VerbFieldKind;
  required?: boolean;
  hint?: string;
  /** The value the field opens with (a unit count of 1, a method pre-chosen); what a person types replaces it. */
  defaultValue?: unknown;
  placeholder?: string;
  /** `number`: may go below zero (a balance taken back). */
  signed?: boolean;
  /** `number`: halves allowed (half a day of leave). */
  decimal?: boolean;
  /**
   * `select` and `choice`: the fixed choices. A `choice` draws each as a card to pick, with its `description`
   * (what picking it means: "Refund Rp 40.000 straight to the buyer") under the label.
   */
  options?: { value: string; label: string; description?: string }[];
  /**
   * `select`: choices the service decides, read when the form opens (the pickup slots a carrier offers today).
   * A failed read leaves the field empty with the reason as its error; `options` is then unused.
   */
  loadOptions?: () => Promise<{ value: string; label: string }[]>;
  /** `ref`: the registry resource picked from, and the field its rows read as. */
  resource?: string;
  labelField?: string;
  /** `ref`: fields read for the label, when it is more than one field. */
  reads?: string[];
  labelOf?: (row: Record<string, unknown>) => string;
  /** `ref`: narrow the choices (only active accounts, only this onboarding's owner…). */
  filters?: FilterSpec[];
  /** `file`: the largest the service takes; a bigger one is refused here, in MB. */
  maxBytes?: number;
  /** `file`: a photo over `maxBytes` is first drawn smaller, its longer side at most this many pixels. */
  shrinkTo?: number;
}

export type VerbValues = Record<string, unknown>;

const empty = (v: unknown) => v == null || v === "" || (typeof v === "number" && Number.isNaN(v));

/** The fields a submit is still waiting on — named, so the button can say why it is off. */
export function missingFields(fields: VerbField[], values: VerbValues): string[] {
  return fields.filter((f) => f.required && empty(values[f.key])).map((f) => f.label);
}

/** Values as the verb takes them: blanks dropped, so an optional field left empty is absent. */
export function bodyOf(fields: VerbField[], values: VerbValues): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of fields) {
    const v = values[f.key];
    if (!empty(v)) out[f.key] = typeof v === "string" ? v.trim() : v;
  }
  return out;
}

const pad2 = (n: number) => String(n).padStart(2, "0");
/** A picker's value as a plain local day — never through UTC. */
const dayOf = (v: unknown): string => {
  if (!v) return "";
  if (typeof v === "string") return v.slice(0, 10);
  const d = v as Date;
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
};

export function VerbInput({
  field: f,
  value,
  onChange,
  onBlur,
  error,
}: {
  field: VerbField;
  value: unknown;
  onChange: (v: unknown) => void;
  /** The person left the field: what marks it as visited (`useTouched`). */
  onBlur?: () => void;
  /** What to say under the field: the server's word from the last refusal, or the schema's once it was visited. */
  error?: string;
}) {
  const locale = useLocale();
  const common = {
    label: f.label,
    description: f.hint,
    placeholder: f.placeholder,
    withAsterisk: f.required,
    error,
    onBlur,
  };
  switch (f.kind) {
    case "textarea":
      return (
        <Textarea
          {...common}
          autosize
          minRows={2}
          value={String(value ?? "")}
          onChange={(e) => onChange(e.currentTarget.value)}
        />
      );
    case "date":
      return (
        <DateInput
          {...common}
          valueFormat="D MMM YYYY"
          // Typed text in the order the reader's language writes dates, as the form's date fields read it.
          dateParser={(text) => parseTypedDate(text, locale)}
          clearable
          value={value ? String(value) : null}
          onChange={(v) => onChange(dayOf(v))}
        />
      );
    case "datetime":
      return (
        <DateTimePicker
          {...common}
          valueFormat="D MMM YYYY HH:mm"
          clearable
          // The picker speaks a local 'YYYY-MM-DD HH:mm:ss'; the verb takes an
          // RFC 3339 instant. Bridged both ways, as the form inputs do.
          value={value ? dayjs(String(value)).format("YYYY-MM-DD HH:mm:ss") : null}
          onChange={(v) => onChange(v ? pickedInstant(v, value != null && value !== "") : "")}
        />
      );
    case "number":
    case "money":
      return (
        <NumberInput
          {...common}
          thousandSeparator="."
          decimalSeparator=","
          prefix={f.kind === "money" ? "Rp " : undefined}
          min={f.signed ? undefined : 0}
          allowNegative={!!f.signed}
          allowDecimal={f.kind === "money" ? false : !!f.decimal}
          value={value == null || value === "" ? "" : Number(value)}
          onChange={(v) => onChange(v === "" ? "" : Number(v))}
        />
      );
    case "select":
      if (f.loadOptions)
        return <LoadedSelect field={f} common={common} value={value} onChange={onChange} />;
      return (
        <Select
          {...common}
          data={f.options ?? []}
          value={value ? String(value) : null}
          onChange={(v) => onChange(v ?? "")}
          allowDeselect={!f.required}
        />
      );
    case "choice":
      return (
        <Radio.Group
          label={f.label}
          description={f.hint}
          withAsterisk={f.required}
          error={error}
          value={value ? String(value) : null}
          onChange={(v) => onChange(v)}
        >
          <Stack gap={8} mt={8} onBlur={onBlur}>
            {(f.options ?? []).map((o) => (
              <Radio.Card
                key={o.value}
                value={o.value}
                radius="md"
                p="sm"
                data-verb-choice={o.value}
                // The picked card takes the primary fill's edge and a faint wash of it, as a ticked box does.
                style={
                  String(value ?? "") === o.value
                    ? {
                        borderColor: "var(--bb-primary-fill)",
                        background:
                          "color-mix(in srgb, var(--bb-primary-fill) 7%, var(--bb-surface, #fff))",
                      }
                    : undefined
                }
              >
                <Group wrap="nowrap" align="flex-start" gap="sm">
                  <Radio.Indicator mt={2} />
                  <div>
                    <div style={{ fontSize: "var(--mantine-font-size-sm)", fontWeight: 500 }}>
                      {o.label}
                    </div>
                    {o.description ? (
                      <div
                        style={{
                          fontSize: "var(--mantine-font-size-xs)",
                          color: "var(--mantine-color-dimmed)",
                        }}
                      >
                        {o.description}
                      </div>
                    ) : null}
                  </div>
                </Group>
              </Radio.Card>
            ))}
          </Stack>
        </Radio.Group>
      );
    case "ref":
      return <RefInput field={f} value={value} onChange={onChange} onBlur={onBlur} error={error} />;
    case "employee":
      return (
        <EmployeeInput field={f} value={value} onChange={onChange} onBlur={onBlur} error={error} />
      );
    case "file":
      return <VerbFile field={f} common={common} value={value} onChange={onChange} />;
    case "check":
      return (
        <Checkbox
          label={f.label}
          description={f.hint}
          error={error}
          checked={!!value}
          onChange={(e) => onChange(e.currentTarget.checked)}
        />
      );
    default:
      return (
        <TextInput
          {...common}
          value={String(value ?? "")}
          onChange={(e) => onChange(e.currentTarget.value)}
        />
      );
  }
}

function VerbFile({
  field: f,
  common,
  value,
  onChange,
}: {
  field: VerbField;
  common: Omit<FileInputProps, "value" | "onChange">;
  value: unknown;
  onChange: (v: unknown) => void;
}) {
  const tr = useT();
  const [refused, setRefused] = useState<string | null>(null);
  // A photo takes a moment to shrink; a later pick wins over an earlier one that finishes after it.
  const turn = useRef(0);
  const pick = async (file: File | null) => {
    const mine = ++turn.current;
    setRefused(null);
    const max = f.maxBytes;
    if (!file || !max || file.size <= max) return onChange(file ?? "");
    const small = f.shrinkTo ? await shrinkToFit(file, max, { maxSide: f.shrinkTo }) : file;
    if (mine !== turn.current) return;
    if (small.size <= max) return onChange(small);
    setRefused(`${file.name} ${tr("inputs.drop.tooLarge", { size: sizeInWords(max) })}`);
    onChange("");
  };
  return (
    <FileInput
      {...common}
      error={refused ?? common.error}
      clearable
      value={value instanceof File ? value : null}
      onChange={(file) => void pick(file)}
    />
  );
}

function RefInput({
  field: f,
  value,
  onChange,
  onBlur,
  error,
}: {
  field: VerbField;
  value: unknown;
  onChange: (v: unknown) => void;
  onBlur?: () => void;
  error?: string;
}) {
  const tr = useT();
  const reads = f.reads ?? [f.labelField ?? "name"];
  return (
    <RecordPicker
      resource={f.resource ?? ""}
      reads={reads}
      labelOf={f.labelOf ?? ((r) => String(r[reads[0]] ?? r.id))}
      label={f.label}
      hint={f.hint}
      required={f.required}
      placeholder={f.placeholder ?? tr("actions.verb.findOne")}
      filters={f.filters}
      value={value}
      onChange={onChange}
      onBlur={onBlur}
      error={error}
    />
  );
}

type PickRow = Record<string, unknown> & { id: string };

/**
 * A record found by typing, not scrolled to: a company has hundreds of
 * employees and a chart hundreds of accounts, and a list that loads the first
 * hundred silently hides everyone after them.
 */
export function RecordPicker({
  resource,
  reads,
  labelOf,
  label,
  hint,
  required,
  placeholder,
  filters,
  value,
  onChange,
  onBlur,
  error,
}: {
  resource: string;
  reads: string[];
  labelOf: (r: PickRow) => string;
  label: string;
  hint?: string;
  required?: boolean;
  placeholder?: string;
  filters?: FilterSpec[];
  value: unknown;
  onChange: (v: unknown) => void;
  onBlur?: () => void;
  error?: string;
}) {
  const tr = useT();
  const d = getResource(resource);
  const [search, setSearch] = useState("");
  // What the person typed. Once a record is chosen the box shows its label, which is no search: sent as one, a
  // label that is not the searched field ("Ani Lestari · EMP-002") finds nothing and the other records drop out of
  // the list, and a label the service writes differently by id and in a list makes the box flip between the two.
  const [typed, setTyped] = useState("");
  const [q] = useDebouncedValue(typed.trim(), 250);
  const rows = useResourceList(d ?? (undefined as never), {
    page: 1,
    pageSize: 20,
    search: q || undefined,
    filters,
    fields: reads,
  });
  const chosen = useResourceList(d ?? (undefined as never), {
    page: 1,
    pageSize: 1,
    filters: value ? [{ field: "id", op: "eq", value: String(value) }] : [],
    fields: reads,
  });
  const options = useMemo(() => {
    const list = [
      ...((value ? chosen.data?.data : []) ?? []),
      ...(rows.data?.data ?? []),
    ] as unknown as PickRow[];
    const byId = new Map<string, PickRow>();
    for (const r of list) if (!byId.has(r.id)) byId.set(r.id, r);
    return [...byId.values()].map((r) => ({ value: String(r.id), label: labelOf(r) }));
  }, [rows.data, chosen.data, value, labelOf]);
  if (!d) return null;
  return (
    <Select
      label={label}
      description={hint}
      withAsterisk={required}
      error={error}
      onBlur={onBlur}
      placeholder={placeholder}
      data={options}
      searchable
      searchValue={search}
      onSearchChange={(s) => {
        setSearch(s);
        const chosen = value ? options.find((o) => o.value === String(value))?.label : undefined;
        setTyped(s === chosen ? "" : s);
      }}
      filter={({ options: o }) => o}
      value={value ? String(value) : null}
      onChange={(v) => onChange(v ?? "")}
      clearable={!required}
      nothingFoundMessage={
        rows.isFetching
          ? tr("actions.verb.searching")
          : rows.error
            ? tr("actions.verb.loadFailed")
            : tr("actions.verb.nothingFound")
      }
    />
  );
}

const personLabel = (r: PickRow) =>
  `${[r.first_name, r.last_name].filter(Boolean).join(" ")}${r.employee_number ? ` · ${r.employee_number}` : ""}`;

/** An employee, found by name or number. */
export function EmployeeInput({
  field: f,
  value,
  onChange,
  onBlur,
  error,
}: {
  field: Pick<VerbField, "label" | "hint" | "required" | "placeholder">;
  value: unknown;
  onChange: (v: unknown) => void;
  onBlur?: () => void;
  error?: string;
}) {
  const tr = useT();
  return (
    <RecordPicker
      resource="employee"
      reads={["first_name", "last_name", "employee_number"]}
      labelOf={personLabel}
      label={f.label}
      hint={f.hint}
      required={f.required}
      placeholder={f.placeholder ?? tr("actions.verb.findPerson")}
      value={value}
      onChange={onChange}
      onBlur={onBlur}
      error={error}
    />
  );
}

/**
 * The same fields inline, for a small add inside a case — a step on an
 * onboarding, an item on a clearance — where a second drawer over the first
 * would lose the case being worked on.
 */
export function VerbForm({
  fields,
  submitLabel,
  busy,
  error,
  onSubmit,
}: {
  fields: VerbField[];
  submitLabel: string;
  busy?: boolean;
  /** The verb's last refusal (the mutation's `error`): its field errors land on the fields. */
  error?: unknown;
  /** Resolves once the verb has answered; the form clears when it succeeds. */
  onSubmit: (body: Record<string, unknown>) => Promise<unknown>;
}) {
  const [values, setValues] = useState<VerbValues>({});
  const missing = missingFields(fields, values);
  const fieldErrors = useVerbFieldErrors(fields, error, true);
  return (
    <Stack gap="xs">
      {fields.map((f) => (
        <VerbInput
          key={f.key}
          field={f}
          value={values[f.key]}
          error={fieldErrors.of(f.key)}
          onChange={(v) => {
            fieldErrors.clear(f.key);
            setValues((cur) => ({ ...cur, [f.key]: v }));
          }}
        />
      ))}
      <Group justify="flex-end">
        <Button
          size="compact-sm"
          variant="default"
          fw={500}
          loading={busy}
          disabled={missing.length > 0}
          onClick={async () => {
            try {
              await onSubmit(bodyOf(fields, values));
              setValues({});
            } catch {
              // the verb hook has already said why
            }
          }}
        >
          {submitLabel}
        </Button>
      </Group>
    </Stack>
  );
}

/**
 * The fields of a form a person has been at: left (blurred) or edited. What a schema says is wrong with a field is
 * held back until then, so a form opens clean; the submit button, disabled while anything is missing, already says
 * the form is incomplete. `reset` is for a dialog opening afresh.
 */
export function useTouched() {
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set());
  return {
    has: (key: string) => touched.has(key),
    touch: (key: string) => setTouched((cur) => (cur.has(key) ? cur : new Set([...cur, key]))),
    reset: () => setTouched(new Set()),
  };
}

/**
 * The server's per-field words from a refusal, by the key a form sends.
 *
 * The refusal names a field the way the service read it — `employeeId` in a
 * camelCase body is reported as `employee_id` (`lib/api/fieldErrors.ts`) — so a
 * key matches either spelling. An error that was already there when the form
 * opened belongs to an earlier attempt (one mutation often serves a drawer that
 * opens many times) and is not shown; a field's error clears once `clear` is
 * called for it, typically when that field is edited.
 */
export function useFieldErrors(error: unknown, opened: boolean) {
  const [stale, setStale] = useState<unknown>(error);
  const [cleared, setCleared] = useState<ReadonlySet<string>>(new Set());
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset on opening only
  useEffect(() => {
    if (opened) {
      setStale(error);
      setCleared(new Set());
    }
  }, [opened]);
  // A new refusal shows in full, whatever was cleared from the last one.
  // biome-ignore lint/correctness/useExhaustiveDependencies: keyed on the error object
  useEffect(() => {
    setCleared(new Set());
  }, [error]);
  const fresh =
    error && error !== stale ? (error as { fieldErrors?: Record<string, string> }) : null;
  const byField = fresh?.fieldErrors ?? {};
  const of = (key: string): string | undefined =>
    cleared.has(key) ? undefined : (byField[key] ?? byField[camelToSnake(key)]);
  return {
    of,
    clear: (key: string) => setCleared((cur) => (cur.has(key) ? cur : new Set([...cur, key]))),
  };
}

/** `useFieldErrors` for a verb's own fields, keyed as they are. */
export function useVerbFieldErrors(fields: VerbField[], error: unknown, opened: boolean) {
  const errors = useFieldErrors(error, opened);
  return { ...errors, any: fields.some((f) => errors.of(f.key) !== undefined) };
}

/** A `select` whose choices are read when it is first drawn (`VerbField.loadOptions`), each time the form opens. */
function LoadedSelect({
  field: f,
  common,
  value,
  onChange,
}: {
  field: VerbField;
  // biome-ignore lint/suspicious/noExplicitAny: the shared props of every field input
  common: Record<string, any>;
  value: unknown;
  onChange: (v: unknown) => void;
}) {
  const tr = useT();
  const loaded = useQuery({
    queryKey: ["verb-field-options", f.key],
    queryFn: () => (f.loadOptions as NonNullable<VerbField["loadOptions"]>)(),
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });
  const failed = loaded.error ? getErrorMessage(loaded.error, tr("actions.run.failed")) : undefined;
  return (
    <Select
      {...common}
      data={loaded.data ?? []}
      disabled={common.disabled || loaded.isPending}
      placeholder={loaded.isPending ? tr("inputs.skeleton.loading") : common.placeholder}
      error={common.error ?? failed}
      value={value ? String(value) : null}
      onChange={(v) => onChange(v ?? "")}
      allowDeselect={!f.required}
    />
  );
}
