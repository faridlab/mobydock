import {
  Badge,
  Box,
  Button,
  Center,
  Checkbox,
  Group,
  Loader,
  Pagination,
  Select,
  Skeleton,
  Stack,
  Table,
  Text,
  UnstyledButton,
} from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";
import {
  IconArrowDown,
  IconArrowsSort,
  IconArrowUp,
  IconChevronDown,
  IconInbox,
} from "@tabler/icons-react";
import {
  type ColumnDef,
  type ColumnFiltersState,
  flexRender,
  getCoreRowModel,
  type OnChangeFn,
  type PaginationState,
  type RowSelectionState,
  type SortingState,
  useReactTable,
  type VisibilityState,
} from "@tanstack/react-table";
import { Fragment, type ReactNode, useLayoutEffect, useMemo, useRef, useState } from "react";
import { type FitColumn, fitColumns, MIN_COLUMN_WIDTH } from "@/crud/columnFit";
import { isLabelNumberField } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { ColumnHeaderMenu } from "./datatable/ColumnHeaderMenu";
import { CompactPager } from "./datatable/CompactPager";
import { CellSurface, PhoneRowEdits } from "./datatable/celledit/surface";
import { DataTableToolbar, type Density } from "./datatable/DataTableToolbar";
import { useLongPress } from "./datatable/longPress";
import { LoadError } from "./LoadError";
import { useWidth } from "./save/useWidth";
import { StateArt } from "./stateArt";

interface DataTableProps<T> {
  data: T[];
  columns: ColumnDef<T, unknown>[];
  /** Total rows on the server (for server-side pagination). */
  totalRows: number;
  pagination: PaginationState;
  onPaginationChange: OnChangeFn<PaginationState>;
  sorting: SortingState;
  onSortingChange: OnChangeFn<SortingState>;
  isLoading?: boolean;
  emptyMessage?: string;
  /** Under the empty sentence: what the list is for, in one quiet line. */
  emptyHint?: string;
  /** Under the empty sentence: the one way out (clear the filters that emptied it). */
  emptyAction?: ReactNode;
  /** Query error (if any) — rendered in plain words above the table, never raw. */
  error?: unknown;
  /** What the rows are, in the screen's words, for the failure message. */
  errorWhat?: string;
  /** Offers "Try again" on a failed load. */
  onRetry?: () => void;
  /**
   * The rows on screen belong to the previous view while the new one loads
   * (a period or page change). They are dimmed and marked, so old numbers are
   * never read under a new heading.
   */
  stale?: boolean;
  /**
   * Opens a row. The whole row becomes the target — clicked, or focused and
   * Enter — instead of one small name link; clicks on a button, link, input or
   * menu inside the row still do their own thing.
   */
  onRowClick?: (row: T) => void;
  /** Base filename for CSV export (e.g. the resource name). */
  exportName?: string;

  // ── opt-in DataGrid features (all backward compatible) ──
  /** Stable row identity — required so selection survives pagination. */
  getRowId?: (row: T) => string;
  enableRowSelection?: boolean;
  rowSelection?: RowSelectionState;
  onRowSelectionChange?: OnChangeFn<RowSelectionState>;
  /**
   * Phone rows have no tick column. A row that can be selected (`enableRowSelection`) enters selection mode when
   * it is pressed and held for half a second: every row then shows a tick, a tap toggles it instead of opening
   * the row, and the screen's selection bar takes over. `onSelectModeChange(true)` is asked when the press lands
   * (the screen keeps the mode, and clears it from its bar or its menu); rows already selected keep the ticks
   * showing whatever `selectMode` says. Absent, phone rows never select.
   */
  selectMode?: boolean;
  onSelectModeChange?: (on: boolean) => void;
  /** Allow shift-click / menu multi-column sort. */
  enableMultiSort?: boolean;
  columnFilters?: ColumnFiltersState;
  onColumnFiltersChange?: OnChangeFn<ColumnFiltersState>;
  columnVisibility?: VisibilityState;
  onColumnVisibilityChange?: OnChangeFn<VisibilityState>;
  /** Content rendered in the toolbar row, left of the options (⋮) menu —
   *  e.g. the bulk-selection action bar. */
  toolbarActions?: ReactNode;

  // ── letting a screen host the options itself ──
  /** Row height, when a screen drives it from its own menu. Uncontrolled
   *  otherwise, which is how every plain list uses this. */
  density?: Density;
  onDensityChange?: (d: Density) => void;
  /** Drop the table's own ⋮ menu — for a screen that offers those same options
   *  from its toolbar and would otherwise show two of them. */
  withOptionsMenu?: boolean;
  /** Let the table run to the edges of whatever card it is dropped into: no
   *  outer border of its own, no gaps between its rows of furniture, and the
   *  padding moved onto the toolbar and pagination bands so they read as bands
   *  of that card. Standalone (the default) the table keeps its own frame. */
  flush?: boolean;
  /**
   * Replace the built-in pagination band.
   *
   * The band below pages by number, which is right for a list of a few hundred
   * and wrong for one of two million: a page number is a promise the keyset
   * walk cannot keep, and an offset jump makes the database discard everything
   * before the window. A screen that pages through a large table passes its own
   * band here — see `src/crud/paging.ts` — and the table stops drawing one.
   *
   * Absent, nothing changes: every CRUD list keeps the numbered band it has.
   *
   * A function is told how the list is drawn (`compact`: under 640px of its own width, the same rule as the
   * phone rows) so a screen can give a narrow list a footer that fits on one line (`RecordPager compact`).
   */
  pager?: ReactNode | ((layout: { compact: boolean }) => ReactNode);
  /**
   * Whether a page lies before and after the one shown, for a screen that pages through `pager`. The footer is
   * drawn only when there is one (an empty list, or one that fits a single page, has no footer). Absent, a
   * built-in footer reads it from `pagination` and `totalRows`, and a custom `pager` is always drawn.
   */
  pageInfo?: { hasPrev: boolean; hasNext: boolean };
  /**
   * The row open beside the table (a drawer, a side panel), drawn as lit so the
   * reader can see which line the open thing belongs to.
   */
  isRowActive?: (row: T) => boolean;
  /**
   * A thin edge down the row's left side, in a status colour: how late a
   * request is, whether a month is closed. It is what a queue row's stripe
   * said, kept when the rows moved onto a table.
   */
  rowTone?: (row: T) => RowTone | undefined;
  /**
   * A row drawn across every column instead of as cells: a group's heading in
   * a grouped list, a "show more" line under a group. Returns null for an
   * ordinary row.
   */
  fullRow?: (row: T) => ReactNode | null;
  /**
   * Rows drawn under a row (a product's variants): aligned to the table's
   * columns by column id, never selectable and never part of the row model, so
   * selection and bulk actions only ever reach the parents. On a phone they are
   * listed inside the parent's card.
   */
  nestedRows?: (row: T) => NestedBlock | null;
  /**
   * On a phone nothing edits inside a row: a row this says can be changed gets an explicit "Ubah" button under
   * its values, which calls `open` (the list opens its edit sheet), and its ⋮ menu then offers no Edit of its own.
   * Absent: phone rows have no such button.
   */
  rowEdit?: { label: string; can: (row: T) => boolean; open: (row: T) => void };
  /**
   * How many values a phone row's meta line carries, the columns that matter most (`meta.priority`, then order)
   * first: `2` unless told. A table whose columns are all it has to say (a record's tab: a ledger, a history)
   * passes `"all"`, so no column falls off the card. A column marked `meta.phone` is always kept.
   */
  phoneValues?: number | "all";
  /**
   * Columns that start hidden (a list's `updated_at`, `columns[].defaultHidden`): a phone row never counts one
   * among its own values, so ticking it leaves the row as it was and adds a named line.
   */
  phoneAside?: ReadonlySet<string>;
  /**
   * Columns a person ticked in the column picker. A phone row writes each, and each of `phoneAside` that shows,
   * with its name under its own values, unless those values already hold it.
   */
  phoneAsked?: ReadonlySet<string>;

  // ── fitting the columns to the room the table has ──
  /**
   * Hide the columns that matter least (`meta.priority`, 3 first) until the rest fit the table's own width,
   * measured from its container rather than the window, so a list beside an open panel fits as well as one
   * on a full screen and no column ever slides under the pinned action columns. A column with no priority,
   * one with `meta.keep`, the utility columns (`__…`) and one in `shownColumns` are never hidden. Below
   * 640px of its own width the table draws phone rows instead.
   */
  fit?: boolean;
  /** Columns a person asked to see: kept even when the table must then scroll sideways. */
  shownColumns?: ReadonlySet<string>;
  /** Told which columns the fit hid, whenever that changes, so a column picker can offer them. */
  onFitHiddenChange?: (ids: string[]) => void;
  /** Opens the column picker, from the "+n columns" hint the header shows while columns are hidden. */
  onShowColumns?: () => void;
  /**
   * Leave out a column whose value is empty on every row of the page in hand, so a table (and a phone row)
   * shows values, not a column of dashes. Never the record's name, its status, a utility column, one marked
   * `meta.keepEmpty`, or one in `shownColumns` (a person asked for it). Off by default.
   */
  hideEmptyColumns?: boolean;
  /** Told which columns that left out, whenever that changes, so a column picker can offer them. */
  onEmptyHiddenChange?: (ids: string[]) => void;
}

export type RowTone = "good" | "warn" | "crit" | "accent";

/** The rows under one row: each child's cells by column id, and the "Show N more" toggle. */
export interface NestedBlock {
  rows: { key: string; cells: Partial<Record<string, ReactNode>> }[];
  more?: { label: string; open: boolean; onToggle: () => void };
}

/** The "Show N more" / "Show fewer" line under a row's children. */
function NestedMore({ more }: { more: NonNullable<NestedBlock["more"]> }) {
  return (
    <UnstyledButton className="bb-nested-more" aria-expanded={more.open} onClick={more.onToggle}>
      <IconChevronDown
        size={14}
        style={{
          transform: more.open ? "rotate(180deg)" : undefined,
          transition: "transform 0.12s",
        }}
      />
      {more.label}
    </UnstyledButton>
  );
}

const TONE_EDGE: Record<RowTone, string> = {
  good: "var(--bb-good)",
  warn: "var(--bb-warn)",
  crit: "var(--bb-bad)",
  accent: "var(--bb-accent)",
};

/** Rows past which the header is pinned and the table scrolls in its card. */
const STICKY_AFTER = 15;
/** Below this width of its own, the table draws each record as a phone row. */
export const PHONE_ROWS_BELOW = 640;
/** How many values a phone row's meta line carries, the columns that matter most first. */
const PHONE_META = 2;

/** A click that belongs to a control inside the row, not to the row. */
const isOwnControl = (target: EventTarget | null): boolean =>
  target instanceof Element &&
  !!target.closest(
    'button, a, input, select, textarea, label, [role="menuitem"], [role="checkbox"], [role="option"], [data-cell-editor], [data-editable-cell]',
  );

/** A column of amounts or counts: set flush right so the digits line up. */
/**
 * A column of amounts, set right. The record's name column never is, even when the field it falls back to is a
 * number (a record named by its product rather than a text field of its own): a name reads from the left.
 */
const isNumericColumn = (
  meta:
    | { fieldMeta?: { kind: string; field: string }; numeric?: boolean; role?: string }
    | undefined,
) =>
  meta?.role !== "title" &&
  (meta?.numeric === true ||
    // `numeric: false` keeps a number field's column at the start (its cell says more than the number).
    (meta?.numeric !== false &&
      meta?.fieldMeta?.kind === "number" &&
      !isLabelNumberField(meta.fieldMeta.field)));

/** The utility columns (tick box, row menu) take only the width they need. */
const SNUG_COLUMNS = new Set(["__select", "__actions"]);
/**
 * The narrowest a fitted table draws the record's name: its words on two lines, and its picture beside them.
 * The fit still counts the name at its full `meta.minWidth`; this is only the slack the drawn table may take.
 */
const TITLE_FLOOR = { plain: 120, pictured: 160 } as const;

/** A utility column of the engine's (tick box, next move, row menu): never hidden for room. */
const isUtility = (id: string) => id.startsWith("__");

/** A column's id as TanStack reads it: its `id`, else its accessor key. */
const idOf = <T,>(c: ColumnDef<T, unknown>): string =>
  c.id ?? String((c as { accessorKey?: unknown }).accessorKey ?? "");

/** A value a phone row's meta line leaves out: nothing, or the dash an empty cell reads. */
const isBlank = (v: unknown) => v === undefined || v === null || v === "" || v === "—";

/**
 * The columns pinned to the card's right edge, so the row's actions are always in reach however wide the
 * table runs: the row menu (`end`) and, left of it, the next move (`next`). Their styles are in `tokens.css`.
 */
const PIN: Record<string, "end" | "next"> = { __actions: "end", __next: "next" };

/** Widths (a share of the cell) the placeholder bars take, so a column of them does not read as a ruled block. */
const BAR_WIDTHS = [72, 54, 86, 63, 78, 48];

/** A placeholder with the room of a 40px picture tile or a round avatar. */
function PicturePlaceholder({ shape }: { shape: "square" | "wide" | "round" }) {
  return (
    <Skeleton
      className="bb-skel"
      data-skeleton-picture={shape}
      width={shape === "wide" ? 80 : 40}
      height={shape === "wide" ? 45 : 40}
      radius={shape === "round" ? "xl" : 8}
      style={{ flex: "none" }}
    />
  );
}

/** What a record's name cell holds while loading: its picture when the list has them, then two lines. */
function NamePlaceholder({ picture, n }: { picture?: "square" | "wide" | "round"; n: number }) {
  return (
    <Group gap={12} wrap="nowrap" style={{ minWidth: 0 }}>
      {picture ? <PicturePlaceholder shape={picture} /> : null}
      <Stack gap={6} style={{ flex: 1, minWidth: 0 }}>
        <Skeleton className="bb-skel" height={12} radius="sm" width={`${BAR_WIDTHS[n % 6]}%`} />
        <Skeleton
          className="bb-skel"
          height={10}
          radius="sm"
          width={`${BAR_WIDTHS[(n + 3) % 6] - 20}%`}
        />
      </Stack>
    </Group>
  );
}

/** How many placeholder rows a loading list draws. */
export const LOADING_ROWS = 6;
const PLACEHOLDER_ROWS = Array.from({ length: LOADING_ROWS }, (_, n) => n);

/**
 * Generic DataTable = the heart of every CRUD list.
 *
 * TanStack Table (headless) provides the table logic; Mantine provides the
 * rendering via <Table>. flexRender() is the bridge between them. The mode
 * here is server-side: sorting, pagination & filtering are sent to the API, not
 * computed on the client (we only hold their state).
 *
 * Built once, reused by ALL modules — each module just defines its `columns`
 * and wires the state into its own query hook. Row selection, per-column filters,
 * multi-sort and column visibility are opt-in via props.
 */

export function DataTable<T>({
  data,
  columns,
  totalRows,
  pagination,
  onPaginationChange,
  sorting,
  onSortingChange,
  isLoading,
  emptyMessage,
  emptyHint,
  emptyAction,
  error,
  errorWhat,
  onRetry,
  stale = false,
  onRowClick,
  isRowActive,
  rowTone,
  fullRow,
  nestedRows,
  rowEdit,
  phoneValues = PHONE_META,
  phoneAside,
  phoneAsked,
  exportName = "export",
  getRowId,
  enableRowSelection,
  rowSelection,
  onRowSelectionChange,
  selectMode = false,
  onSelectModeChange,
  enableMultiSort,
  columnFilters,
  onColumnFiltersChange,
  columnVisibility,
  onColumnVisibilityChange,
  toolbarActions,
  density: densityProp,
  onDensityChange,
  withOptionsMenu = true,
  flush = false,
  pager,
  pageInfo,
  fit = false,
  shownColumns,
  onFitHiddenChange,
  onShowColumns,
  hideEmptyColumns = false,
  onEmptyHiddenChange,
}: DataTableProps<T>) {
  const t = useT();
  const pageCount = Math.max(1, Math.ceil(totalRows / pagination.pageSize));
  // Is there a page before or after this one? A list with neither has no footer.
  const hasPrev = pageInfo?.hasPrev ?? pagination.pageIndex > 0;
  const hasNext = pageInfo?.hasNext ?? (pagination.pageIndex + 1) * pagination.pageSize < totalRows;
  // A custom pager that does not say (no `pageInfo`) is always drawn, as it was.
  const showFooter = pageInfo !== undefined || pager === undefined ? hasPrev || hasNext : true;

  // The table's own width decides how it is drawn, once it is known (a list beside an open panel is narrow
  // on a wide screen); until then, the screen's.
  const [root, setRoot] = useState<HTMLDivElement | null>(null);
  const width = useWidth(root);
  const phoneScreen = useMediaQuery(`(max-width: ${PHONE_ROWS_BELOW - 1}px)`) ?? false;
  const cards = width > 0 ? width < PHONE_ROWS_BELOW : phoneScreen;

  // What an empty list says, with the one way out under it: in a table row on a wide list, on its own on a phone.
  const emptyBlock = (
    <Center py={40} px="md">
      <Stack gap={10} align="center" maw={360}>
        <StateArt
          kind="empty"
          place="area"
          fallback={
            <span className="bb-empty-mark" aria-hidden>
              <IconInbox size={18} stroke={1.6} />
            </span>
          }
        />
        <Text c="var(--bb-text)" size="sm" ta="center">
          {emptyMessage ?? t("table.empty")}
        </Text>
        {emptyHint ? (
          <Text c="dimmed" size="xs" ta="center" mt={-4}>
            {emptyHint}
          </Text>
        ) : null}
        {emptyAction}
      </Stack>
    </Center>
  );

  // ── Empty columns: a column with nothing in it on this page has no place on it ──
  const emptyIds = useMemo(() => {
    if (!hideEmptyColumns || isLoading || data.length === 0) return [];
    return columns
      .filter((c) => {
        const id = idOf(c);
        const meta = c.meta;
        const read = (c as { accessorFn?: (row: T, index: number) => unknown }).accessorFn;
        if (!read || isUtility(id) || columnVisibility?.[id] === false) return false;
        if (meta?.keep || meta?.keepEmpty || meta?.role || shownColumns?.has(id)) return false;
        return data.every((row, i) => isBlank(read(row, i)));
      })
      .map(idOf);
  }, [hideEmptyColumns, isLoading, data, columns, columnVisibility, shownColumns]);
  const emptyKey = emptyIds.join(",");
  const reportEmpty = useRef(onEmptyHiddenChange);
  reportEmpty.current = onEmptyHiddenChange;
  useLayoutEffect(() => {
    reportEmpty.current?.(emptyKey ? emptyKey.split(",") : []);
  }, [emptyKey]);

  // ── Fitting: the columns that matter least give way until the rest fit ──
  const fitting = fit && !cards;
  const fitCols = useMemo<FitColumn[]>(
    () =>
      columns
        .filter((c) => columnVisibility?.[idOf(c)] !== false && !emptyIds.includes(idOf(c)))
        .map((c) => {
          const id = idOf(c);
          const meta = c.meta;
          return {
            id,
            width: meta?.minWidth ?? (isUtility(id) ? 40 : MIN_COLUMN_WIDTH),
            priority: meta?.priority ?? 3,
            keep: !meta?.priority || !!meta.keep || isUtility(id) || !!shownColumns?.has(id),
          };
        }),
    [columns, columnVisibility, shownColumns, emptyIds],
  );
  // The widths are estimates. When the table still measures wider than its room, one more column goes. The
  // count is kept for this width, this set of columns and these rows only: what overflowed was one page's
  // values, so other rows (another tab, a filter, the next page) start again from the estimates. Keyed on the
  // rows' ids, not the array, which a caller may build anew on every render.
  const rowsKey = useMemo(
    () => data.map((row, i) => (getRowId ? getRowId(row) : i)).join(","),
    [data, getRowId],
  );
  const fitKey = `${width}|${fitCols.map((c) => c.id).join(",")}|${rowsKey}`;
  const [correction, setCorrection] = useState({ key: "", extra: 0 });
  const extra = correction.key === fitKey ? correction.extra : 0;
  const autoHidden = useMemo(
    () => (fitting ? fitColumns(fitCols, width, extra) : []),
    [fitting, fitCols, width, extra],
  );
  const autoKey = autoHidden.join(",");
  // biome-ignore lint/correctness/useExhaustiveDependencies: keyed on the hidden ids, not the array's identity
  const visibility = useMemo(
    () =>
      autoHidden.length || emptyIds.length
        ? {
            ...(columnVisibility ?? {}),
            ...Object.fromEntries([...autoHidden, ...emptyIds].map((id) => [id, false])),
          }
        : columnVisibility,
    [columnVisibility, autoKey, emptyKey],
  );
  const reportFit = useRef(onFitHiddenChange);
  reportFit.current = onFitHiddenChange;
  useLayoutEffect(() => {
    reportFit.current?.(autoKey ? autoKey.split(",") : []);
  }, [autoKey]);
  const tableRef = useRef<HTMLTableElement>(null);
  const hideable = fitCols.filter((c) => !c.keep).length;
  useLayoutEffect(() => {
    if (!fitting || width <= 0 || autoHidden.length >= hideable) return;
    const drawn = tableRef.current?.getBoundingClientRect().width ?? 0;
    if (drawn > width + 1) setCorrection({ key: fitKey, extra: extra + 1 });
  });

  const table = useReactTable({
    data,
    columns,
    pageCount,
    state: {
      pagination,
      sorting,
      ...(rowSelection ? { rowSelection } : {}),
      ...(columnFilters ? { columnFilters } : {}),
      ...(visibility ? { columnVisibility: visibility } : {}),
    },
    getRowId,
    enableRowSelection,
    enableMultiSort,
    enableMultiRemove: true,
    // Label click → shift-key decides multi (TanStack default); menu items pass the
    // multi flag explicitly via toggleSorting's 2nd arg.
    onPaginationChange,
    onSortingChange,
    onRowSelectionChange,
    onColumnFiltersChange,
    onColumnVisibilityChange,
    manualPagination: true,
    manualSorting: true,
    manualFiltering: true,
    getCoreRowModel: getCoreRowModel(),
  });

  // Phone rows: a long press on one selects it and starts selection mode; while the mode is on, or any row is
  // selected, every row shows a tick and a tap toggles it.
  const canSelectRows = !!enableRowSelection && cards;
  const picking = canSelectRows && (selectMode || Object.values(rowSelection ?? {}).some(Boolean));
  const pressRow = useLongPress((id) => {
    const row = table.getRow(id);
    if (!row?.getCanSelect()) return;
    row.toggleSelected(true);
    onSelectModeChange?.(true);
  }, isOwnControl);

  const colCount = table.getVisibleLeafColumns().length;
  const multiSortActive = enableMultiSort && sorting.length > 1;
  const [ownDensity, setOwnDensity] = useState<Density>("comfortable");
  const density = densityProp ?? ownDensity;
  const setDensity = onDensityChange ?? setOwnDensity;

  // Nothing to draw when the screen has taken the menu and no rows are selected
  // — an empty row would still spend the stack's gap above the table.
  const showToolbar = withOptionsMenu || !!toolbarActions;

  // Inside a card the separating is done by the card's own rules, so the pieces
  // sit against each other and carry their own padding instead.
  const band = flush ? { padding: "10px 16px" } : undefined;

  // The "+n columns" hint sits in the header of the record's name (else the first data column).
  const visibleLeaves = table.getVisibleLeafColumns();
  const titleMeta = visibleLeaves.find((c) => c.columnDef.meta?.role === "title")?.columnDef.meta;
  const hintColumn =
    autoHidden.length && onShowColumns
      ? (
          visibleLeaves.find((c) => c.columnDef.meta?.role === "title") ??
          visibleLeaves.find((c) => !isUtility(c.id))
        )?.id
      : undefined;

  return (
    <Stack
      gap={flush ? 0 : "sm"}
      ref={setRoot}
      // Tab from an editing cell opens the next editable cell within this table.
      data-cell-grid
      data-fit-hidden={fitting ? autoKey : undefined}
      data-fit-extra={fitting && extra ? extra : undefined}
    >
      {error != null && (
        <LoadError
          error={error}
          what={errorWhat ?? t("table.thisList")}
          onRetry={onRetry}
          style={flush ? band : undefined}
        />
      )}
      {showToolbar && (
        <Group
          justify="space-between"
          gap="xs"
          wrap="nowrap"
          align="center"
          style={flush ? { ...band, borderBottom: "1px solid var(--bb-rule)" } : undefined}
        >
          <Group gap="xs" style={{ flex: 1, minWidth: 0 }}>
            {toolbarActions}
          </Group>
          {withOptionsMenu && (
            <DataTableToolbar
              table={table}
              density={density}
              onDensityChange={setDensity}
              exportName={exportName}
              showColumns={!!onColumnVisibilityChange}
            />
          )}
        </Group>
      )}
      {/* Under 640px of its own width a table hides the columns that matter (status, amounts) off the edge,
          so each record becomes a flat row: its name (with its picture), the two values that matter most (and
          those a resource keeps on every phone row) on one line, the status pill at the right, every row action
          behind one ⋮ at the top right, and the next move and the edit button under it.
          Loading and error states keep the table's. An empty list says so in a block as wide as the room it
          has: inside a table wider than the phone, the sentence would sit centred off the right edge. */}
      {cards && isLoading ? (
        <div className="bb-phone-rows" data-phone-loading aria-busy="true">
          {PLACEHOLDER_ROWS.map((n) => (
            <div key={n} className="bb-phone-row" data-phone-placeholder>
              <div className="bb-phone-head">
                <div className="bb-phone-lead">
                  <NamePlaceholder picture={titleMeta?.picture} n={n} />
                </div>
              </div>
              <div className="bb-phone-extra bb-phone-meta">
                <Skeleton
                  className="bb-skel"
                  height={10}
                  radius="sm"
                  width={`${BAR_WIDTHS[(n + 1) % 6]}%`}
                />
              </div>
            </div>
          ))}
        </div>
      ) : cards && !isLoading && data.length === 0 && error == null ? (
        <div className="bb-phone-empty" data-phone-empty>
          {emptyBlock}
        </div>
      ) : cards && !isLoading && data.length > 0 ? (
        <CellSurface.Provider value="phone">
          <div className="bb-phone-rows" style={stale ? { opacity: 0.45 } : undefined}>
            {table.getRowModel().rows.map((row) => {
              const whole = fullRow?.(row.original);
              if (whole != null) return <Box key={row.id}>{whole}</Box>;
              const cells = row.getVisibleCells().filter((c) => c.column.id !== "__select");
              const lead =
                cells.find((c) => c.column.columnDef.meta?.role === "title") ??
                cells.find((c) => !isUtility(c.column.id));
              const status = cells.find((c) => c.column.columnDef.meta?.role === "status");
              const menu = cells.find((c) => c.column.id === "__actions");
              const next = cells.find((c) => c.column.id === "__next");
              // The row's controls (a switch, a link) stay in reach on a line of their own, whatever room the
              // values leave, and are never counted among them.
              const controls = cells.filter(
                (c) =>
                  c !== lead &&
                  c !== status &&
                  !isUtility(c.column.id) &&
                  c.column.columnDef.meta?.control,
              );
              const held = cells
                .filter((c) => c !== lead && c !== status && !isUtility(c.column.id))
                .filter((c) => !c.column.columnDef.meta?.control)
                // A value the resource keeps on every phone row stays even when its text reads empty: its cell
                // may draw what the text does not hold (a total worked out from the row).
                .filter(
                  (c) =>
                    c.column.columnDef.meta?.phone ||
                    !c.column.accessorFn ||
                    !isBlank(c.getValue()),
                );
              const values = held
                .filter((c) => !phoneAside?.has(c.column.id))
                .map((c, order) => ({ c, order, p: c.column.columnDef.meta?.priority ?? 3 }))
                .sort((a, b) => a.p - b.p || a.order - b.order)
                // The ones that matter most (two unless `phoneValues` says otherwise), and every value the resource asks a phone row to keep (`meta.phone`).
                .filter(
                  (v, rank) =>
                    phoneValues === "all" || rank < phoneValues || v.c.column.columnDef.meta?.phone,
                )
                .map((v) => v.c);
              // What a person switched on and the values above do not hold, each with its name.
              const named = held.filter(
                (c) =>
                  !values.includes(c) &&
                  (phoneAside?.has(c.column.id) || phoneAsked?.has(c.column.id)) &&
                  !(c.column.accessorFn && isBlank(c.getValue())),
              );
              const block = nestedRows?.(row.original);
              const tone = rowTone?.(row.original);
              const active = isRowActive?.(row.original);
              // The row's own edit button (it opens the edit sheet): under the values, beside the next move, so
              // the name keeps the head's width; the row's menu then leaves its Edit out. A row with no values
              // and no next move keeps it on the status's line rather than spend a line of its own.
              const edits = !picking && !!rowEdit?.can(row.original);
              // A card with more values than the default two has no room beside them for the pill: it would squeeze
              // the values into a few characters a line. The pill takes the line under the name instead.
              const statusOwnLine = !!status && values.length > PHONE_META;
              const editBeside = edits && values.length === 0 && !!status && !next;
              const editButton =
                edits && rowEdit ? (
                  <Button
                    variant="default"
                    size="compact-sm"
                    h={32}
                    px={14}
                    data-phone-edit
                    onClick={(e) => {
                      e.stopPropagation();
                      rowEdit.open(row.original);
                    }}
                  >
                    {rowEdit.label}
                  </Button>
                ) : null;
              const labelOf = (c: (typeof cells)[number]) =>
                c.column.columnDef.meta?.bare
                  ? null
                  : typeof c.column.columnDef.header === "string"
                    ? c.column.columnDef.header
                    : null;
              return (
                <div
                  key={row.id}
                  className="bb-phone-row"
                  data-phone-row
                  data-selecting={picking || undefined}
                  data-selected={picking && row.getIsSelected() ? "" : undefined}
                  aria-current={active ? "true" : undefined}
                  style={tone ? { boxShadow: `inset 3px 0 0 ${TONE_EDGE[tone]}` } : undefined}
                  {...(canSelectRows && onSelectModeChange ? pressRow(row.id) : {})}
                  {...(picking
                    ? {
                        // Selecting: a tap ticks the row instead of opening it.
                        role: "button",
                        tabIndex: 0,
                        "aria-pressed": row.getIsSelected(),
                        onClick: (e: React.MouseEvent) => {
                          if (isOwnControl(e.target)) return;
                          row.toggleSelected();
                        },
                        onKeyDown: (e: React.KeyboardEvent) => {
                          if ((e.key === "Enter" || e.key === " ") && !isOwnControl(e.target)) {
                            e.preventDefault();
                            row.toggleSelected();
                          }
                        },
                      }
                    : onRowClick
                      ? {
                          role: "button",
                          tabIndex: 0,
                          onClick: (e: React.MouseEvent) => {
                            if (isOwnControl(e.target)) return;
                            onRowClick(row.original);
                          },
                          onKeyDown: (e: React.KeyboardEvent) => {
                            if (e.key === "Enter" && !isOwnControl(e.target))
                              onRowClick(row.original);
                          },
                        }
                      : {})}
                >
                  <div className="bb-phone-head">
                    {picking ? (
                      <Checkbox
                        className="bb-phone-tick"
                        aria-label={t("list.select.row")}
                        checked={row.getIsSelected()}
                        disabled={!row.getCanSelect()}
                        onChange={row.getToggleSelectedHandler()}
                      />
                    ) : null}
                    <div className="bb-phone-lead">
                      {lead ? flexRender(lead.column.columnDef.cell, lead.getContext()) : null}
                    </div>
                    {menu && !picking ? (
                      <div className="bb-phone-menu">
                        <PhoneRowEdits.Provider value={edits}>
                          {flexRender(menu.column.columnDef.cell, menu.getContext())}
                        </PhoneRowEdits.Provider>
                      </div>
                    ) : null}
                  </div>
                  {statusOwnLine && status ? (
                    <div className="bb-phone-extra bb-phone-status-row" data-phone-status-row>
                      {flexRender(status.column.columnDef.cell, status.getContext())}
                    </div>
                  ) : null}
                  {values.length || (status && !statusOwnLine) ? (
                    <div className="bb-phone-extra bb-phone-meta" data-phone-meta>
                      {editBeside ? editButton : null}
                      <div className="bb-phone-values">
                        <div className="bb-phone-values-run">
                          {values.map((c) => (
                            <span key={c.id} className="bb-phone-value">
                              {labelOf(c) ? (
                                <span className="bb-phone-label">{labelOf(c)}</span>
                              ) : null}
                              {flexRender(c.column.columnDef.cell, c.getContext())}
                            </span>
                          ))}
                        </div>
                      </div>
                      {status && !statusOwnLine ? (
                        <div className="bb-phone-status">
                          {flexRender(status.column.columnDef.cell, status.getContext())}
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                  {named.length ? (
                    <div className="bb-phone-extra bb-phone-named" data-phone-named>
                      {named.map((c) => (
                        <span key={c.id} className="bb-phone-value">
                          {typeof c.column.columnDef.header === "string" ? (
                            <span className="bb-phone-label">{c.column.columnDef.header}:</span>
                          ) : null}
                          {flexRender(c.column.columnDef.cell, c.getContext())}
                        </span>
                      ))}
                    </div>
                  ) : null}
                  {controls.length && !picking ? (
                    <div
                      className="bb-phone-extra"
                      data-phone-controls
                      style={{
                        display: "flex",
                        flexWrap: "wrap",
                        alignItems: "center",
                        columnGap: 16,
                        rowGap: 6,
                        fontSize: 13,
                      }}
                    >
                      {controls.map((c) => (
                        <span
                          key={c.id}
                          data-phone-control={c.column.id}
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 6,
                            minWidth: 0,
                          }}
                        >
                          {labelOf(c) ? <span className="bb-phone-label">{labelOf(c)}</span> : null}
                          {flexRender(c.column.columnDef.cell, c.getContext())}
                        </span>
                      ))}
                    </div>
                  ) : null}
                  {(next || (edits && !editBeside)) && !picking ? (
                    <div className="bb-phone-extra bb-phone-next" data-phone-actions>
                      {next ? flexRender(next.column.columnDef.cell, next.getContext()) : null}
                      {editButton}
                    </div>
                  ) : null}
                  {block && block.rows.length > 0 ? (
                    <div className="bb-phone-extra bb-phone-nested" data-phone-nested>
                      {block.rows.map((child) => (
                        <div key={child.key} className="bb-phone-child">
                          <div className="bb-phone-child-name">
                            {lead ? child.cells[lead.column.id] : null}
                          </div>
                          <div className="bb-phone-meta bb-phone-child-values">
                            <div className="bb-phone-values">
                              <div className="bb-phone-values-run">
                                {values
                                  .filter((c) => child.cells[c.column.id] != null)
                                  .map((c) => (
                                    <span key={c.column.id} className="bb-phone-value">
                                      {labelOf(c) ? (
                                        <span className="bb-phone-label">{labelOf(c)}</span>
                                      ) : null}
                                      {child.cells[c.column.id]}
                                    </span>
                                  ))}
                              </div>
                            </div>
                            {status && child.cells[status.column.id] != null ? (
                              <span className="bb-phone-status">
                                {child.cells[status.column.id]}
                              </span>
                            ) : null}
                          </div>
                        </div>
                      ))}
                      {block.more ? <NestedMore more={block.more} /> : null}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        </CellSurface.Provider>
      ) : (
        /* A long page keeps its column names in view: past a screenful the
          table scrolls inside its card with the header pinned. */
        <Table.ScrollContainer
          // A fitted table is never wider than its room; a fixed floor would make it scroll anyway.
          minWidth={fit ? 0 : 640}
          maxHeight={data.length > STICKY_AFTER ? "min(72vh, 760px)" : undefined}
          // No gutter kept for the scrollbar: it floats over the rows when shown, so the header's rule and the
          // row dividers run to the card's right edge, under the pinned columns too.
          scrollAreaProps={{ offsetScrollbars: false }}
        >
          <Table
            ref={tableRef}
            className="bb-table"
            // Where the next-move column stops: against the row menu when there is one, else the edge.
            data-pin-end={
              table.getVisibleLeafColumns().some((c) => c.id === "__actions") || undefined
            }
            stickyHeader={data.length > STICKY_AFTER}
            withTableBorder={!flush}
            verticalSpacing={density === "compact" ? 4 : 8}
            fz={density === "compact" ? "xs" : "sm"}
          >
            <Table.Thead>
              {table.getHeaderGroups().map((hg) => (
                <Table.Tr key={hg.id}>
                  {hg.headers.map((header) => {
                    const canSort = header.column.getCanSort();
                    const sorted = header.column.getIsSorted();
                    const isSelectCol = header.column.id === "__select";
                    const numeric = isNumericColumn(header.column.columnDef.meta);
                    const snug = SNUG_COLUMNS.has(header.column.id);
                    const words = header.column.columnDef.header;
                    return (
                      <Table.Th
                        key={header.id}
                        data-pin={PIN[header.column.id]}
                        style={{
                          userSelect: "none",
                          // A long label ("Sold in 30 days") takes two lines rather than widening its column.
                          whiteSpace: "normal",
                          textWrap: "balance",
                          // The record's name takes the room the other columns leave; they keep to what they need.
                          width: snug
                            ? 1
                            : fit && header.column.columnDef.meta?.role === "title"
                              ? "100%"
                              : undefined,
                          // Never narrower than a two-line header needs, nor than its values do while fitted. A fitted
                          // record's name keeps its full width in the estimate, but drawn it may give up to
                          // `TITLE_FLOOR` of it, so a table a few pixels short of room narrows the name rather than
                          // hiding a whole column.
                          minWidth: snug
                            ? undefined
                            : fit && header.column.columnDef.meta?.role === "title"
                              ? Math.min(
                                  header.column.columnDef.meta.minWidth ?? MIN_COLUMN_WIDTH,
                                  header.column.columnDef.meta.picture
                                    ? TITLE_FLOOR.pictured
                                    : TITLE_FLOOR.plain,
                                )
                              : (header.column.columnDef.meta?.minWidth ?? MIN_COLUMN_WIDTH),
                        }}
                      >
                        <Group gap={4} wrap="nowrap" justify="space-between">
                          <Group
                            gap={4}
                            wrap="nowrap"
                            justify={numeric ? "flex-end" : undefined}
                            onClick={canSort ? header.column.getToggleSortingHandler() : undefined}
                            style={{ cursor: canSort ? "pointer" : "default", flex: 1 }}
                          >
                            {typeof words === "string" && words ? (
                              // Two lines at most; the whole header on hover.
                              <span className="bb-th-label" title={words}>
                                {words}
                              </span>
                            ) : (
                              flexRender(header.column.columnDef.header, header.getContext())
                            )}
                            {canSort &&
                              (sorted === "asc" ? (
                                <IconArrowUp size={14} />
                              ) : sorted === "desc" ? (
                                <IconArrowDown size={14} />
                              ) : (
                                // Shown when the header is under the pointer: a sort
                                // arrow on every column read as noise.
                                <IconArrowsSort size={14} className="bb-sort-idle" />
                              ))}
                            {multiSortActive && sorted && (
                              <Badge size="xs" circle variant="light" color="brand">
                                {header.column.getSortIndex() + 1}
                              </Badge>
                            )}
                          </Group>
                          {header.column.id === hintColumn ? (
                            <UnstyledButton
                              className="bb-cols-hint"
                              data-cols-hint
                              aria-label={t("table.columns.moreLabel", {
                                count: autoHidden.length,
                              })}
                              title={t("table.columns.moreLabel", { count: autoHidden.length })}
                              onClick={(e) => {
                                e.stopPropagation();
                                onShowColumns?.();
                              }}
                            >
                              {t("table.columns.more", { count: autoHidden.length })}
                            </UnstyledButton>
                          ) : null}
                          {!isSelectCol && (
                            <ColumnHeaderMenu
                              header={header}
                              table={table}
                              enableMultiSort={enableMultiSort}
                            />
                          )}
                        </Group>
                      </Table.Th>
                    );
                  })}
                </Table.Tr>
              ))}
            </Table.Thead>
            <Table.Tbody
              aria-busy={isLoading || stale || undefined}
              style={stale ? { opacity: 0.45, transition: "opacity 120ms" } : undefined}
            >
              {stale && !isLoading && data.length > 0 ? (
                <Table.Tr>
                  <Table.Td colSpan={colCount}>
                    <Group gap={8} justify="center" py={4}>
                      <Loader size="xs" />
                      <Text size="xs" c="dimmed">
                        {t("common.loading")}
                      </Text>
                    </Group>
                  </Table.Td>
                </Table.Tr>
              ) : null}
              {isLoading ? (
                // Rows shaped like the real ones: a cell for each visible column, so the table does not jump
                // when they arrive.
                PLACEHOLDER_ROWS.map((n) => (
                  <Table.Tr key={`skeleton-${n}`} data-placeholder-row>
                    {visibleLeaves.map((col, ci) => {
                      const meta = col.columnDef.meta;
                      const numeric = isNumericColumn(meta);
                      return (
                        <Table.Td
                          key={col.id}
                          data-pin={PIN[col.id]}
                          style={numeric ? { textAlign: "right" } : undefined}
                        >
                          {col.id === "__select" ? (
                            <Skeleton className="bb-skel" height={16} width={16} radius={4} />
                          ) : col.id === "__actions" ? (
                            <Skeleton className="bb-skel" height={20} width={20} circle />
                          ) : col.id === "__next" ? (
                            <Skeleton className="bb-skel" height={24} width={72} radius="xl" />
                          ) : meta?.role === "title" ? (
                            <NamePlaceholder picture={meta.picture} n={n} />
                          ) : meta?.role === "status" ? (
                            <Skeleton className="bb-skel" height={20} width={64} radius="xl" />
                          ) : (
                            <Skeleton
                              className="bb-skel"
                              height={12}
                              radius="sm"
                              width={`${BAR_WIDTHS[(n * 2 + ci) % 6]}%`}
                              ml={numeric ? "auto" : undefined}
                            />
                          )}
                        </Table.Td>
                      );
                    })}
                  </Table.Tr>
                ))
              ) : error != null && data.length === 0 ? (
                // A failed load is not an empty list: the message above says what
                // happened, so the table stays quiet rather than saying "none".
                <Table.Tr>
                  <Table.Td colSpan={colCount}>
                    <Center py="md">
                      <Text c="dimmed" size="sm">
                        —
                      </Text>
                    </Center>
                  </Table.Td>
                </Table.Tr>
              ) : data.length === 0 ? (
                <Table.Tr>
                  <Table.Td colSpan={colCount}>{emptyBlock}</Table.Td>
                </Table.Tr>
              ) : (
                table.getRowModel().rows.map((row) => {
                  const whole = fullRow?.(row.original);
                  if (whole != null)
                    return (
                      <Table.Tr key={row.id} data-full-row>
                        <Table.Td colSpan={colCount} p={0}>
                          {whole}
                        </Table.Td>
                      </Table.Tr>
                    );
                  const block = nestedRows?.(row.original);
                  return (
                    <Fragment key={row.id}>
                      <Table.Tr
                        data-selected={row.getIsSelected() || undefined}
                        data-has-nested={block?.rows.length ? true : undefined}
                        aria-current={isRowActive?.(row.original) ? "true" : undefined}
                        style={
                          isRowActive?.(row.original)
                            ? { background: "var(--bb-surface-sunken)" }
                            : undefined
                        }
                        {...(onRowClick
                          ? {
                              tabIndex: 0,
                              style: {
                                cursor: "pointer",
                                ...(isRowActive?.(row.original)
                                  ? { background: "var(--bb-surface-sunken)" }
                                  : {}),
                              },
                              onClick: (e: React.MouseEvent) => {
                                if (isOwnControl(e.target)) return;
                                onRowClick(row.original);
                              },
                              onKeyDown: (e: React.KeyboardEvent) => {
                                if (e.key === "Enter" && !isOwnControl(e.target))
                                  onRowClick(row.original);
                              },
                            }
                          : {})}
                      >
                        {row.getVisibleCells().map((cell, i) => {
                          const tone = i === 0 ? rowTone?.(row.original) : undefined;
                          const numeric = isNumericColumn(cell.column.columnDef.meta);
                          return (
                            <Table.Td
                              key={cell.id}
                              data-pin={PIN[cell.column.id]}
                              style={{
                                ...(tone ? { boxShadow: `inset 3px 0 0 ${TONE_EDGE[tone]}` } : {}),
                                ...(numeric
                                  ? { textAlign: "right", fontVariantNumeric: "tabular-nums" }
                                  : {}),
                              }}
                            >
                              {flexRender(cell.column.columnDef.cell, cell.getContext())}
                            </Table.Td>
                          );
                        })}
                      </Table.Tr>
                      {block?.rows.map((child, ci) => (
                        <Table.Tr
                          key={child.key}
                          data-nested
                          data-nested-last={
                            ci === block.rows.length - 1 && !block.more ? true : undefined
                          }
                        >
                          {row.getVisibleCells().map((cell) => (
                            <Table.Td
                              key={cell.column.id}
                              data-pin={PIN[cell.column.id]}
                              style={
                                isNumericColumn(cell.column.columnDef.meta) ||
                                (cell.column.columnDef.meta as { numeric?: boolean } | undefined)
                                  ?.numeric
                                  ? { textAlign: "right", fontVariantNumeric: "tabular-nums" }
                                  : undefined
                              }
                            >
                              {child.cells[cell.column.id] ?? null}
                            </Table.Td>
                          ))}
                        </Table.Tr>
                      ))}
                      {block?.more ? (
                        <Table.Tr data-nested data-nested-last>
                          <Table.Td />
                          <Table.Td colSpan={colCount - 1}>
                            <NestedMore more={block.more} />
                          </Table.Td>
                        </Table.Tr>
                      ) : null}
                    </Fragment>
                  );
                })
              )}
            </Table.Tbody>
          </Table>
        </Table.ScrollContainer>
      )}

      {/* No pager or total under a failed load: "0 total", or the previous
          view's "of 13,000", would state a count nobody has read. A list with nothing before or after the
          page in hand (empty, or all on one page) has no footer at all. */}
      {error != null || !showFooter ? null : (
        <Group
          justify="space-between"
          style={
            flush
              ? {
                  ...band,
                  borderTop: "1px solid var(--bb-rule)",
                  background: "var(--bb-table-foot-bg)",
                }
              : undefined
          }
        >
          {pager !== undefined ? (
            typeof pager === "function" ? (
              pager({ compact: cards })
            ) : (
              pager
            )
          ) : cards ? (
            <CompactPager
              range={
                totalRows > 0
                  ? t("list.range.spanOf", {
                      from: pagination.pageIndex * pagination.pageSize + 1,
                      to: pagination.pageIndex * pagination.pageSize + data.length,
                      total: totalRows,
                    })
                  : t("list.range.span", {
                      from: pagination.pageIndex * pagination.pageSize + 1,
                      to: pagination.pageIndex * pagination.pageSize + data.length,
                    })
              }
              canPrev={hasPrev}
              canNext={hasNext}
              onPrev={() =>
                onPaginationChange({ ...pagination, pageIndex: pagination.pageIndex - 1 })
              }
              onNext={() =>
                onPaginationChange({ ...pagination, pageIndex: pagination.pageIndex + 1 })
              }
              busy={isLoading}
            />
          ) : (
            <>
              <Group gap="xs">
                <Text size="sm" c="dimmed">
                  {t("table.rowsPerPage")}
                </Text>
                <Select
                  size="xs"
                  w={80}
                  value={String(pagination.pageSize)}
                  // A screen may page by its own size (six on a half-width card);
                  // the picker offers it too, or it would show as blank.
                  data={[...new Set([10, 25, 50, 100, pagination.pageSize])]
                    .sort((x, y) => x - y)
                    .map(String)}
                  onChange={(v) => onPaginationChange({ pageIndex: 0, pageSize: Number(v) || 10 })}
                  allowDeselect={false}
                />
                <Text size="sm" c="dimmed">
                  {t("table.total", { count: totalRows })}
                </Text>
              </Group>
              <Pagination
                size="sm"
                total={pageCount}
                value={pagination.pageIndex + 1}
                onChange={(page) => onPaginationChange({ ...pagination, pageIndex: page - 1 })}
              />
            </>
          )}
        </Group>
      )}
    </Stack>
  );
}
