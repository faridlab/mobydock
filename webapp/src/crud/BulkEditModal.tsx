import { Button, Loader, NumberInput, Select, Stack, Text, TextInput } from "@mantine/core";
import { DatePickerInput } from "@mantine/dates";
import { useDebouncedValue } from "@mantine/hooks";
import { notifications } from "@mantine/notifications";
import { useMemo, useState } from "react";
import { keycap } from "@/components/keycap";
import { Sheet } from "@/components/Sheet";
import { resourceLabels } from "@/crud/labels";
import { getErrorMessage } from "@/lib/api/client";
import { formatDate, formatNumber } from "@/lib/format";
import { t as tNow, useT } from "@/lib/i18n";
import { midSentence } from "@/lib/words";
import s from "./bulkEdit.module.css";
import { applyLabel, type BulkPreview, refusalGroups, useBulkPreview } from "./bulkPreview";
import { coerce } from "./coerce";
import { editableFieldsOf } from "./editability";
import { fieldLabel, optionWord, type ResourceRef } from "./fieldLabels";
import { useResourceBatchPatch } from "./hooks";
import { deriveFields, formFields } from "./introspect";
import type { AnyResourceDescriptor, FieldKind, FieldMeta } from "./types";

/** Field kinds we allow a bulk "set value" on (simple scalars only — no
 *  relations/uuids/json, which need richer per-row context). */
const EDITABLE: ReadonlySet<FieldKind> = new Set([
  "string",
  "text",
  "number",
  "boolean",
  "enum",
  "date",
]);

/** At most this many rows are listed under each heading; the counts stay exact. */
const LISTED = 5;

/**
 * Batch edit — set ONE field to ONE value across all selected rows via
 * `PATCH {resource}/bulk` (shared-patch form). The field list and input type are
 * derived from the schema, mirroring the single-record form.
 *
 * Before anything is written the service previews the edit: which rows will
 * change and from what, which already hold the value, and which it would
 * refuse and why. Applying sends only the rows that will change, and the
 * button says both numbers. A service without the preview is applied as before.
 */
export function BulkEditModal({
  descriptor: d,
  ids,
  opened,
  onClose,
  onApplied,
  titleOf = (id) => id,
}: {
  descriptor: AnyResourceDescriptor;
  ids: string[];
  opened: boolean;
  onClose: () => void;
  onApplied: () => void;
  /** How a selected row is named in the preview. */
  titleOf?: (id: string) => string;
}) {
  const t = useT();
  // The same rule as a cell and the record's own form: a read-only or verb-only
  // field is not offered for a bulk write either.
  const allowed = editableFieldsOf(d);
  const fields = formFields(deriveFields(d.schema.update ?? d.schema.entity)).filter(
    (f) => EDITABLE.has(f.kind) && allowed.has(f.name),
  );
  const [fieldName, setFieldName] = useState<string | null>(null);
  const [value, setValue] = useState<unknown>("");
  const patchMut = useResourceBatchPatch(d);

  const field = fields.find((f) => f.name === fieldName);
  const [settled] = useDebouncedValue(value, 300);
  const patch = useMemo(() => {
    if (!field || settled === "" || settled === null || settled === undefined) return null;
    return { [field.name]: coerce(field.kind, settled, field.decimal) };
  }, [field, settled]);
  const preview = useBulkPreview(d, ids, opened ? patch : null);
  const read = preview.data?.kind === "preview" ? preview.data.preview : null;
  const closed = preview.data?.kind === "closed";
  const stale = settled !== value;

  const reset = () => {
    setFieldName(null);
    setValue("");
  };
  const close = () => {
    reset();
    onClose();
  };

  async function submit() {
    if (!field) return;
    const targets = read ? read.willChange.map((r) => r.id) : ids;
    if (targets.length === 0) return;
    try {
      const res = await patchMut.mutateAsync({
        ids: targets,
        patch: { [field.name]: coerce(field.kind, value, field.decimal) },
      });
      const n = res?.total ?? ids.length;
      notifications.show({
        color: "teal",
        message: t("form.bulk.updated", {
          count: n,
          noun: midSentence(resourceLabels(d).singular),
        }),
      });
      onApplied();
      close();
    } catch (err) {
      notifications.show({
        color: "red",
        title: t("form.bulk.failed"),
        message: getErrorMessage(err),
      });
    }
  }

  return (
    <Sheet
      opened={opened}
      onClose={close}
      title={t("form.bulk.title", {
        count: ids.length,
        noun: midSentence(resourceLabels(d).plural),
      })}
      footer={
        <>
          {/* Escape is the only shortcut advertised because it is the only one
              wired: Mantine closes on it. Enter carries no chip — inside an open
              Select it picks an option, so claiming it would submit is a hint
              that lies about half the time. */}
          <Button variant="subtle" size="sm" onClick={close} rightSection={keycap("esc")}>
            {t("common.cancel")}
          </Button>
          <Button
            size="sm"
            onClick={submit}
            loading={patchMut.isPending}
            disabled={
              !field ||
              stale ||
              preview.isFetching ||
              preview.isError ||
              closed ||
              (read !== null && read.willChange.length === 0)
            }
          >
            {applyLabel(read, ids.length)}
          </Button>
        </>
      }
    >
      <Stack gap="sm">
        <Text size="sm" c="dimmed">
          {t("form.bulk.intro")}
        </Text>

        <Select
          label={t("form.bulk.field")}
          placeholder={t("form.bulk.fieldPlaceholder")}
          data={fields.map((f) => ({ value: f.name, label: fieldLabel(d, f.name) }))}
          value={fieldName}
          onChange={(v) => {
            setFieldName(v);
            setValue(v ? defaultFor(fields.find((f) => f.name === v)) : "");
          }}
          searchable
          comboboxProps={{ withinPortal: true }}
        />

        {field && <ValueInput resource={d} field={field} value={value} onChange={setValue} />}

        {closed ? (
          <Text size="sm" c="var(--bb-text)">
            {t("form.bulk.closed", { plural: midSentence(resourceLabels(d).plural) })}
          </Text>
        ) : field && patch ? (
          <PreviewBody
            loading={preview.isFetching || stale}
            error={preview.isError ? getErrorMessage(preview.error) : null}
            read={read}
            resource={d}
            field={field}
            target={patch[field.name]}
            titleOf={titleOf}
          />
        ) : null}
      </Stack>
    </Sheet>
  );
}

/** A value as the list would show it: a status word, a date, a yes or no. */
function shown(resource: ResourceRef, field: FieldMeta, v: unknown): string {
  if (v === null || v === undefined || v === "") return tNow("form.bulk.empty");
  if (field.kind === "boolean")
    return v === true || v === "true" ? tNow("form.bulk.active") : tNow("form.bulk.inactive");
  if (field.kind === "enum") return optionWord(resource, field.name, String(v));
  if (field.kind === "date") return formatDate(String(v));
  if (field.kind === "number" && !Number.isNaN(Number(v))) return formatNumber(Number(v));
  return String(v);
}

/** What the edit would do, before it is applied. */
function PreviewBody({
  loading,
  error,
  read,
  resource,
  field,
  target,
  titleOf,
}: {
  resource: ResourceRef;
  loading: boolean;
  error: string | null;
  read: BulkPreview | null;
  field: FieldMeta;
  /** The value being set, for the sentence when every row already holds it. */
  target: unknown;
  titleOf: (id: string) => string;
}) {
  const t = useT();
  if (error)
    return (
      <Text size="sm" c="red">
        {error}
      </Text>
    );
  if (loading && !read)
    return (
      <div className={s.pending}>
        <Loader size="xs" /> {t("form.bulk.working")}
      </div>
    );
  if (!read) return null;
  const groups = refusalGroups(read);
  const from = new Set(read.willChange.map((r) => shown(resource, field, r.changes[0]?.from)));
  if (read.willChange.length === 0)
    return (
      <div className={s.nothing}>
        {read.refused.length === 0
          ? t("form.bulk.allAlready", { total: read.total, value: shown(resource, field, target) })
          : read.unchanged.length
            ? t("form.bulk.someAlready", {
                unchanged: read.unchanged.length,
                value: shown(resource, field, target),
                refused: read.refused.length,
              })
            : t("form.bulk.noneCan")}
      </div>
    );
  return (
    <section aria-label={t("form.bulk.preview")} className={s.preview} data-loading={loading}>
      <div className={s.figs}>
        <div className={s.fig}>
          <span className={s.l}>{t("form.bulk.willChange")}</span>
          <span className={s.v}>{read.willChange.length}</span>
          <span className={s.sub}>
            {t("form.bulk.fromValues", { count: from.size })}
            {read.unchanged.length
              ? ` · ${t("form.bulk.alreadyAre", { count: read.unchanged.length })}`
              : ""}
          </span>
        </div>
        <div className={s.fig}>
          <span className={s.l}>{t("form.bulk.cantChange")}</span>
          <span className={s.v}>{read.refused.length}</span>
          <span className={s.sub}>
            {read.refused.length ? t("form.bulk.namedBelow") : t("form.bulk.none")}
          </span>
        </div>
      </div>
      <div className={s.sec}>
        <div className={s.secHead}>
          <span>{t("form.bulk.willChange")}</span>
          <span className={s.secCount}>
            {read.willChange.length > LISTED
              ? t("form.bulk.firstOf", { shown: LISTED, total: read.willChange.length })
              : read.willChange.length}
          </span>
        </div>
        {read.willChange.slice(0, LISTED).map((r) => (
          <div key={r.id} className={s.row}>
            <span className={s.name}>{titleOf(r.id)}</span>
            <span className={s.diff}>
              <s>{shown(resource, field, r.changes[0]?.from)}</s> →{" "}
              <b>{shown(resource, field, r.changes[0]?.to)}</b>
            </span>
          </div>
        ))}
      </div>
      {groups.length ? (
        <div className={s.sec}>
          <div className={s.secHead}>
            <span>{t("form.bulk.cantChange")}</span>
            <span className={s.secCount}>{read.refused.length}</span>
          </div>
          {groups.map((g) => (
            <div key={g.message} className={s.group}>
              <span className={s.reason}>
                {g.message} ({g.ids.length})
              </span>
              {g.ids.slice(0, LISTED).map((id) => (
                <div key={id} className={s.row}>
                  <span className={s.name}>{titleOf(id)}</span>
                </div>
              ))}
              {g.ids.length > LISTED ? (
                <span className={s.more}>
                  {t("form.bulk.andMore", { count: g.ids.length - LISTED })}
                </span>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}
    </section>
  );
}

function defaultFor(field?: FieldMeta): unknown {
  if (!field) return "";
  if (field.kind === "boolean") return "true";
  return "";
}

function ValueInput({
  resource,
  field,
  value,
  onChange,
}: {
  resource: ResourceRef;
  field: FieldMeta;
  value: unknown;
  onChange: (v: unknown) => void;
}) {
  const t = useT();
  const label = t("form.bulk.value");
  switch (field.kind) {
    case "number":
      return (
        <NumberInput
          label={label}
          value={value as number | string}
          onChange={onChange}
          data-autofocus
        />
      );
    case "boolean":
      return (
        <Select
          label={label}
          data={[
            { value: "true", label: t("form.bulk.active") },
            { value: "false", label: t("form.bulk.inactive") },
          ]}
          value={String(value)}
          onChange={(v) => onChange(v ?? "true")}
          allowDeselect={false}
          comboboxProps={{ withinPortal: true }}
        />
      );
    case "enum":
      return (
        <Select
          label={label}
          data={(field.enumValues ?? []).map((v) => ({
            value: v,
            label: optionWord(resource, field.name, v),
          }))}
          value={(value as string) || null}
          onChange={(v) => onChange(v ?? "")}
          searchable
          comboboxProps={{ withinPortal: true }}
          data-autofocus
        />
      );
    case "date":
      return (
        <DatePickerInput
          label={label}
          value={(value as string) || null}
          onChange={(v) => onChange(v ?? "")}
          clearable
          valueFormat="DD MMM YYYY"
          popoverProps={{ withinPortal: true }}
          data-autofocus
        />
      );
    default:
      return (
        <TextInput
          label={label}
          value={value as string}
          onChange={(e) => onChange(e.currentTarget.value)}
          data-autofocus
        />
      );
  }
}
