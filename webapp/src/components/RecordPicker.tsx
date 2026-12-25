import { Button, Checkbox, SegmentedControl, TextInput } from "@mantine/core";
import { useDebouncedValue } from "@mantine/hooks";
import { IconSearch } from "@tabler/icons-react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { type ReactNode, useEffect, useState } from "react";
import { useT } from "@/lib/i18n";
import { AdaptiveSheet, SHEET_BELOW } from "./AdaptiveSheet";
import { LoadError } from "./LoadError";
import { RowSkeleton } from "./page/Skeletons";
import s from "./recordPicker.module.css";

/** Below this width the chooser rises from the foot of the screen instead of opening in the middle of it. */
export const RECORD_PICKER_SHEET_BELOW = SHEET_BELOW;

/** One page of what a tab offers, and whether another follows it. */
export interface RecordPage<Row> {
  rows: Row[];
  hasMore: boolean;
}

/** One list the chooser offers, with how it is read, drawn and answered. */
export interface RecordPickerTab<Row> {
  /** Names the tab and its cache; put in whatever the rows depend on (a buyer's id), so another buyer's rows never show. */
  key: string;
  label: string;
  /** One page for what was typed: `page` counts from 1, `term` is empty until something is typed. */
  read: (query: { term: string; page: number }) => Promise<RecordPage<Row>>;
  rowKey: (row: Row) => string;
  /** The row's body, usually a flat `RecordCard`; the chooser wraps it in the button. */
  render: (row: Row) => ReactNode;
  /** What the row is called for assistive technology. */
  rowLabel: (row: Row) => string;
  /**
   * Called with the row that was pressed; the chooser does not close itself. Left out when the chooser takes
   * several rows (`multiple`), which hands them over together.
   */
  onPick?: (row: Row) => void;
  /** The search box's words ("Search products"); "Search" by default. */
  searchLabel?: string;
  /** False when the list cannot be searched: the box is left out. */
  searchable?: boolean;
  /** Said when the list is empty and nothing was typed ("No orders yet."). */
  empty?: string;
  /** What the list is called when it fails to load ("the products"). */
  what?: string;
}

/**
 * What the chooser does when it takes several rows: each row has a tick, what is ticked stays ticked across
 * searches and tabs, and one button hands everything over.
 */
export interface RecordPickerMultiple<Row> {
  /** Called with every ticked row, in the order they were ticked, when the person presses the button. */
  onConfirm: (rows: Row[]) => void;
  /** Rows chosen before the chooser opened: shown ticked, and they cannot be unticked or counted again. */
  isChosen?: (row: Row) => boolean;
  /** The button's words for `count` ticked rows ("Add (3)"); the language's own by default. */
  confirmLabel?: (count: number) => string;
  /** The "Select all" tick over the rows loaded (default on; always left out when `max` is set). */
  selectAll?: boolean;
  /**
   * The most rows that may be ticked (not counting rows already chosen): once that many are ticked the other rows
   * cannot be ticked until one is unticked, and the foot reads "2 of 3 chosen".
   */
  max?: number;
}

/** What a product's own controls over the list (a filter, a "take everything") can do with the ticks. */
export interface RecordPickerSelection<Row> {
  /** How many rows are ticked now. */
  count: number;
  /** Ticks these rows, over what is ticked; rows already chosen are left out. */
  select: (rows: readonly Row[]) => void;
  /** Unticks everything. */
  clear: () => void;
}

/** A tab list holding tabs of different rows: each tab keeps its own row type. */
// biome-ignore lint/suspicious/noExplicitAny: each tab keeps its own row type; the chooser never mixes them
export type AnyRecordPickerTab = RecordPickerTab<any>;

/**
 * A chooser for one record, or several, out of lists the product supplies: a dialog (a sheet rising from the foot
 * on a phone) with a tab for each list, a search box that reads again as the person types, the rows, and "Load
 * more" while the list has more. The product says how each list is read (`read`), how a row looks (`render`) and
 * what choosing it does (`onPick`); the chooser owns the frame, the debounce, the paging and the loading, empty and
 * failed states. A single tab draws no tab bar.
 *
 *   <RecordPicker opened={open} onClose={close} title="Attach a record"
 *     tabs={[{ key: "plans", label: "Plans", read, rowKey, render, rowLabel, onPick }]} />
 *
 * With `multiple` each row is ticked instead of pressed, and what is ticked stays ticked across searches, tabs and
 * pages until the foot's button hands it all to `onConfirm`; `rowKey` must then be unique across the tabs. `header`
 * draws the product's own controls between the search and the list (a brand filter, "take everything") and is given
 * the ticks to act on. A filter that changes what `read` returns goes in the tab's `key`, which names its cache.
 *
 *   <RecordPicker opened={open} onClose={close} title="Add products" tabs={[{ …, onPick: undefined }]}
 *     multiple={{ onConfirm: (rows) => { add(rows); close(); }, isChosen: (row) => has(row.id) }} />
 *
 * Needs a `QueryClientProvider`.
 */
export function RecordPicker({
  opened,
  onClose,
  title,
  tabs,
  multiple,
  header,
}: {
  opened: boolean;
  onClose: () => void;
  title: ReactNode;
  tabs: readonly AnyRecordPickerTab[];
  /** Takes several rows at once; see above. */
  // biome-ignore lint/suspicious/noExplicitAny: each tab keeps its own row type; the chooser never mixes them
  multiple?: RecordPickerMultiple<any>;
  /** The product's own controls between the search box and the list. */
  // biome-ignore lint/suspicious/noExplicitAny: each tab keeps its own row type; the chooser never mixes them
  header?: (selection: RecordPickerSelection<any>) => ReactNode;
}) {
  const t = useT();
  // The ticks, by row key, in the order they were made. A closed chooser keeps none.
  // biome-ignore lint/suspicious/noExplicitAny: each tab keeps its own row type
  const [picked, setPicked] = useState<ReadonlyMap<string, any>>(new Map());
  useEffect(() => {
    if (!opened) setPicked(new Map());
  }, [opened]);

  const footer = multiple ? (
    <div className={s.foot}>
      <span className={s.footCount} aria-live="polite">
        {multiple.max === undefined
          ? t("shared.pick.chosen", { count: picked.size })
          : t("shared.pick.chosenOf", { count: picked.size, max: multiple.max })}
      </span>
      <Button variant="default" onClick={onClose}>
        {t("common.cancel")}
      </Button>
      <Button
        disabled={picked.size === 0}
        onClick={() => {
          const rows = [...picked.values()];
          setPicked(new Map());
          multiple.onConfirm(rows);
        }}
      >
        {(
          multiple.confirmLabel ??
          ((count) =>
            count > 0 ? t("shared.recordPicker.addCount", { count }) : t("shared.recordPicker.add"))
        )(picked.size)}
      </Button>
    </div>
  ) : undefined;

  // Closed, the body is not mounted: each opening starts at the first tab with nothing typed.
  return (
    <AdaptiveSheet opened={opened} onClose={onClose} title={title} footer={footer}>
      {({ phone }) => (
        <PickerBody
          tabs={tabs}
          autofocus={!phone}
          multiple={multiple}
          picked={picked}
          setPicked={setPicked}
          header={header}
        />
      )}
    </AdaptiveSheet>
  );
}

type Picked = ReadonlyMap<string, unknown>;

function PickerBody({
  tabs,
  autofocus,
  multiple,
  picked,
  setPicked,
  header,
}: {
  tabs: readonly AnyRecordPickerTab[];
  autofocus: boolean;
  // biome-ignore lint/suspicious/noExplicitAny: each tab keeps its own row type
  multiple?: RecordPickerMultiple<any>;
  picked: Picked;
  setPicked: (next: Picked) => void;
  // biome-ignore lint/suspicious/noExplicitAny: each tab keeps its own row type
  header?: (selection: RecordPickerSelection<any>) => ReactNode;
}) {
  const t = useT();
  const [activeKey, setActiveKey] = useState(tabs[0]?.key ?? "");
  const tab = tabs.find((x) => x.key === activeKey) ?? tabs[0];
  const [search, setSearch] = useState("");
  const [term] = useDebouncedValue(search.trim(), 300);
  if (!tab) return null;
  const selection: RecordPickerSelection<unknown> = {
    count: picked.size,
    select: (rows) => {
      const next = new Map(picked);
      for (const row of rows) {
        if (multiple?.max !== undefined && next.size >= multiple.max) break;
        if (!multiple?.isChosen?.(row)) next.set(tab.rowKey(row), row);
      }
      setPicked(next);
    },
    clear: () => setPicked(new Map()),
  };
  return (
    <div className={s.body}>
      {tabs.length > 1 ? (
        <SegmentedControl
          fullWidth
          aria-label={t("shared.recordPicker.tabs")}
          value={tab.key}
          onChange={(key) => {
            setActiveKey(key);
            setSearch("");
          }}
          data={tabs.map((x) => ({ value: x.key, label: x.label }))}
        />
      ) : null}
      {tab.searchable === false ? null : (
        <TextInput
          data-autofocus={autofocus || undefined}
          aria-label={tab.searchLabel ?? t("shared.pick.search")}
          placeholder={tab.searchLabel ?? t("shared.pick.search")}
          leftSection={<IconSearch size={16} stroke={1.6} />}
          value={search}
          onChange={(e) => setSearch(e.currentTarget.value)}
        />
      )}
      {header?.(selection)}
      <PickerList
        key={tab.key}
        tab={tab}
        term={search.trim() === "" ? "" : term}
        multiple={multiple}
        picked={picked}
        setPicked={setPicked}
      />
    </div>
  );
}

function PickerList({
  tab,
  term,
  multiple,
  picked,
  setPicked,
}: {
  tab: AnyRecordPickerTab;
  term: string;
  // biome-ignore lint/suspicious/noExplicitAny: each tab keeps its own row type
  multiple?: RecordPickerMultiple<any>;
  picked: Picked;
  setPicked: (next: Picked) => void;
}) {
  const t = useT();
  const query = useInfiniteQuery({
    queryKey: ["record-picker", tab.key, term],
    initialPageParam: 1,
    queryFn: ({ pageParam }) => tab.read({ term, page: pageParam }),
    getNextPageParam: (last, all) => (last.hasMore ? all.length + 1 : undefined),
  });
  const rows = query.data?.pages.flatMap((p) => p.rows) ?? [];

  if (query.isError)
    return (
      <LoadError
        error={query.error}
        what={tab.what ?? t("shared.recordPicker.what")}
        onRetry={() => void query.refetch()}
      />
    );
  if (query.isPending) return <RowSkeleton rows={4} label={t("shared.recordPicker.loading")} />;
  if (rows.length === 0)
    return (
      <p className={s.state} role="status">
        {term === "" && tab.empty ? tab.empty : t("shared.pick.none")}
      </p>
    );

  // The rows that can still be ticked: the ones not chosen before the chooser opened.
  const open = multiple ? rows.filter((row) => !multiple.isChosen?.(row)) : [];
  const full = multiple?.max !== undefined && picked.size >= multiple.max;
  const allTicked = open.length > 0 && open.every((row) => picked.has(tab.rowKey(row)));
  const toggle = (row: unknown) => {
    const next = new Map(picked);
    const key = tab.rowKey(row);
    if (next.has(key)) next.delete(key);
    else next.set(key, row);
    setPicked(next);
  };
  const toggleAll = () => {
    const next = new Map(picked);
    for (const row of open) {
      if (allTicked) next.delete(tab.rowKey(row));
      else next.set(tab.rowKey(row), row);
    }
    setPicked(next);
  };
  return (
    <div className={s.list}>
      {multiple && multiple.selectAll !== false && multiple.max === undefined && open.length > 0 ? (
        <div className={s.all}>
          <Checkbox
            label={t("shared.recordPicker.selectAll")}
            checked={allTicked}
            indeterminate={!allTicked && open.some((row) => picked.has(tab.rowKey(row)))}
            onChange={toggleAll}
          />
        </div>
      ) : null}
      <ul className={s.rows} aria-label={tab.label}>
        {rows.map((row) => {
          const key = tab.rowKey(row);
          if (!multiple)
            return (
              <li key={key}>
                <button
                  type="button"
                  className={s.row}
                  aria-label={tab.rowLabel(row)}
                  onClick={() => tab.onPick?.(row)}
                >
                  {tab.render(row)}
                </button>
              </li>
            );
          const chosen = Boolean(multiple.isChosen?.(row));
          const ticked = chosen || picked.has(key);
          return (
            <li key={key}>
              {/* biome-ignore lint/a11y/noLabelWithoutControl: the checkbox inside is the label's control */}
              <label
                className={`${s.row} ${s.tick}`}
                data-disabled={chosen || (full && !ticked) || undefined}
              >
                <Checkbox
                  checked={ticked}
                  disabled={chosen || (full && !ticked)}
                  aria-label={tab.rowLabel(row)}
                  onChange={() => toggle(row)}
                />
                <span className={s.tickBody}>{tab.render(row)}</span>
              </label>
            </li>
          );
        })}
      </ul>
      {query.hasNextPage ? (
        <div className={s.more}>
          <Button
            variant="default"
            size="xs"
            fullWidth
            loading={query.isFetchingNextPage}
            onClick={() => void query.fetchNextPage()}
          >
            {t("common.loadMore")}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
