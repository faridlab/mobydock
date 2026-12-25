import { Button, Checkbox } from "@mantine/core";
import { type ReactNode, useId, useRef, useState } from "react";
import { formatCurrency, formatNumber } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { RemoveButton } from "../form/RemoveButton";
import { BulkField } from "./BulkField";
import {
  type BulkChange,
  type BulkColumn,
  type BulkGroup,
  type BulkRow,
  type BulkValue,
  bulkCellKey,
  changesFor,
  flattenRows,
  isEditable,
  shownValue,
  targetOf,
} from "./bulkEdit";
import s from "./bulkEdit.module.css";
import { type BulkMove, caretAtEdge, moveBulkFocus } from "./bulkNav";
import { CONTROL_HEIGHT, tableRoom, useStacked } from "./useStacked";

export interface BulkEditTableProps<T> {
  columns: readonly BulkColumn<T>[];
  groups: readonly BulkGroup<T>[];
  /** Every typed change, as cells changed. The screen lays them in with `applyChanges` and holds the result. */
  onChange: (changes: BulkChange[]) => void;
  /** What is wrong with a cell, keyed "<row id>.<column key>" (`bulkCellKey`). Red, under the cell. */
  errors?: Record<string, string>;
  /** What saves but needs a look, same keys. Amber, under the cell. */
  warnings?: Record<string, string>;
  /** Ids of the checked rows. Left out, the table has no checkboxes. */
  selected?: readonly string[];
  onSelectedChange?: (ids: string[]) => void;
  /** Buttons for the checked rows, drawn in the strip that appears above the table while any row is checked. */
  selectionActions?: ReactNode;
  /** Draws the checkboxes. Turn it off to hide them (a phone that checks only when asked). On by default. */
  showSelection?: boolean;
  /** Removing a row: a cross at the row's end. */
  onRemoveRow?: (rowId: string, groupId: string) => void;
  /** Removing a group, header and all: a cross on its header row. */
  onRemoveGroup?: (groupId: string) => void;
  /** Nothing can be typed into any cell. */
  disabled?: boolean;
  /** What to say while there are no rows. */
  empty?: ReactNode;
  "aria-label"?: string;
}

const DASH = "–";

/** What a cell reads where nothing can be typed into it and the column drew nothing of its own. */
function staticText<T>(
  column: BulkColumn<T>,
  columns: readonly BulkColumn<T>[],
  row: BulkRow<T>,
): string {
  const value = shownValue(column, columns, row);
  if (value === null || value === "") return DASH;
  if (typeof value === "string") return value;
  if (column.kind === "money") return formatCurrency(value);
  if (column.kind === "percent") return `${formatNumber(value)}%`;
  return formatNumber(value);
}

/** The tracks of the checkbox and of the remove cross. */
const CHECK_WIDTH = 36;
const REMOVE_WIDTH = 44;

/**
 * A table of rows whose cells are typed in place, saved by the screen's one save bar.
 *
 * - Rows come in groups: a group may have a header row of its own, then its child rows. A group without a header
 *   is just its rows.
 * - A column with a `kind` is a field (number, money, percent, text); one without draws `render(row)`.
 * - The keyboard: arrows and Tab move between fields, Enter keeps what was typed and moves down, Escape puts the
 *   cell back to what it held when it was entered. Shift+Space checks or unchecks the row.
 * - A cell's error or warning stands under it, keyed "<row id>.<column key>".
 * - Every typed change is called back at once as `BulkChange`s; a cell that differs from `row.saved` is a change,
 *   which `useBulkEditSection` counts for the save bar.
 * - Under 640px of its own room, or under what its columns need, each row becomes a card of labelled 44px fields.
 *
 * It holds no rules about the content: the screen validates, and decides what a percent means (see `PercentRule`).
 */
export function BulkEditTable<T>({
  columns,
  groups,
  onChange,
  errors = {},
  warnings = {},
  selected,
  onSelectedChange,
  selectionActions,
  showSelection = true,
  onRemoveRow,
  onRemoveGroup,
  disabled,
  empty,
  "aria-label": ariaLabel,
}: BulkEditTableProps<T>) {
  const t = useT();
  const base = useId();
  const root = useRef<HTMLDivElement | null>(null);
  const checkable = Boolean(selected && onSelectedChange) && showSelection;
  const chosen = new Set(selected ?? []);
  const rows = flattenRows(groups);
  const hasRemove = Boolean(onRemoveRow || onRemoveGroup);
  const { ref, stacked } = useStacked(
    tableRoom([
      ...columns.map((c) => c.width),
      ...(checkable ? [CHECK_WIDTH] : []),
      ...(hasRemove ? [REMOVE_WIDTH] : []),
    ]),
  );

  const setRoot = (el: HTMLDivElement | null) => {
    root.current = el;
    ref(el);
  };

  const check = (ids: readonly string[], on: boolean) => {
    if (!onSelectedChange) return;
    const next = new Set(chosen);
    for (const id of ids) on ? next.add(id) : next.delete(id);
    onSelectedChange(rows.map((r) => r.id).filter((id) => next.has(id)));
  };

  const labelOf = (row: BulkRow<T>) => row.label ?? row.id;

  // The keys a table answers to, for the whole table at once: only a field of its own starts one.
  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const field = event.target as HTMLElement;
    if (!field.hasAttribute("data-bulk-cell") || !root.current) return;
    if (event.nativeEvent.isComposing) return;
    const go = (move: BulkMove) => moveBulkFocus(root.current as HTMLElement, field, move);
    const input = field as HTMLInputElement;
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        go("down");
        return;
      case "ArrowUp":
        event.preventDefault();
        go("up");
        return;
      case "Enter":
        event.preventDefault();
        if (!go(event.shiftKey ? "up" : "down")) input.blur();
        return;
      case "Tab":
        // At either end Tab leaves the table the way it always does.
        if (go(event.shiftKey ? "prev" : "next")) event.preventDefault();
        return;
      case "ArrowRight":
        // Only from the end of what is typed: inside it, the arrow moves the caret.
        if (caretAtEdge(input, "end") && go("next")) event.preventDefault();
        return;
      case "ArrowLeft":
        if (caretAtEdge(input, "start") && go("prev")) event.preventDefault();
        return;
      case " ":
        if (event.shiftKey && checkable && field.getAttribute("data-bulk-kind") !== "text") {
          event.preventDefault();
          const id = field.getAttribute("data-bulk-cell") as string;
          check([id], !chosen.has(id));
        }
        return;
    }
  };

  const cellFor = (column: BulkColumn<T>, row: BulkRow<T>): ReactNode => {
    const key = bulkCellKey(row.id, column.key);
    const error = errors[key];
    const warning = warnings[key];
    const target = targetOf(column, columns) ?? column;
    const typed =
      !disabled &&
      isEditable(column, row) &&
      isEditable(target, row) &&
      (!column.of || typeof target.percent?.reference(row) === "number");
    if (!typed) {
      if (column.render) return column.render(row);
      return column.kind ? <span>{staticText(column, columns, row)}</span> : null;
    }
    return (
      <BulkCellField
        column={column}
        columns={columns}
        row={row}
        label={t("shared.bulk.cell", { column: column.label, row: labelOf(row) })}
        id={`${base}-${key}`}
        error={error}
        warning={warning}
        onChange={onChange}
      />
    );
  };

  const removeRow = (row: BulkRow<T>, groupId: string, headerless: boolean) => {
    const handler = onRemoveRow
      ? () => onRemoveRow(row.id, groupId)
      : headerless && onRemoveGroup
        ? () => onRemoveGroup(groupId)
        : null;
    if (!handler) return null;
    return (
      <RemoveButton
        label={t("shared.bulk.remove", { name: labelOf(row) })}
        disabled={disabled}
        onClick={handler}
      />
    );
  };

  const rowPick = (row: BulkRow<T>) => (
    <div className={s.pick}>
      <Checkbox
        aria-label={t("shared.bulk.select", { name: labelOf(row) })}
        checked={chosen.has(row.id)}
        onChange={(e) => check([row.id], e.currentTarget.checked)}
      />
    </div>
  );

  const groupPick = (group: BulkGroup<T>) => {
    const ids = group.rows.map((r) => r.id);
    const count = ids.filter((id) => chosen.has(id)).length;
    return (
      <div className={s.pick}>
        <Checkbox
          aria-label={t("shared.bulk.selectGroup", { name: group.label ?? group.id })}
          checked={count > 0 && count === ids.length}
          indeterminate={count > 0 && count < ids.length}
          onChange={(e) => check(ids, e.currentTarget.checked)}
        />
      </div>
    );
  };

  const strip =
    chosen.size > 0 && checkable ? (
      <div className={s.selection} role="status" data-bulk-selection>
        <span>{t("shared.bulk.selected", { count: chosen.size })}</span>
        <Button variant="subtle" size="compact-sm" onClick={() => onSelectedChange?.([])}>
          {t("shared.bulk.clearSelection")}
        </Button>
        {selectionActions}
      </div>
    ) : null;

  const none =
    rows.length === 0 ? <p className={s.empty}>{empty ?? t("shared.bulk.empty")}</p> : null;

  // ── Stacked: each row a card of labelled fields ────────────────────────────────────────────────
  if (stacked) {
    const lead = columns.find((c) => !c.kind && c.stacked !== "hidden" && c.stacked !== "field");
    const modeOf = (c: BulkColumn<T>) => c.stacked ?? (c.kind ? "field" : "meta");
    const fieldCols = columns.filter((c) => modeOf(c) === "field");
    const metaCols = columns.filter((c) => modeOf(c) === "meta" && c !== lead);

    const body = (row: BulkRow<T>, group: BulkGroup<T>) => (
      <div key={row.id} className={s.cardRow} data-bulk-row={row.id}>
        <div className={s.cardHead}>
          {checkable && !group.header ? rowPick(row) : null}
          <div className={s.cardLead}>{lead ? lead.render?.(row) : labelOf(row)}</div>
          {removeRow(row, group.id, !group.header)}
        </div>
        {metaCols.length > 0 ? (
          <div className={s.meta}>
            {metaCols.map((c, i) => (
              <span key={c.key}>
                {i > 0 ? " · " : null}
                {c.render ? c.render(row) : staticText(c, columns, row)}
              </span>
            ))}
          </div>
        ) : null}
        {fieldCols.length > 0 ? (
          <div className={s.fields}>
            {fieldCols.map((c) => (
              <div key={c.key} className={s.field} data-bulk-field={c.key}>
                <label htmlFor={`${base}-${bulkCellKey(row.id, c.key)}`}>{c.label}</label>
                {cellFor(c, row)}
              </div>
            ))}
          </div>
        ) : null}
      </div>
    );

    return (
      // biome-ignore lint/a11y/noStaticElementInteractions: one delegated handler for the fields inside, which are the interactive elements.
      <div
        ref={setRoot}
        className={s.root}
        data-bulk-table
        data-bulk-layout="stacked"
        data-control-height={CONTROL_HEIGHT.stacked}
        style={{ "--bulk-control": `${CONTROL_HEIGHT.stacked}px` } as React.CSSProperties}
        onKeyDown={onKeyDown}
      >
        {strip}
        {none}
        <ul className={s.cards} aria-label={ariaLabel}>
          {groups.map((group) => (
            <li key={group.id} className={s.card} data-bulk-card={group.id}>
              {group.header ? (
                <div className={s.cardHead}>
                  {checkable ? groupPick(group) : null}
                  <div className={s.cardLead}>{group.header}</div>
                  {onRemoveGroup ? (
                    <RemoveButton
                      label={t("shared.bulk.remove", { name: group.label ?? group.id })}
                      disabled={disabled}
                      onClick={() => onRemoveGroup(group.id)}
                    />
                  ) : null}
                </div>
              ) : null}
              {group.rows.map((row) => body(row, group))}
            </li>
          ))}
        </ul>
      </div>
    );
  }

  // ── Table: a real table, the columns its tracks ────────────────────────────────────────────────
  const everyId = rows.map((r) => r.id);
  const everyChosen = everyId.length > 0 && everyId.every((id) => chosen.has(id));
  const someChosen = everyId.some((id) => chosen.has(id));
  const span = columns.length + (checkable ? 1 : 0) + (hasRemove ? 1 : 0);

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: one delegated handler for the fields inside, which are the interactive elements.
    <div
      ref={setRoot}
      className={s.root}
      data-bulk-table
      data-bulk-layout="table"
      data-control-height={CONTROL_HEIGHT.table}
      style={{ "--bulk-control": `${CONTROL_HEIGHT.table}px` } as React.CSSProperties}
      onKeyDown={onKeyDown}
    >
      {strip}
      <div className={s.scroll}>
        <table className={s.grid} aria-label={ariaLabel}>
          <colgroup>
            {checkable ? <col style={{ width: CHECK_WIDTH }} /> : null}
            {columns.map((c) => (
              <col key={c.key} style={c.width ? { width: c.width } : undefined} />
            ))}
            {hasRemove ? <col style={{ width: REMOVE_WIDTH }} /> : null}
          </colgroup>
          <thead>
            <tr className={s.head}>
              {checkable ? (
                <th scope="col">
                  <div className={s.pick}>
                    <Checkbox
                      aria-label={t("shared.bulk.selectAll")}
                      checked={everyChosen}
                      indeterminate={someChosen && !everyChosen}
                      onChange={(e) => check(everyId, e.currentTarget.checked)}
                    />
                  </div>
                </th>
              ) : null}
              {columns.map((c) => (
                <th key={c.key} scope="col" data-align={c.align}>
                  {c.label}
                </th>
              ))}
              {hasRemove ? (
                <th scope="col">
                  <span className={s.visuallyHidden}>{t("shared.bulk.actions")}</span>
                </th>
              ) : null}
            </tr>
          </thead>
          {groups.map((group) => (
            <tbody key={group.id} data-bulk-group={group.id}>
              {group.header ? (
                <tr className={s.groupRow} data-bulk-group-row={group.id}>
                  {checkable ? <td>{groupPick(group)}</td> : null}
                  <td colSpan={columns.length}>{group.header}</td>
                  {hasRemove ? (
                    <td>
                      {onRemoveGroup ? (
                        <div className={s.slot}>
                          <RemoveButton
                            label={t("shared.bulk.remove", { name: group.label ?? group.id })}
                            disabled={disabled}
                            onClick={() => onRemoveGroup(group.id)}
                          />
                        </div>
                      ) : null}
                    </td>
                  ) : null}
                </tr>
              ) : null}
              {group.rows.map((row) => (
                <tr
                  key={row.id}
                  className={s.row}
                  data-bulk-row={row.id}
                  data-child={group.header ? "true" : undefined}
                  data-selected={chosen.has(row.id) ? "true" : undefined}
                >
                  {checkable ? <td>{rowPick(row)}</td> : null}
                  {columns.map((c) => (
                    <td key={c.key} data-align={c.align}>
                      <div className={s.cell} data-align={c.align}>
                        {cellFor(c, row)}
                      </div>
                    </td>
                  ))}
                  {hasRemove ? (
                    <td>
                      <div className={s.slot}>{removeRow(row, group.id, !group.header)}</div>
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          ))}
          {none ? (
            <tbody>
              <tr>
                <td colSpan={span}>{none}</td>
              </tr>
            </tbody>
          ) : null}
        </table>
      </div>
    </div>
  );
}

/**
 * One typed cell. While it holds focus it keeps what is typed (a view column such as a percent is not re-worked
 * from its partner under the person's hands); each typed value is called back at once, so a save pressed from
 * the keyboard never misses it. Escape puts the cell back to what it held when it was entered.
 */
function BulkCellField<T>({
  column,
  columns,
  row,
  label,
  id,
  error,
  warning,
  onChange,
}: {
  column: BulkColumn<T>;
  columns: readonly BulkColumn<T>[];
  row: BulkRow<T>;
  label: string;
  id: string;
  error?: string;
  warning?: string;
  onChange: (changes: BulkChange[]) => void;
}) {
  // What the cell holds while it has focus; null when it does not, and it shows the row's own value.
  const [draft, setDraft] = useState<{ value: BulkValue } | null>(null);
  const shown = shownValue(column, columns, row);
  // What the cell and the value behind it held when it was entered: where Escape goes back to. It is taken on
  // focus, and again before the first change if the focus event has not reached us (a number field reports its
  // focus a moment late), and let go when the cell is left.
  const entered = useRef<{ shown: BulkValue; stored: BulkValue; target: string } | null>(null);
  const enter = () => {
    if (entered.current) return;
    const target = targetOf(column, columns) ?? column;
    entered.current = { shown, stored: row.values[target.key] ?? null, target: target.key };
  };

  const put = (value: BulkValue) => {
    enter();
    setDraft({ value });
    onChange(changesFor(column, columns, row, value));
  };

  return (
    <BulkField
      column={column}
      value={draft ? draft.value : shown}
      onChange={put}
      ariaLabel={label}
      error={error}
      warning={warning}
      inputProps={{
        id,
        "data-bulk-cell": row.id,
        "data-bulk-col": column.key,
        "data-bulk-kind": column.kind,
        onFocus: enter,
        onBlur: () => {
          entered.current = null;
          setDraft(null);
        },
        onKeyDown: (e) => {
          const back = entered.current;
          if (e.key !== "Escape" || !back) return;
          // Nothing to put back: the key is left to whatever is around the table (a drawer that closes on it).
          if ((row.values[back.target] ?? null) === back.stored) return;
          e.preventDefault();
          // What it does here is its own: the drawer or dialog around the table must not close with it.
          e.stopPropagation();
          setDraft({ value: back.shown });
          onChange([{ rowId: row.id, column: back.target, value: back.stored }]);
        },
      }}
    />
  );
}
