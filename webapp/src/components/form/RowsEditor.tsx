import { Button, NativeSelect, TextInput } from "@mantine/core";
import { IconPlus } from "@tabler/icons-react";
import type { ReactNode } from "react";
import { useT } from "@/lib/i18n";
import { useReadOnly } from "../page/ReadOnlyScope";
import { RemoveButton } from "./RemoveButton";
import s from "./rowsEditor.module.css";

/** What a column's own field gets: the cell's text, how to change it, and the words a field carries. */
export interface RowCell {
  value: string;
  onChange: (value: string) => void;
  label: string;
  "aria-label": string;
  /** Hides the label where the header already names the column, and shows it where rows stack. */
  classNames: { label: string };
  error?: string;
  disabled?: boolean;
}

export interface RowColumn {
  key: string;
  label: string;
  placeholder?: string;
  inputMode?: "text" | "url" | "numeric" | "tel" | "email";
  /** A fixed list of choices, in place of free text. */
  options?: { value: string; label: string }[];
  /** The column's track on the grid: any CSS size ("2fr", "120px"). Equal shares when left out. */
  width?: string;
  /**
   * Where the rows stack (a phone, a squeezed pane), the column takes half a line: two half columns that follow
   * each other sit side by side, and a column without it takes the whole line.
   */
  half?: boolean;
  /**
   * A field of the column's own in place of the text box (money, a number with its unit). The cell is still
   * text; the field reads and writes it (`String(amount)`), and the screen reads the numbers where it saves.
   */
  render?: (cell: RowCell) => ReactNode;
}

/** One row: the text of each column, by the column's key. */
export type Row = Record<string, string>;

/** A row with every column empty. */
export const blankRow = (columns: readonly RowColumn[]): Row =>
  Object.fromEntries(columns.map((c) => [c.key, ""]));

/** The rows with one cell changed. */
export const withCell = (rows: readonly Row[], index: number, key: string, value: string): Row[] =>
  rows.map((row, i) => (i === index ? { ...row, [key]: value } : row));

/** The rows without the one at `index`. */
export const withoutRow = (rows: readonly Row[], index: number): Row[] =>
  rows.filter((_, i) => i !== index);

/** Where a cell's error is looked up in `errors`: "<row>.<column key>", the row counted from 0. */
export const cellErrorKey = (index: number, key: string): string => `${index}.${key}`;

/**
 * A short list of rows of fields, added and removed one at a time: bank accounts, links, price tiers. The
 * columns are tracks of one grid, so fields line up whatever they hold; the column labels sit once, over the
 * first row. Where the space is narrow (a phone) each row is a small bordered block of its own, each field
 * carrying its label. Each row ends in the remove button (`RemoveButton`), and a small "Add" sits under the list
 * until `max` rows are there.
 *
 * It holds no rules about the content: the screen validates, and hands back what failed in `errors`, keyed
 * "<row>.<column key>". The rows are text; a screen that needs numbers reads them where it saves.
 *
 * Rows stack under 440px of room. A row of many fields needs more than that to sit on one line: `stackAt="wide"`
 * stacks it under 680px instead. Where rows stack, columns marked `half` pair up on one line, so a block of five
 * fields takes three lines instead of five.
 */
export function RowsEditor({
  columns,
  rows,
  onChange,
  max = 10,
  addLabel,
  what,
  disabled,
  readOnly,
  errors = {},
  empty,
  stackAt = "narrow",
}: {
  columns: readonly RowColumn[];
  rows: readonly Row[];
  onChange: (rows: Row[]) => void;
  /** The most rows allowed; the Add button goes when it is reached. */
  max?: number;
  /** The Add button's words ("Add bank account"). */
  addLabel?: string;
  /** What a row is called, for the remove button's name ("bank account" → "Remove bank account 2"). */
  what: string;
  disabled?: boolean;
  /**
   * Show the rows as they are: the fields are off, and the Add and Remove buttons are left out (not merely
   * disabled), so there is nothing to press. Follows the nearest `ReadOnlyScope` when left out.
   */
  readOnly?: boolean;
  errors?: Record<string, string>;
  /** What to say while there are no rows. */
  empty?: string;
  /** How much room a row needs to stay on one line: "narrow" (440px, the default) or "wide" (680px, many fields). */
  stackAt?: "narrow" | "wide";
}) {
  const t = useT();
  const inScope = useReadOnly();
  const fixed = readOnly ?? inScope;
  const off = disabled || fixed;
  const tracks = columns.map((c) => c.width ?? "minmax(0, 1fr)").join(" ");
  const cols = { "--cols": tracks } as React.CSSProperties;

  return (
    <div
      className={s.root}
      data-read-only={fixed || undefined}
      data-stack={stackAt === "wide" ? "wide" : undefined}
    >
      {rows.length > 0 ? (
        <div className={s.header} aria-hidden style={cols}>
          <div className={s.cells} style={cols}>
            {columns.map((c) => (
              <div key={c.key} className={s.headLabel}>
                {c.label}
              </div>
            ))}
          </div>
          {fixed ? null : <span />}
        </div>
      ) : (
        <p className={s.none}>{empty ?? t("shared.rows.none")}</p>
      )}
      {rows.map((row, index) => (
        // A row is its position until saved: it has no id of its own.
        // biome-ignore lint/suspicious/noArrayIndexKey: see above.
        <div key={index} className={s.row}>
          <div className={s.cells} style={cols}>
            {columns.map((column) => {
              const common = {
                label: column.label,
                classNames: { label: s.cellLabel },
                "aria-label": `${column.label} ${index + 1}`,
                value: row[column.key] ?? "",
                disabled: off,
                error: errors[cellErrorKey(index, column.key)],
              };
              if (column.render)
                return (
                  <div key={column.key} className={s.cell} data-half={column.half || undefined}>
                    {column.render({
                      ...common,
                      onChange: (value) => onChange(withCell(rows, index, column.key, value)),
                    })}
                  </div>
                );
              return column.options ? (
                <NativeSelect
                  key={column.key}
                  {...common}
                  wrapperProps={{ "data-half": column.half || undefined }}
                  data={[{ value: "", label: t("shared.rows.choose") }, ...column.options]}
                  onChange={(e) =>
                    onChange(withCell(rows, index, column.key, e.currentTarget.value))
                  }
                />
              ) : (
                <TextInput
                  key={column.key}
                  {...common}
                  wrapperProps={{ "data-half": column.half || undefined }}
                  placeholder={column.placeholder}
                  inputMode={column.inputMode}
                  onChange={(e) =>
                    onChange(withCell(rows, index, column.key, e.currentTarget.value))
                  }
                />
              );
            })}
          </div>
          {fixed ? null : (
            <div className={s.removeSlot}>
              <RemoveButton
                label={t("shared.rows.remove", { what, number: index + 1 })}
                disabled={disabled}
                onClick={() => onChange(withoutRow(rows, index))}
              />
            </div>
          )}
        </div>
      ))}
      {!fixed && rows.length < max ? (
        <Button
          variant="default"
          size="compact-sm"
          className={s.add}
          leftSection={<IconPlus size={14} />}
          disabled={disabled}
          onClick={() => onChange([...rows, blankRow(columns)])}
        >
          {addLabel ?? t("common.add")}
        </Button>
      ) : null}
    </div>
  );
}
