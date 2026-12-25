import { Button, Group, Stack, Text } from "@mantine/core";
import { useDebouncedValue } from "@mantine/hooks";
import { IconChevronRight } from "@tabler/icons-react";
import { useQueries } from "@tanstack/react-query";
import type {
  ColumnDef,
  ColumnFiltersState,
  OnChangeFn,
  PaginationState,
  SortingState,
} from "@tanstack/react-table";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { useCallerGrants } from "@/auth/callerGrants";
import { DataTable } from "@/components/DataTable";
import { nameColumn, valueColumn } from "@/components/datatable/columnKit";
import type { Density } from "@/components/datatable/DataTableToolbar";
import { ListCard } from "@/components/datatable/ListCard";
import { CountTabs } from "@/components/desk/CountTabs";
import { isStateField, stateWord } from "@/components/desk/StateWord";
import { toneOfState } from "@/components/desk/ToneChip";
import { resourceLabels } from "@/crud/labels";
import { formatNumber } from "@/lib/format";
import { t as tNow, useT } from "@/lib/i18n";
import { midSentence } from "@/lib/words";
import { usePanel } from "@/shell/panel";
import { fetchAggregate } from "./aggregate";
import { BoardView } from "./BoardView";
import bc from "./board.module.css";
import { CalendarView, TimelineView, useCalendarRows, useCalendarState } from "./CalendarView";
import { calendarFieldsOf } from "./calendarFields";
import { buildColumns, defaultCell, type IncludeLookups } from "./columns";
import { defaultSortFor } from "./defaultSort";
import { emptyFor } from "./emptyView";
import { fieldLabel, valueWord } from "./fieldLabels";
import { useResourceList } from "./hooks";
import { deriveFields } from "./introspect";
import { ActiveFilters, DisplayButton, FilterButton, type GroupOption } from "./listControls";
import lc from "./listControls.module.css";
import { useListQueryParams } from "./pages/useListQueryParams";
import { fromPaginated } from "./paging";
import { type FacetSpec, facetCandidates } from "./recordFacets";
import { getResource } from "./registry";
import { clientRefSpecs } from "./relations";
import type { AnyResourceDescriptor, FilterSpec } from "./types";
import { isGroupLine, useGroupedRows } from "./useGroupedRows";
import { RecordPager, usePager } from "./usePager";
import { useRefLookups } from "./useRefLookups";

/**
 * The record surface: one list component for every table a desk screen shows.
 *
 * It COMPOSES the CRUD engine's own parts — `buildColumns` for the columns,
 * `useListQueryParams` for the wire, `useResourceList` for the read, `DataTable`
 * for the table — and adds the three things a job-shaped screen wants that a
 * table screen does not: facets with live counts, saved views, and a walk
 * instead of a page jump. The numbered pagination band is replaced through
 * `DataTable`'s `pager` slot, which is the whole reason that slot exists.
 *
 * Facet counts come from the aggregate endpoint (#435), grouped over the OTHER
 * active filters but never the facet's own — so a count says "of the rows you
 * have already narrowed to, this many are X", which is the only number that
 * helps choose the next filter.
 */

/** A saved view: a label over a filter set. */
export interface ViewSpec {
  id: string;
  label: string;
  filters: FilterSpec[];
}

type Row = Record<string, unknown>;

/** A reference column the view resolves by id: who approved, which department. */
export interface RecordRef {
  field: string;
  resource: string;
  /** The referenced fields `label` / `sub` print. */
  reads: string[];
  header: string;
  label: (record: Row) => string;
  sub?: (record: Row) => string;
}

/**
 * A curated reading of a resource, for a desk list that should get to the point
 * rather than show every column the schema has.
 *
 * `person` leads the list with one column for whoever the row is about — the
 * full name, the employee number beneath it, opening their file — resolved by
 * id for the page on screen. `refs` resolve other ids the same way. `fields`
 * names the schema columns kept, in order (a field that is a `ref` or the
 * person places that column there); everything else is dropped. `cells` and
 * `headers` reshape a kept column, which is how two fields become one.
 */
export interface RecordView {
  person?: { field: string | "self"; header?: string };
  refs?: RecordRef[];
  fields?: string[];
  cells?: Record<string, (row: Row) => ReactNode>;
  headers?: Record<string, string>;
  /** Fields a merged cell reads without showing them as columns. */
  also?: string[];
  /** Open a person, with the people on the page in their order (for a file
   *  that steps to the next one). */
  onPerson?: (employeeId: string, among: string[]) => void;
}

const PERSON_READS = ["first_name", "last_name", "employee_number"];
/** An id no row carries: the filter a search that matched nobody stands for. */
const NO_ID = "00000000-0000-0000-0000-000000000000";

const humanize = (f: string) =>
  f
    .replace(/_id$/, "")
    .replace(/_/g, " ")
    .replace(/^./, (c) => c.toUpperCase());
const fullName = (r: Row | undefined) =>
  r ? [r.first_name, r.last_name].filter(Boolean).join(" ") || "—" : "—";

export function RecordSurface({
  d,
  facets,
  views,
  extraFilters,
  onView,
  defaultSort,
  emptyMessage,
  title,
  help,
  actions,
  view,
  rowActions,
  preview = false,
  bare = false,
  searchAs,
  searchPlaceholder,
  defaultHidden,
  hideEmpty = false,
  defaultGroupBy = null,
}: {
  d: AnyResourceDescriptor;
  /** Omit to derive from the resource's own enum columns. */
  facets?: FacetSpec[];
  views?: readonly ViewSpec[];
  /** Scope filters the surface never lets the user clear (e.g. employee_id). */
  extraFilters?: readonly FilterSpec[];
  /** Row open, with the page of rows it sits among (for a record that steps
   *  to its neighbours). Absent means no actions column — the surface stays
   *  read-only. */
  onView?: (row: Record<string, unknown>, page: Record<string, unknown>[]) => void;
  /** The order the list opens in; absent, it opens newest first on its own date field. */
  defaultSort?: SortingState;
  emptyMessage?: string;
  /** The head's title; the resource's plural name when omitted. */
  title?: string;
  /** One line under the title on how to use this list. */
  help?: ReactNode;
  /** The surface's own actions, after the search: a create, a door elsewhere. */
  actions?: ReactNode;
  /** A curated set of columns in place of every schema column. */
  view?: RecordView;
  /**
   * The one move this row is ready for — "Confirm probation", "Post the run" —
   * as a column of its own, before the row menu. Returns null where the row is
   * waiting on nothing, so a finished record carries no button.
   */
  rowActions?: (row: Row) => ReactNode;
  /**
   * A row with no `onView` of its own opens the record beside the list: its
   * fields, the actions it offers in its state, and its context, the same pane
   * the record screen keeps (`RecordPreview`). Off by default, so a surface
   * that must not lead to the admin record screen (self-service) opts in to
   * nothing.
   */
  preview?: boolean;
  /** The field the rows open grouped by; the reader can change or clear it. */
  defaultGroupBy?: string | null;
  /** Column ids that start hidden, still one click away in "Manage columns". */
  defaultHidden?: readonly string[];
  /**
   * Hide, once the first page arrives, every column empty on every row in
   * hand: a column of dashes says nothing. Still reachable in "Manage columns";
   * a column the user turned on stays on.
   */
  hideEmpty?: boolean;
  /**
   * The page above names the views and counts them (tabs over the list), so the
   * surface draws no view row of its own: two rows of "All 1,006" would say
   * the same thing twice.
   */
  bare?: boolean;
  /**
   * Search through another resource the rows point at, rather than this one's own
   * columns: a list of placements is searched by the person's name, which only
   * the employee record holds. The text is matched there, and the rows whose
   * `field` is one of the matches are shown.
   */
  searchAs?: { resource: string; field: string };
  /** The search box's prompt; "Search <plural>…" when omitted. */
  searchPlaceholder?: string;
}) {
  const t = useT();
  // A row opens as a tab of the shell's record panel; the row of the tab in view is marked.
  const openInPanel = usePanel((st) => st.open);
  const setSiblings = usePanel((st) => st.setSiblings);
  const previewId = usePanel((st) => {
    const tab = st.tabs.find((t) => t.key === st.active);
    return preview && tab && tab.resource === d.name && !st.collapsed ? tab.id : null;
  });
  // The session's grants, so the columns below (which gate fields a permission
  // reads, through the store) re-derive when the signed-in caller changes.
  const grantsVersion = useCallerGrants((s) => s.grants);
  // The page in hand, for a row opened elsewhere that steps to its neighbours.
  // A ref, so the columns that open rows are not rebuilt on every page.
  const pageInHand = useRef<Row[]>([]);
  const opens = onView
    ? (row: Row) => onView(row, pageInHand.current)
    : preview
      ? (row: Row) => {
          setSiblings(
            d.name,
            ((query.data?.data ?? []) as Row[]).map((r) => String(r.id ?? "")),
          );
          openInPanel(d.name, String(row.id ?? ""));
        }
      : undefined;
  const pager = usePager({ pageSize: 50 });
  const [sorting, setSorting] = useState<SortingState>(
    () =>
      defaultSort ??
      defaultSortFor(deriveFields(d.schema.entity ?? d.schema.update).map((f) => f.name)),
  );
  const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>([]);
  const [facetFilters, setFacetFilters] = useState<FilterSpec[]>([]);
  const [viewId, setViewId] = useState<string>("all");
  // The box shows every keystroke; the server hears the last one, as on the CRUD list.
  const [searchInput, setSearchInput] = useState("");
  const [search] = useDebouncedValue(searchInput, 300);
  const [hidden, setHidden] = useState<Record<string, boolean>>(() =>
    Object.fromEntries((defaultHidden ?? []).map((id) => [id, true])),
  );
  const emptiesHidden = useRef(false);
  const [density, setDensity] = useState<Density>("comfortable");

  const { sort, filters: columnSpecs } = useListQueryParams(d, sorting, columnFilters, null);

  // Search through the resource the rows point at: its matches become an `in`
  // filter on the pointing field. A search that matches nobody filters to an id
  // no row carries, so the list says "nothing found" rather than showing all.
  const via = searchAs && search ? getResource(searchAs.resource) : undefined;
  const matches = useResourceList(via, { page: 1, pageSize: 200, search, fields: ["id"] });
  const matchFilter = useMemo<FilterSpec[]>(() => {
    if (!searchAs || !search) return [];
    const ids = ((matches.data?.data ?? []) as Row[]).map((r) => String(r.id ?? ""));
    return [{ field: searchAs.field, op: "in", value: ids.join(",") || NO_ID }];
  }, [searchAs, search, matches.data]);

  const filters = useMemo(
    () => [...columnSpecs, ...facetFilters, ...(extraFilters ?? []), ...matchFilter],
    [columnSpecs, facetFilters, extraFilters, matchFilter],
  );

  // Any change to the query restarts the walk. A cursor only means anything for
  // the query that issued it; an offset page 5 of a fresh filter is a stale
  // position wearing a new question. Stringifying once keeps the dep stable.
  const signature = useMemo(() => JSON.stringify([sort, filters, search]), [sort, filters, search]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: keyed on the query's signature; the pager is a fresh object every render
  useEffect(() => {
    pager.reset();
  }, [signature]);

  // What the view shows and reads, on top of the resource's own list columns.
  const viewReads = useMemo(
    () =>
      view
        ? [
            ...(view.fields ?? []),
            ...(view.also ?? []),
            ...(view.person?.field === "self"
              ? PERSON_READS
              : view.person
                ? [view.person.field]
                : []),
            ...(view.refs ?? []).map((r) => r.field),
          ]
        : undefined,
    [view],
  );
  const query = useResourceList(d, {
    page: pager.request.page ?? 1,
    pageSize: pager.state.pageSize,
    after: pager.request.after,
    sort,
    filters,
    search: searchAs ? undefined : search || undefined,
    fields: viewReads,
    // A large list's total is the planner's estimate ("of about 1,267,394"): an exact count of
    // millions of rows costs seconds under row security. A small one is counted all the same.
    estimate: true,
  });

  // Absent when nobody counted — a cursor walk says "not counted", not "zero".
  const counted = useMemo(() => (query.data ? fromPaginated(query.data) : undefined), [query.data]);
  pageInHand.current = (query.data?.data ?? []) as Row[];
  // biome-ignore lint/correctness/useExhaustiveDependencies: absorb once per page that arrives; the pager is a fresh object every render
  useEffect(() => {
    if (counted) pager.absorb(counted);
  }, [counted]);

  // A desk list is for reading: every cell is a value, and the record screen,
  // one click away, is where a field is changed. Called twice where the resource
  // has includes the service cannot expand: once without the resolved records
  // (nothing to resolve yet), then with them once the page's lookups answer.
  const schemaColumns = (lookups?: IncludeLookups) =>
    buildColumns(
      d,
      onView ? { onView: (row) => onView(row as Record<string, unknown>, pageInHand.current) } : {},
      {
        readOnly: true,
        lookups,
      },
    );
  // biome-ignore lint/correctness/useExhaustiveDependencies: schemaColumns closes over only these two, plus the grants store buildColumns gates columns on
  const baseColumns = useMemo(() => schemaColumns(), [d, onView, grantsVersion]);
  const shownFacets = useMemo(
    () => facets ?? facetCandidates(baseColumns, 6),
    [facets, baseColumns],
  );

  // The ids the view resolves, plus the includes the service cannot expand, for
  // the rows on this page only.
  const clientSpecs = useMemo(() => clientRefSpecs(d), [d]);
  const refSpecs = useMemo(
    () => [
      ...(view?.person && view.person.field !== "self"
        ? [{ field: view.person.field, resource: "employee", reads: PERSON_READS }]
        : []),
      ...(view?.refs ?? []).map((r) => ({ field: r.field, resource: r.resource, reads: r.reads })),
      ...clientSpecs,
    ],
    [view, clientSpecs],
  );
  // Grouping: by a short enum, the person, or a reference the view names. On a
  // log of hundreds of thousands, counting by person or reference is more than
  // the server answers in time, so only the short enums are offered there.
  const huge = !!counted && (counted.estimated || (counted.total ?? 0) > 200_000);
  const groupOptions = useMemo<GroupOption[]>(
    () => [
      ...shownFacets.map((f) => ({ field: f.field, label: f.label })),
      ...(!huge && view?.person && view.person.field !== "self"
        ? [{ field: view.person.field, label: view.person.header ?? t("list.person") }]
        : []),
      ...(huge ? [] : (view?.refs ?? []).map((r) => ({ field: r.field, label: r.header }))),
    ],
    [shownFacets, view, huge, t],
  );
  const [groupBy, setGroupBy] = useState<string | null>(defaultGroupBy);
  const grouped = useGroupedRows({
    d,
    field: groupBy,
    filters,
    sort,
    fields: viewReads,
    search: searchAs ? undefined : search || undefined,
  });
  // A board: one column per state, offered where the list has a state and is
  // not a log of hundreds of thousands (a column's first cards would be the
  // same too-slow read as a giant group).
  const boardOptions = useMemo(
    () => groupOptions.filter((o) => isStateField(o.field)),
    [groupOptions],
  );
  const [boardBy, setBoardBy] = useState<string | null>(null);
  const boardField = boardBy ?? boardOptions[0]?.field ?? null;
  // A calendar: offered where the records have a span (start and end), or a
  // single business date on a list that is not a log of hundreds of thousands.
  const calFields = useMemo(
    () => calendarFieldsOf(deriveFields(d.schema.entity ?? d.schema.update)),
    [d],
  );
  const layouts = useMemo(
    () => [
      { id: "list", label: t("list.view.List") },
      ...(boardField && !huge ? [{ id: "board", label: t("list.view.Board") }] : []),
      ...(calFields && (calFields.end || !huge)
        ? [{ id: "calendar", label: t("list.view.Calendar") }]
        : []),
      // A timeline needs spans: who is away when reads only off a start and an end.
      ...(calFields?.end ? [{ id: "timeline", label: t("list.view.Timeline") }] : []),
    ],
    [boardField, huge, calFields, t],
  );
  const [layout, setLayoutState] = useState("list");
  const setLayout = (id: string) => {
    setLayoutState(id);
    if (id === "board") setGroupBy(null);
  };
  // The board's columns follow the state's own order (draft, waiting,
  // approved…), as the schema lists it.
  const boardOrder = useMemo(() => {
    type Meta = { fieldMeta?: { field?: string; enumValues?: string[] } } | undefined;
    const col = baseColumns.find((c) => (c.meta as Meta)?.fieldMeta?.field === boardField);
    return (col?.meta as Meta)?.fieldMeta?.enumValues ?? [];
  }, [baseColumns, boardField]);
  const board = useGroupedRows({
    d,
    field: layout === "board" ? boardField : null,
    filters,
    sort,
    fields: viewReads,
    search: searchAs ? undefined : search || undefined,
    openAll: true,
    step: 20,
    order: boardOrder,
  });
  const cal = useCalendarState();
  const dated = layout === "calendar" || layout === "timeline";
  const calendar = useCalendarRows({
    d,
    fields: calFields,
    filters,
    search: searchAs ? undefined : search || undefined,
    reads: viewReads,
    date: cal.date,
    view: layout === "timeline" ? "month" : cal.view,
    enabled: dated,
  });
  const pageRows = (query.data?.data ?? []) as Row[];
  // Names are resolved for the rows on screen: the page, every open group, or
  // every card on the board.
  const shownRows = useMemo(
    () =>
      layout === "board"
        ? board.rows.filter((r) => !isGroupLine(r))
        : dated
          ? calendar.rows
          : groupBy
            ? grouped.rows.filter((r) => !isGroupLine(r))
            : pageRows,
    [layout, dated, board.rows, calendar.rows, groupBy, grouped.rows, pageRows],
  );
  const lookups = useRefLookups(refSpecs, shownRows);
  // A resource whose includes the service cannot expand resolves their labels
  // from the rows on screen; its columns are rebuilt with the resolved records
  // so the include cells read them. Everything else keeps the memo above.
  // biome-ignore lint/correctness/useExhaustiveDependencies: schemaColumns closes over d/onView only
  const resolvedColumns = useMemo(
    () => (clientSpecs.length ? schemaColumns(lookups) : baseColumns),
    [baseColumns, clientSpecs, lookups, d, onView],
  );
  const columns = useMemo(() => {
    const cols = view
      ? curate(resolvedColumns, view, lookups, () => pageInHand.current)
      : resolvedColumns;
    return rowActions ? withNextStep(cols, rowActions) : cols;
  }, [resolvedColumns, view, lookups, rowActions]);

  const groupKeyRows = useMemo(
    () => (groupBy ? grouped.groups.map((g) => ({ [groupBy]: g.key }) as Row) : []),
    [groupBy, grouped.groups],
  );
  const groupRefSpecs = useMemo(() => {
    if (!groupBy) return [];
    if (view?.person && view.person.field === groupBy)
      return [{ field: groupBy, resource: "employee", reads: PERSON_READS }];
    const ref = view?.refs?.find((r) => r.field === groupBy);
    return ref ? [{ field: ref.field, resource: ref.resource, reads: ref.reads }] : [];
  }, [groupBy, view]);
  const groupLookups = useRefLookups(groupRefSpecs, groupKeyRows);
  const groupLabel = (key: string | null): ReactNode => {
    const option = groupOptions.find((o) => o.field === groupBy);
    if (key == null)
      return t("views.group.none", {
        option: (option?.label ?? t("views.group.value")).toLowerCase(),
      });
    const field = groupBy as string;
    const rec = groupLookups.get(field)?.get(key);
    if (view?.person?.field === field) return rec ? fullName(rec) : "…";
    const ref = view?.refs?.find((r) => r.field === field);
    if (ref) return rec ? ref.label(rec) : "…";
    return isStateField(field)
      ? stateWord(key, valueWord(d, field, key), d.name)
      : valueWord(d, field, key);
  };
  const groupRow = (row: Row): ReactNode | null => {
    if (!isGroupLine(row)) return null;
    if (row.__kind === "more")
      return (
        <button type="button" className={lc.groupMore} onClick={() => grouped.more(row.key)}>
          {t("views.group.more", { shown: row.shown, count: row.count })}
        </button>
      );
    // A group of tens of thousands is read as its own list, not inside this one.
    const openAsList = () => {
      const field = groupBy as string;
      setFacetFilters((cur) => [
        ...cur.filter((f) => f.field !== field),
        row.key == null
          ? { field, op: "isnull", value: "1" }
          : { field, op: "in", value: String(row.key) },
      ]);
      setGroupBy(null);
    };
    return (
      <div className={lc.groupHeadRow}>
        <button
          type="button"
          className={lc.groupHead}
          data-open={row.open || undefined}
          aria-expanded={row.big ? undefined : row.open}
          onClick={() => (row.big ? openAsList() : grouped.toggle(row.key))}
        >
          <IconChevronRight size={14} className={lc.groupChevron} />
          <span>{groupLabel(row.key)}</span>
          <span className={lc.groupCount}>{formatNumber(row.count)}</span>
        </button>
        {row.big ? (
          <button type="button" className={lc.groupOpen} onClick={openAsList}>
            {t("views.group.openAsList")}
          </button>
        ) : null}
      </div>
    );
  };

  // Once per surface, on the first page that has rows: a column blank on
  // every one of them starts hidden.
  useEffect(() => {
    if (!hideEmpty || emptiesHidden.current || pageRows.length === 0) return;
    emptiesHidden.current = true;
    const blank = (v: unknown) => v == null || v === "";
    const fieldOf = (id: string) => (id.startsWith("__ref_") ? id.slice(6) : id);
    const empty = columns
      .map((c) => c.id ?? ((c as { accessorKey?: string }).accessorKey as string | undefined))
      .filter((id): id is string => (!!id && !id.startsWith("__")) || !!id?.startsWith("__ref_"))
      .filter((id) => pageRows.every((r) => blank(r[fieldOf(id)])));
    if (empty.length)
      setHidden((h) => ({ ...Object.fromEntries(empty.map((id) => [id, true])), ...h }));
  }, [hideEmpty, pageRows, columns]);

  const onPaginationChange: OnChangeFn<PaginationState> = (updater) => {
    const next =
      typeof updater === "function"
        ? updater({ pageIndex: pager.state.index, pageSize: pager.state.pageSize })
        : updater;
    if (next.pageSize !== pager.state.pageSize) pager.setPageSize(next.pageSize);
    else if (next.pageIndex > pager.state.index) pager.next();
    else if (next.pageIndex < pager.state.index) pager.prev();
  };

  // Every tab counts its own view within the surface's scope, on the server, so
  // a tab says how many rows it holds before it is opened. The first tab is
  // the whole scope. A count that fails or has not arrived is left off.
  const tabs = useMemo(
    () => [
      { id: "all", label: title ?? t("list.tab.all"), filters: [] as FilterSpec[] },
      ...(views ?? []).map((v) => ({ id: v.id, label: v.label, filters: v.filters })),
    ],
    [views, title, t],
  );
  const tabCounts = useQueries({
    queries: tabs.map((t) => {
      const where = [...(extraFilters ?? []), ...t.filters];
      return {
        queryKey: [d.name, "view-count", where],
        queryFn: () => fetchAggregate(d, where, {}),
        enabled: !bare,
        retry: false,
      };
    }),
  });

  const applyView = (id: string) => {
    setViewId(id);
    const v = views?.find((x) => x.id === id);
    setFacetFilters(v ? [...v.filters] : []);
  };

  // The order the list is in, in words, for the button that changes it.
  const colKey = (c: (typeof columns)[number]) =>
    c.id ?? ((c as { accessorKey?: string }).accessorKey as string | undefined);
  const sortOptions = columns
    .filter(
      (c) => colKey(c) && c.enableSorting !== false && typeof c.header === "string" && c.header,
    )
    .map((c) => ({ id: colKey(c) as string, label: c.header as string }));
  const sortWords = (() => {
    const by = sorting[0];
    if (!by) return t("list.sort.order");
    const col = columns.find((c) => colKey(c) === by.id);
    const kind = (col?.meta as { fieldMeta?: { kind?: string } } | undefined)?.fieldMeta?.kind;
    const name = typeof col?.header === "string" ? col.header : fieldLabel(d, by.id);
    const dir =
      kind === "date"
        ? by.desc
          ? t("list.sort.newest")
          : t("list.sort.oldest")
        : kind === "number"
          ? by.desc
            ? t("list.sort.largest")
            : t("list.sort.smallest")
          : by.desc
            ? t("list.sort.za")
            : t("list.sort.az");
    return t("list.sort.words", { name, dir });
  })();
  // An event's title on the calendar: whose it is, and what kind of thing.
  const eventTitle = (row: Row): string => {
    const person =
      view?.person && view.person.field !== "self"
        ? lookups.get(view.person.field)?.get(String(row[view.person.field]))
        : undefined;
    const ref = view?.refs?.[0];
    const refRec = ref ? lookups.get(ref.field)?.get(String(row[ref.field])) : undefined;
    const what = refRec && ref ? ref.label(refRec) : "";
    const who = person ? fullName(person) : String(row[d.labelField ?? "name"] ?? row.title ?? "");
    return [who, what].filter((x) => x && x !== "—").join(" · ") || resourceLabels(d).singular;
  };
  // A record's lane on the timeline: its person when the records are about
  // someone, else the record itself.
  const laneOf = (row: Row): { id: string; label: string } => {
    if (view?.person && view.person.field !== "self") {
      const id = String(row[view.person.field] ?? "");
      const rec = lookups.get(view.person.field)?.get(id);
      return { id: id || String(row.id), label: rec ? fullName(rec) : "…" };
    }
    return { id: String(row.id), label: eventTitle(row) };
  };
  // A bar's words on a person's lane: what it is, since the lane already says whose.
  const whatOf = (row: Row): string => {
    if (!(view?.person && view.person.field !== "self")) return eventTitle(row);
    const ref = view.refs?.[0];
    const refRec = ref ? lookups.get(ref.field)?.get(String(row[ref.field])) : undefined;
    const what = refRec && ref ? ref.label(refRec) : "";
    const state = boardOptions[0] ? String(row[boardOptions[0].field] ?? "") : "";
    return (
      what ||
      (state ? valueWord(d, boardOptions[0]?.field ?? "", state) : resourceLabels(d).singular)
    );
  };
  // A card on the board: whose it is or what it is called, then a few facts.
  const fieldMetas = useMemo(
    () => new Map(deriveFields(d.schema.entity ?? d.schema.update).map((m) => [m.name, m])),
    [d],
  );
  const cardOf = (row: Row): ReactNode => {
    const person =
      view?.person && view.person.field !== "self"
        ? lookups.get(view.person.field)?.get(String(row[view.person.field]))
        : undefined;
    const labelKey = d.labelField ?? "name";
    const title = person
      ? fullName(person)
      : String(row[labelKey] ?? row.title ?? row.name ?? row.code ?? "—");
    const facts = (view?.fields ?? [])
      .filter((f) => f !== boardField && f !== view?.person?.field)
      .slice(0, 3)
      .map((f) => {
        const ref = view?.refs?.find((r) => r.field === f);
        const rec = ref ? lookups.get(f)?.get(String(row[f])) : undefined;
        const meta = fieldMetas.get(f);
        const value = ref
          ? rec
            ? ref.label(rec)
            : "—"
          : row[f] == null || row[f] === ""
            ? "—"
            : meta
              ? defaultCell(meta, row[f], row, undefined, d)
              : String(row[f]);
        const header =
          view?.headers?.[f] ??
          ref?.header ??
          (columns.find((c) => c.id === f)?.header as string | undefined) ??
          fieldLabel(d, f);
        return { f, header, value };
      });
    return (
      <>
        <div className={bc.cardTitle}>{title}</div>
        {person?.employee_number ? (
          <div className={bc.cardSub}>{String(person.employee_number)}</div>
        ) : null}
        {facts.length ? (
          <div className={bc.cardFacts}>
            {facts.map((x) => (
              <div key={x.f} className={bc.cardFact}>
                <span className={bc.cardFactLabel}>{x.header}</span>
                <span className={bc.cardFactValue}>{x.value as ReactNode}</span>
              </div>
            ))}
          </div>
        ) : null}
      </>
    );
  };

  const columnOptions = columns
    .filter(
      (c) => colKey(c) && c.enableHiding !== false && typeof c.header === "string" && c.header,
    )
    .map((c) => ({ id: colKey(c) as string, label: c.header as string }));
  // While grouped, the grouped field's column would repeat its group's heading
  // on every row, so it steps aside until the grouping is cleared.
  const groupColumn = groupBy
    ? view?.person?.field === groupBy
      ? "__person"
      : view?.refs?.some((r) => r.field === groupBy)
        ? `__ref_${groupBy}`
        : groupBy
    : null;
  const columnVisibility = {
    ...Object.fromEntries(Object.entries(hidden).map(([k, v]) => [k, !v])),
    ...(groupColumn ? { [groupColumn]: false } : {}),
  };
  // What emptied the list, named the way the toolbar names it, and the way out.
  const headerOf = (field: string) =>
    String(columnOptions.find((c) => c.id === field)?.label ?? fieldLabel(d, field));
  const valuesOf = (field: string, raw: unknown) => {
    const words = String(raw ?? "")
      .split(",")
      .filter(Boolean)
      .map((v) => valueWord(d, field, v));
    // An id reads as nothing; say how many were chosen instead.
    return words.some((w) => w === "—")
      ? t("list.filter.chosen", { count: words.length })
      : words.join(` ${t("common.or")} `);
  };
  const emptied = emptyFor(resourceLabels(d).plural, search, [
    ...facetFilters.map((f) => ({ label: headerOf(f.field), value: valuesOf(f.field, f.value) })),
    ...columnFilters.map((f) => ({ label: headerOf(f.id), value: valuesOf(f.id, f.value) })),
  ]);
  const clearNarrowing = () => {
    setSearchInput("");
    setFacetFilters([]);
    setColumnFilters([]);
  };

  return (
    <Stack gap={12}>
      {/* How the list is laid out, above its toolbar, where it has more than one way. */}
      {layouts.length > 1 ? (
        <CountTabs
          label={t("list.ways.label", { plural: midSentence(resourceLabels(d).plural) })}
          value={layout}
          onChange={setLayout}
          items={layouts.map((l) => ({ value: l.id, label: l.label }))}
        />
      ) : null}
      {help && !bare ? (
        <Text fz={12} c="var(--bb-text)" maw="76ch" mt={-4} style={{ lineHeight: 1.5 }}>
          {help}
        </Text>
      ) : null}

      <ListCard
        search={searchInput}
        onSearch={setSearchInput}
        searchPlaceholder={
          searchPlaceholder ??
          resourceLabels(d).search ??
          t("list.search.placeholder", { plural: midSentence(resourceLabels(d).plural) })
        }
        actions={actions}
        onReload={() => query.refetch()}
        reloading={query.isFetching}
        // The list's views as a segmented control with their counts, on the
        // left of its own toolbar. A list with no views shows no lone "All".
        leading={
          bare || !views?.length ? undefined : (
            <CountTabs
              variant="segment"
              label={t("list.tabs.label", { plural: title ?? resourceLabels(d).plural })}
              value={viewId}
              onChange={applyView}
              items={tabs.map((t, i) => ({
                value: t.id,
                label: t.label,
                count: tabCounts[i]?.data?.total.count,
              }))}
            />
          )
        }
        extra={
          <>
            <FilterButton
              d={d}
              facets={shownFacets}
              filters={filters}
              facetFilters={facetFilters}
              onChange={setFacetFilters}
              total={counted?.total}
            />
            {dated ? null : (
              <DisplayButton
                label={sortWords}
                layouts={[]}
                layout={layout}
                onLayout={setLayout}
                groupLabel={
                  layout === "board" ? t("list.display.columns") : t("list.display.grouping")
                }
                groupOptions={layout === "board" ? boardOptions : groupOptions}
                groupBy={layout === "board" ? boardField : groupBy}
                onGroupBy={layout === "board" ? (f) => f && setBoardBy(f) : setGroupBy}
                allowNoGroup={layout !== "board"}
                sortOptions={sortOptions}
                sorting={sorting}
                onSorting={setSorting}
                pageSize={pager.state.pageSize}
                onPageSize={layout === "list" && !groupBy ? (n) => pager.setPageSize(n) : undefined}
                density={density}
                onDensity={layout === "list" ? setDensity : undefined}
                columnOptions={layout === "list" ? columnOptions : undefined}
                hidden={hidden}
                onHidden={setHidden}
              />
            )}
          </>
        }
        below={
          facetFilters.length ? (
            <>
              <ActiveFilters
                resource={d}
                facets={shownFacets}
                facetFilters={facetFilters}
                onChange={setFacetFilters}
              />
              <FilterButton
                variant="add"
                d={d}
                facets={shownFacets}
                filters={filters}
                facetFilters={facetFilters}
                onChange={setFacetFilters}
                total={counted?.total}
              />
            </>
          ) : undefined
        }
      >
        {layout === "calendar" && calFields ? (
          <CalendarView
            fields={calFields}
            rows={calendar.rows}
            total={calendar.total}
            date={cal.date}
            onDate={cal.setDate}
            view={cal.view}
            onView={cal.setView}
            titleOf={eventTitle}
            toneOf={(row) =>
              boardOptions[0] ? toneOfState(String(row[boardOptions[0].field] ?? "")) : "neutral"
            }
            onOpen={opens ? (row) => opens(row) : undefined}
            noun={midSentence(resourceLabels(d).plural)}
          />
        ) : layout === "timeline" && calFields ? (
          <TimelineView
            fields={calFields}
            rows={calendar.rows}
            total={calendar.total}
            date={cal.date}
            onDate={cal.setDate}
            laneNoun={
              view?.person && view.person.field !== "self"
                ? (view.person.header ?? t("list.person"))
                : resourceLabels(d).singular
            }
            rowOf={laneOf}
            titleOf={whatOf}
            toneOf={(row) =>
              boardOptions[0] ? toneOfState(String(row[boardOptions[0].field] ?? "")) : "neutral"
            }
            onOpen={opens ? (row) => opens(row) : undefined}
            noun={midSentence(resourceLabels(d).plural)}
          />
        ) : layout === "board" ? (
          <BoardView
            columns={board.byGroup}
            label={(key) =>
              key == null
                ? t("views.board.noState")
                : isStateField(boardField ?? "")
                  ? stateWord(key, valueWord(d, boardField ?? "", key), d.name)
                  : valueWord(d, boardField ?? "", key)
            }
            card={cardOf}
            onOpen={opens ? (row) => opens(row) : undefined}
            onMore={board.more}
            onOpenAsList={(key) => {
              const field = boardField as string;
              setFacetFilters((cur) => [
                ...cur.filter((f) => f.field !== field),
                key == null
                  ? { field, op: "isnull", value: "1" }
                  : { field, op: "in", value: String(key) },
              ]);
              setLayout("list");
            }}
            emptyMessage={emptyMessage}
          />
        ) : (
          <DataTable
            data={groupBy ? grouped.rows : (query.data?.data ?? [])}
            columns={columns}
            fullRow={groupBy ? groupRow : undefined}
            totalRows={query.data?.total ?? 0}
            pagination={{ pageIndex: pager.state.index, pageSize: pager.state.pageSize }}
            onPaginationChange={onPaginationChange}
            sorting={sorting}
            onSortingChange={setSorting}
            columnFilters={columnFilters}
            onColumnFiltersChange={setColumnFilters}
            columnVisibility={columnVisibility}
            onColumnVisibilityChange={(u) => {
              const next = typeof u === "function" ? u(columnVisibility) : u;
              setHidden(Object.fromEntries(Object.entries(next).map(([k, v]) => [k, !v])));
            }}
            isLoading={groupBy ? grouped.isPending : query.isPending}
            error={groupBy ? grouped.error : query.error}
            errorWhat={midSentence(resourceLabels(d).plural)}
            onRetry={() => query.refetch()}
            stale={query.isPlaceholderData}
            // A search or filter that matches nothing is not an empty list: say
            // so, instead of the "nobody is registered" line meant for a list that
            // really is empty.
            emptyMessage={emptied ? emptied.sentence : emptyMessage}
            emptyAction={
              emptied ? (
                <Button size="xs" variant="default" onClick={clearNarrowing}>
                  {emptied.clear}
                </Button>
              ) : undefined
            }
            getRowId={(row) => String(row.id ?? Math.random())}
            // The whole row opens what its View action opens.
            onRowClick={
              opens
                ? (row) => {
                    if (!isGroupLine(row as Row)) opens(row as Record<string, unknown>);
                  }
                : undefined
            }
            isRowActive={
              previewId ? (row) => String((row as Row).id ?? "") === previewId : undefined
            }
            density={density}
            onDensityChange={setDensity}
            withOptionsMenu={false}
            flush
            pager={
              groupBy ? (
                <Text size="sm" c="dimmed">
                  {t("views.group.count", { count: grouped.groups.length })}
                  {grouped.total != null
                    ? ` · ${t("views.group.rows", { count: grouped.total })}`
                    : ""}
                  {grouped.truncated ? ` · ${t("views.group.truncated")}` : ""}
                </Text>
              ) : (
                ({ compact }) => (
                  <RecordPager
                    pager={pager}
                    busy={query.isFetching}
                    noun={midSentence(resourceLabels(d).plural)}
                    withSize={false}
                    compact={compact}
                  />
                )
              )
            }
            pageInfo={groupBy ? undefined : { hasPrev: pager.canPrev, hasNext: pager.canNext }}
          />
        )}
      </ListCard>
    </Stack>
  );
}

/** Place the row's next move before the row menu, which always stays last. */
function withNextStep(
  cols: ColumnDef<Row, unknown>[],
  render: (row: Row) => ReactNode,
): ColumnDef<Row, unknown>[] {
  const next: ColumnDef<Row, unknown> = {
    id: "__next",
    header: tNow("list.col.action"),
    enableSorting: false,
    enableHiding: false,
    cell: ({ row }) => (
      <Group gap={6} wrap="nowrap" justify="flex-end">
        {render(row.original)}
      </Group>
    ),
  };
  const i = cols.findIndex((c) => c.id === "__actions");
  return i < 0 ? [...cols, next] : [...cols.slice(0, i), next, ...cols.slice(i)];
}

/** Apply a view to the schema's columns: lead with the person, keep the named
 *  fields in order, resolve references, and keep the row menu last. */
function curate(
  base: ColumnDef<Row, unknown>[],
  view: RecordView,
  lookups: Map<string, Map<string, Row>>,
  page: () => Row[],
): ColumnDef<Row, unknown>[] {
  const keyOf = (c: ColumnDef<Row, unknown>) =>
    c.id ?? ((c as { accessorKey?: string }).accessorKey as string | undefined);
  const actions = base.find((c) => keyOf(c) === "__actions");
  const out: ColumnDef<Row, unknown>[] = [];

  const person = view.person;
  if (person) {
    const record = (row: Row) =>
      person.field === "self" ? row : lookups.get(person.field)?.get(String(row[person.field]));
    const idOf = (row: Row) => String(person.field === "self" ? row.id : row[person.field]);
    out.push({
      ...nameColumn<Row>({
        id: "__person",
        header: person.header ?? tNow("list.person"),
        name: (row) => fullName(record(row)),
        sub: (row) => String(record(row)?.employee_number ?? ""),
        onOpen: view.onPerson ? (row) => view.onPerson?.(idOf(row), page().map(idOf)) : undefined,
      }),
      enableSorting: false,
    });
  }

  const refByField = new Map((view.refs ?? []).map((r) => [r.field, r]));
  const refColumn = (r: RecordRef): ColumnDef<Row, unknown> =>
    valueColumn<Row>({
      id: `__ref_${r.field}`,
      header: r.header,
      sortable: false,
      value: (row) => {
        const rec = lookups.get(r.field)?.get(String(row[r.field]));
        return rec ? r.label(rec) : "—";
      },
      render: (row) => {
        const rec = lookups.get(r.field)?.get(String(row[r.field]));
        return (
          <div style={{ minWidth: 0 }}>
            <Text fz={13} truncate>
              {rec ? r.label(rec) : "—"}
            </Text>
            {rec && r.sub ? (
              <Text fz={11.5} c="var(--bb-dim)" truncate>
                {r.sub(rec)}
              </Text>
            ) : null}
          </div>
        );
      },
    });

  const skip = new Set<string>([
    ...(person && person.field !== "self" ? [person.field] : []),
    ...refByField.keys(),
    "__actions",
    "__select",
  ]);
  const wanted = view.fields ?? base.map(keyOf).filter((k): k is string => !!k && !skip.has(k));
  for (const f of wanted) {
    if (person && f === person.field) continue;
    const ref = refByField.get(f);
    if (ref) {
      out.push(refColumn(ref));
      continue;
    }
    const cell = view.cells?.[f];
    // The schema pass leaves long text and ids out of a default list; a view
    // that names one still gets it, as a plain reading.
    const col =
      base.find((c) => keyOf(c) === f) ??
      valueColumn<Row>({
        id: f,
        header: humanize(f),
        value: (row) => (row[f] == null || row[f] === "" ? "—" : String(row[f])),
      });
    out.push({
      ...col,
      header: view.headers?.[f] ?? col.header,
      ...(cell ? { cell: ({ row }: { row: { original: Row } }) => cell(row.original) } : {}),
    } as ColumnDef<Row, unknown>);
  }
  // refs the field list did not place trail the named fields
  for (const r of view.refs ?? []) if (!wanted.includes(r.field)) out.push(refColumn(r));
  if (actions) out.push(actions);
  return out;
}
