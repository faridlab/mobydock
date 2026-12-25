import { Button, Radio } from "@mantine/core";
import { useEffect, useId, useState } from "react";
import { useT } from "@/lib/i18n";
import { BottomSheet } from "../BottomSheet";
import { BulkField } from "./BulkField";
import {
  type BulkChange,
  type BulkColumn,
  type BulkRow,
  type BulkValue,
  planQuickFill,
  type QuickFillResult,
  type QuickFillValues,
} from "./bulkEdit";
import s from "./bulkEdit.module.css";
import { useStacked } from "./useStacked";

export interface QuickFillProps<T> {
  /** The table's own columns: each field a person can type into becomes a field here, and a percent column too. */
  columns: readonly BulkColumn<T>[];
  /** Every row of the table. */
  rows: readonly BulkRow<T>[];
  /** Ids of the checked rows. */
  selected?: readonly string[];
  /** The changes the fill makes (hand them to the table's own `onChange`), and what became of the rows. */
  onApply: (changes: BulkChange[], result: QuickFillResult) => void;
  /** The strip's heading. "Quick fill" by default. */
  title?: string;
  disabled?: boolean;
}

/**
 * One row above a bulk-edit table that puts a value into a column of every row it is aimed at: all rows, or the
 * checked ones. A column with a percent rule (`BulkColumn.percent`, and the `percent` view column that names it)
 * can be filled as "so much off the reference", rounded by the caller's own rule; a row without a reference is
 * skipped and counted. It knows nothing about what the columns mean.
 *
 * On a phone it is one button that opens the same fields in a bottom sheet.
 *
 * "Apply" is the outline pill (`variant="default"`), never the filled one: a page that holds a quick fill also has
 * a save bar, and that bar's Save is the page's one filled button.
 */
export function QuickFill<T>({
  columns,
  rows,
  selected = [],
  onApply,
  title,
  disabled,
}: QuickFillProps<T>) {
  const t = useT();
  const base = useId();
  const { ref, stacked } = useStacked();
  const [values, setValues] = useState<QuickFillValues>({});
  const [scope, setScope] = useState<"all" | "selected">("all");
  const [note, setNote] = useState<{ text: string; warn: boolean } | null>(null);
  const [open, setOpen] = useState(false);

  // Checking rows aims the fill at them; unchecking them all aims it at every row again.
  useEffect(() => {
    setScope(selected.length > 0 ? "selected" : "all");
  }, [selected.length]);

  const fields = columns.filter((c) => c.kind && c.quickFill !== false);
  const chosen = new Set(selected);
  const targets = scope === "selected" ? rows.filter((r) => chosen.has(r.id)) : rows;
  const filled = fields.some((c) => {
    const v = values[c.key];
    return v !== undefined && v !== null && v !== "";
  });

  const apply = () => {
    const result = planQuickFill(columns, targets, values);
    onApply(result.changes, result);
    setValues({});
    const parts = [t("shared.quickFill.applied", { count: result.rows })];
    if (result.skipped > 0) parts.push(t("shared.quickFill.skipped", { count: result.skipped }));
    setNote({ text: parts.join(" "), warn: result.skipped > 0 });
    setOpen(false);
  };

  const heading = title ?? t("shared.quickFill.title");
  const canApply = !disabled && filled && targets.length > 0;

  const inputs = fields.map((c) => (
    <div key={c.key} className={s.quickField} data-quick-field={c.key}>
      <label htmlFor={`${base}-${c.key}`}>{c.label}</label>
      <BulkField
        column={c}
        value={(values[c.key] as BulkValue | undefined) ?? null}
        onChange={(v) => setValues((now) => ({ ...now, [c.key]: v }))}
        ariaLabel={c.label}
        disabled={disabled}
        inputProps={{
          id: `${base}-${c.key}`,
          onKeyDown: (e) => {
            if (e.key === "Enter" && canApply) {
              e.preventDefault();
              apply();
            }
          },
        }}
      />
    </div>
  ));

  const scopeChoice = (
    <Radio.Group
      value={scope}
      onChange={(v) => setScope(v as "all" | "selected")}
      aria-label={t("shared.quickFill.for")}
    >
      <div className={s.quickScope}>
        <Radio value="all" label={t("shared.quickFill.all", { count: rows.length })} />
        <Radio
          value="selected"
          label={t("shared.quickFill.selected", { count: selected.length })}
          disabled={selected.length === 0}
        />
      </div>
    </Radio.Group>
  );

  const noteLine = note ? (
    <p className={s.quickNote} data-tone={note.warn ? "warn" : undefined} role="status">
      {note.text}
    </p>
  ) : null;

  if (stacked) {
    return (
      <div ref={ref} data-quick-fill data-quick-layout="stacked">
        <Button variant="default" size="md" disabled={disabled} onClick={() => setOpen(true)}>
          {heading}
        </Button>
        {noteLine}
        <BottomSheet
          opened={open}
          onClose={() => setOpen(false)}
          title={heading}
          footer={
            <Button variant="default" fullWidth size="lg" disabled={!canApply} onClick={apply}>
              {t("shared.quickFill.apply")}
            </Button>
          }
        >
          <div className={s.sheetFields}>
            {inputs}
            {scopeChoice}
          </div>
        </BottomSheet>
      </div>
    );
  }

  return (
    <div ref={ref} className={s.quick} data-quick-fill data-quick-layout="strip">
      <div className={s.quickTitle}>{heading}</div>
      {inputs}
      {scopeChoice}
      <Button variant="default" className={s.quickApply} disabled={!canApply} onClick={apply}>
        {t("shared.quickFill.apply")}
      </Button>
      {noteLine}
    </div>
  );
}
