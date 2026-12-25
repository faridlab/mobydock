import {
  Box,
  Button,
  Divider,
  Group,
  Menu,
  NativeSelect,
  Stack,
  Text,
  TextInput,
} from "@mantine/core";
import { useDebouncedValue } from "@mantine/hooks";
import {
  IconAlertTriangle,
  IconArrowBackUp,
  IconArrowsSort,
  IconChartBar,
  IconChecklist,
  IconCornerDownRight,
  IconDownload,
  IconList,
  IconPlus,
  IconTrash,
  IconTrashX,
  IconUpload,
} from "@tabler/icons-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import type {
  ColumnDef,
  ColumnFiltersState,
  OnChangeFn,
  PaginationState,
  RowSelectionState,
  SortingState,
  VisibilityState,
} from "@tanstack/react-table";
import {
  isValidElement,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useAuth } from "@/auth/AuthProvider";
import { BulkActionDialog, type BulkRow } from "@/components/BulkActionDialog";
import { Chip, Dot, Segmented } from "@/components/controls";
import { DataTable, type NestedBlock } from "@/components/DataTable";
import { CellEditSheet, type SheetField } from "@/components/datatable/CellEditSheet";
import type { Density } from "@/components/datatable/DataTableToolbar";
import { EditableCell } from "@/components/datatable/EditableCell";
import { ListCard, ListOptionsMenu, useCompactList } from "@/components/datatable/ListCard";
import {
  FilterBuilder,
  FilterChips,
  FilterField,
  ListSheet,
  MoreFilters,
  type NamedFilter,
  PhoneBarButton,
  SortChoices,
  SortControl,
  SortIconMenu,
  ToolbarFilter,
} from "@/components/datatable/ListFilters";
import { ListTabs } from "@/components/datatable/ListTabs";
import { NestedEditableCell } from "@/components/datatable/NestedEditableCell";
import { RowActionsMenu } from "@/components/datatable/RowActionsMenu";
import { Figure, FigureGrid, FigureNote, SplitBar } from "@/components/figures/Figures";
import { AuthedImage } from "@/components/form/AuthedImage";
import { LoadError } from "@/components/LoadError";
import { BackButton, Crumbs, PageHeading } from "@/components/PageHeading";
import { EmptyState, Eyebrow, InlineLink, Panel, StatusPill, YesNo } from "@/components/primitives";
import { RecordActions } from "@/components/RecordActions";
import { RecordPicture } from "@/components/RecordPicture";
import { TreeList, useTreeRows } from "@/components/TreeList";
import { TONE_VARS, type Tone, toneOf } from "@/components/theme/tone";
import { useToast } from "@/components/toastStore";
import { advancedFilters } from "@/crud/advancedFilters";
import { fetchAggregate } from "@/crud/aggregate";
import { BulkEditModal } from "@/crud/BulkEditModal";
import { appliesTo, bulkActionsOf } from "@/crud/bulkActions";
import { loadColumnChoice, saveColumnChoice } from "@/crud/columnChoice";
import { columnFilterable, columnSortable } from "@/crud/columnFilters";
import {
  actionButtonWidth,
  type ColumnTraits,
  defaultColumnPriority,
  estimateColumnWidth,
  priorityOf,
} from "@/crud/columnFit";
import { selectionColumn, virtualFormats } from "@/crud/columns";
import { currentSort, openingSortFor, sortOptions } from "@/crud/defaultSort";
import { cellEditableFieldsOf, editModeOf, editorOf, writesGenerically } from "@/crud/editability";
import { emptyFor, unavailableOffline } from "@/crud/emptyView";
import { fieldLabel, givenFieldLabel, valueWord } from "@/crud/fieldLabels";
import { applyFormat } from "@/crud/formatTokens";
import { Gate } from "@/crud/Gate";
import { crudKeys, isSoftDelete } from "@/crud/hooks";
import { isImageField } from "@/crud/imageFields";
import { deriveFields } from "@/crud/introspect";
import lc from "@/crud/listControls.module.css";
import {
  buttonWidth,
  chipValue,
  type FilterValue,
  filterSpecs,
  isSet,
  resolveFilters,
  TOOLBAR_GAP,
  toolbarFilterCount,
} from "@/crud/listFilters";
import { listLook } from "@/crud/listLook";
import { type ListScope, listScope } from "@/crud/listScope";
import {
  countTabs,
  openingTab,
  readFilters,
  resolveTabs,
  scopeFilters,
  tabStates,
  visibleTabs,
} from "@/crud/listTabs";
import { sameState } from "@/crud/nestedStatus";
import { LinkedFilter } from "@/crud/pages/LinkedFilter";
import { ListSelectionBar } from "@/crud/pages/ListSelectionBar";
import { useListQueryParams } from "@/crud/pages/useListQueryParams";
import { useResourceActions } from "@/crud/pages/useResourceActions";
import { permissionFor } from "@/crud/permissions";
import { RecordFormDialog } from "@/crud/RecordFormDialog";
import { ReorderView } from "@/crud/ReorderView";
import { listActions, permitted } from "@/crud/recordActions";
import { recordLook } from "@/crud/recordLook";
import { ExportDialog } from "@/crud/transfer/ExportDialog";
import { ImportDialog } from "@/crud/transfer/ImportDialog";
import { exportsResource, transferPages } from "@/crud/transferPages";
import { treeParentOf } from "@/crud/tree";
import type {
  BulkAction,
  ColumnFilterValue,
  FilterSpec,
  ListSort,
  ListTab,
  ListView,
  NestedChild,
  NestedRows,
} from "@/crud/types";
import { NumberedPager, RecordPager, usePager } from "@/crud/usePager";
import { useResourceAccess } from "@/crud/useResourceAccess";
import { fieldOf, type LiveResource, toFilterSpec, useLiveList } from "@/data/live";
import type { ResourceDef, SeedRecord } from "@/data/types";
import { SHOW_DRAFTS } from "@/lib/config";
import { isMoneyField } from "@/lib/currency";
import { formatDate, formatDateTime, formatNumber } from "@/lib/format";
import { type MessageKey, type Translate, useLocale, useT } from "@/lib/i18n";
import { useIsOnline } from "@/lib/offline/useIsOnline";
import { decodeWhere, resolveInstants } from "@/lib/where";
import { article, midSentence } from "@/lib/words";
import { findApp } from "@/menu";
import { paths, useGo } from "@/paths";
import { useAppContext } from "@/shell/context";
import { usePanel } from "@/shell/panel";
import { noteScreen } from "@/shell/recents";
import { useRecordPanelBeside } from "@/shell/useRecordPanel";

/** How long the search box waits after the last keystroke before asking the
 *  server. Same value as the engine's list page. */
const SEARCH_DEBOUNCE_MS = 300;

const VIEW_MODES = ["Table", "Tree", "Board", "Calendar", "Timeline"] as const;
type ViewMode = (typeof VIEW_MODES)[number];

/** Operators offered by the filter panel, and whether each takes a value. */
const OPERATORS = ["contains", "is", "is not", "starts with", "is empty", "is not empty"] as const;
const VALUELESS = new Set<string>(["is empty", "is not empty"]);
/** The words for each operator; the operator itself is what the filter is built from. */
const OPERATOR_KEYS: Record<string, MessageKey> = {
  contains: "list.op.contains",
  is: "list.op.is",
  "is not": "list.op.isNot",
  "starts with": "list.op.startsWith",
  "is empty": "list.op.isEmpty",
  "is not empty": "list.op.isNotEmpty",
};
const opLabel = (t: Translate, op: string): string =>
  OPERATOR_KEYS[op] ? t(OPERATOR_KEYS[op]) : op;

interface Condition {
  id: number;
  field: string;
  op: string;
  value: string;
}

interface SavedView {
  name: string;
  tab: string;
  query: string;
}

let condSeq = 0;

/**
 * The list screen every resource shares.
 *
 * Table mode delegates to the app's existing DataTable so sorting, density,
 * column visibility, CSV export, and pagination stay the one implementation.
 * Board, calendar, and timeline are alternate reads over the same filtered rows.
 */
export function ResourceListPage() {
  const { appId, resourceId, resource, live } = useAppContext();
  // Guard here, before the list body mounts: the body calls a long chain of
  // hooks — including the query — so it must never render without a resource.
  if (!resource || !resourceId || !live) return <UnknownList appId={appId} />;
  return (
    <ResourceList
      appId={appId}
      resourceId={resourceId}
      resource={resource}
      live={live}
      // Remount on resource change so per-list UI state (filters, selection,
      // page) resets instead of leaking across lists.
      key={`${appId}.${resourceId}`}
    />
  );
}

/** Shown when the URL names a resource this app does not have. */
function UnknownList({ appId }: { appId: string }) {
  const go = useGo();
  const t = useT();
  return (
    <>
      <PageHeading title={t("list.unknown.title")} />
      <Panel>
        <EmptyState
          title={t("list.unknown.heading")}
          body={t("list.unknown.body")}
          actions={
            <Button variant="default" h={36} onClick={() => go(paths.app(appId))}>
              {t("list.unknown.action")}
            </Button>
          }
        />
      </Panel>
    </>
  );
}

/**
 * A row's state tone, read off the stored value where the row keeps it and by the tones the product set for this
 * resource: the word shown ("Selesai") can stand for different values in different lists, the stored value cannot.
 */
function stateTone(
  row: { status?: string; raw?: Record<string, unknown> },
  field: string | undefined,
  resource: string,
) {
  const stored = field ? row.raw?.[field] : undefined;
  return toneOf(typeof stored === "string" ? stored : row.status, resource);
}

function ResourceList({
  appId,
  resourceId,
  resource,
  live,
}: {
  appId: string;
  resourceId: string;
  resource: ResourceDef;
  live: LiveResource;
}) {
  const go = useGo();
  const toast = useToast();
  const t = useT();
  // The palette's "Recently opened" remembers the screens a person came to.
  useEffect(() => noteScreen(resourceId), [resourceId]);
  // A row opens beside the list, as a tab of the shell's record panel, rather than in place of it, so reading
  // down a list of records is not a walk back and forth through the record screen. The record screen stays one
  // click away, from the panel.
  const panelKey = live.descriptor.name;
  const openInPanel = usePanel((st) => st.open);
  const setSiblings = usePanel((st) => st.setSiblings);
  const previewId = usePanel((st) => {
    const tab = st.tabs.find((t) => t.key === st.active);
    return tab && tab.resource === panelKey && !st.collapsed ? tab.id : null;
  });
  const openRow = useCallback((id: string) => openInPanel(panelKey, id), [openInPanel, panelKey]);
  // The quick-look button keeps a record beside the list; where the panel cannot stand beside it, it has no place.
  const panelBeside = useRecordPanelBeside();
  // A resource with a screen of its own for one record opens that screen from a row; the panel stays a peek.
  const editor = live.descriptor.editor;
  // A record of a few fields is made and changed in a dialog over the list (`formIn: "dialog"`).
  const dialogForm = live.descriptor.formIn === "dialog";
  const [formDialog, setFormDialog] = useState<{
    id: string | null;
    initial?: Record<string, unknown>;
  } | null>(null);
  // A reader who may not change the records opens a row as the record page, never the edit screen.
  const updatePermission = permissionFor(live.descriptor, "update");
  const { can: mayDo, user } = useAuth();
  const mayEditScreen = !updatePermission || mayDo(updatePermission);
  const openScreen = useCallback(
    (id: string) =>
      editor?.edit && mayEditScreen
        ? go(editor.edit(id))
        : // A resource that takes no change has no edit dialog to open: its row opens the record.
          dialogForm && live.descriptor.edits !== false
          ? setFormDialog({ id })
          : openRow(id),
    [editor, mayEditScreen, go, openRow, dialogForm, live.descriptor.edits],
  );
  // The "New …" button's words: the resource's own (`createLabel`), else "New {noun}".
  const createLabel = live.descriptor.createLabel
    ? t(live.descriptor.createLabel as MessageKey)
    : t("list.create", { noun: midSentence(resource.noun) });
  const openCreate = () =>
    dialogForm && !editor?.create
      ? setFormDialog({ id: null })
      : go(editor?.create ?? paths.create(appId, resourceId));

  // A resource may open in another view (a hierarchy in its tree); one it does not offer falls back to the table.
  const [mode, setMode] = useState<ViewMode>(() => live.descriptor.defaultView ?? "Table");
  const [bulkEditOpen, setBulkEditOpen] = useState(false);
  // The list menu's Import or Export dialog, while one is open.
  const [transfer, setTransfer] = useState<"import" | "export" | null>(null);
  const qc = useQueryClient();
  // Trash is a second read of the same list, not a filter over it: the rows come
  // from the soft-delete port, so the screen tracks which of the two it shows.
  const [trashView, setTrashView] = useState(false);
  // The ordering mode (`reorder`): the records in their places, dragged into a new order, instead of the list.
  const [ordering, setOrdering] = useState(false);
  // What the caller may do with these records; a button or a cell they may not use is not drawn.
  const { may } = useResourceAccess();
  const mayCreate = may(live.descriptor, "create");
  const mayUpdate = may(live.descriptor, "update");
  const canReorder =
    Boolean(live.descriptor.reorder) && writesGenerically(live.descriptor) && mayUpdate;
  // Two values, on purpose: the box shows every keystroke, the endpoint hears
  // only the last one. Fed straight through, each key changed the query key and
  // sent a request, so typing a four-letter province asked the server four
  // times and three of those answers were thrown away before they arrived. The
  // delay matches the one the engine's own list already uses, so both search
  // boxes behave alike.
  const [query, setQuery] = useState("");
  const [search] = useDebouncedValue(query, SEARCH_DEBOUNCE_MS);
  const searchable = live.descriptor.search !== false;
  // Row height moved out of the table and into this screen's menu, so the
  // screen holds it and hands it back down.
  const [conditions, setConditions] = useState<Condition[]>([]);
  const [join, setJoin] = useState<"AND" | "OR">("AND");
  const [savedViews, setSavedViews] = useState<SavedView[]>([]);
  // "Updated" is there to be shown, not shown by default: when a row last
  // changed is rarely what a person opens a list to read. So is a column the resource starts hidden.
  const [startsHidden] = useState<ReadonlySet<string>>(
    () =>
      new Set([
        "updated_at",
        ...(live.descriptor.columns ?? []).filter((c) => c.defaultHidden).map((c) => c.field),
      ]),
  );
  const standardHidden = () => Object.fromEntries([...startsHidden].map((id) => [id, true]));
  // What the person chose here before comes back (`columnChoice.ts`).
  const [kept] = useState(() => loadColumnChoice(user?.id, resourceId));
  const [density, setDensity] = useState<Density>(kept.density ?? "comfortable");
  const [hidden, setHidden] = useState<Record<string, boolean>>(() => ({
    ...standardHidden(),
    ...kept.hidden,
  }));
  // The columns a person ticked in the picker, which a phone row writes with their names. Kept apart from
  // `shownCols`, which also takes columns nobody ticked to keep what is on a wide screen there.
  const [askedCols, setAskedCols] = useState<ReadonlySet<string>>(() => new Set(kept.asked));
  // The columns the table hid to fit its room, the ones a person brought back from the picker anyway, and
  // whether the picker is open (the header's "+n columns" hint opens it).
  const [fitHidden, setFitHidden] = useState<string[]>([]);
  // The columns left out because every row on the page leaves them empty. The picker offers them like the
  // ones hidden to fit, and ticking one keeps it (`shownCols`).
  const [emptyHidden, setEmptyHidden] = useState<string[]>([]);
  const [shownCols, setShownCols] = useState<ReadonlySet<string>>(() => new Set(kept.shown));
  const columnsChanged =
    shownCols.size > 0 ||
    askedCols.size > 0 ||
    density !== "comfortable" ||
    Object.entries(hidden).some(([id, off]) => off !== startsHidden.has(id));
  useEffect(() => {
    saveColumnChoice(
      user?.id,
      resourceId,
      columnsChanged ? { hidden, shown: [...shownCols], asked: [...askedCols], density } : null,
    );
  }, [user?.id, resourceId, columnsChanged, hidden, shownCols, askedCols, density]);
  const resetColumns = () => {
    setHidden(standardHidden());
    setShownCols(new Set());
    setAskedCols(new Set());
    setDensity("comfortable");
  };
  const [colsOpen, setColsOpen] = useState(false);
  const [selection, setSelection] = useState<RowSelectionState>({});
  // Phone rows have no tick column: selection mode (entered by a long press on a row, or from the ⋮ menu) draws a
  // tick on each and keeps the selection bar up. Anything that empties the selection also leaves the mode.
  const [selecting, setSelecting] = useState(false);
  const clearSelection = () => {
    setSelection({});
    setSelecting(false);
  };
  const fieldNames = useMemo(
    () =>
      deriveFields(live.descriptor.schema.entity ?? live.descriptor.schema.update).map(
        (f) => f.name,
      ),
    [live.descriptor],
  );
  // The order the reader chose, from the sort control or a column header. Until they choose one the list
  // stands in its opening order, which follows the open tab (below).
  const [chosenSort, setChosenSort] = useState<SortingState | null>(null);
  // The named filters, by field: what each is set to.
  const [named, setNamed] = useState<Record<string, FilterValue | undefined>>({});
  // On a phone the sort and the filters open in a sheet from the bottom of the screen.
  const [sheet, setSheet] = useState<"sort" | "filter" | null>(null);
  const { ref: listRef, compact, width: listWidth } = useCompactList();
  // Per-column filters, set from each header's ⋮ menu.
  const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>([]);
  // The same walk the desk lists use — Back and Next on a cursor, never a page
  // number: at hundreds of thousands of rows a numbered jump to the last page
  // is an offset the server refuses, and a count is an estimate anyway.
  // 25 a page: ten rows of a log with hundreds of thousands is a keyhole.
  // How the product draws its lists (`setListLook`); every option defaults to the skeleton's own look.
  const look = listLook();
  // Numbered pages need to jump, which only an offset walk can do.
  const pager = usePager({ pageSize: 25, cursors: look.pagination !== "numbered" });

  // ── The filter this screen was linked with ──────────────────────────────
  //
  // An overview block counts rows and links here with the condition it counted,
  // so that opening a number lands on exactly the rows behind it. It is held
  // apart from the panel's own conditions rather than seeded into them: this one
  // came from somewhere else, it is the reason the list looks narrower than it
  // should, and a person has to be able to see it and drop it. Merging it into
  // the panel would make it indistinguishable from something they set.
  const linkedSearch = useSearch({ strict: false }) as { where?: string; tab?: unknown };
  const navigate = useNavigate();
  // Instant tokens are read once per link, so the query stays the same between draws.
  const linked = useMemo(
    () => resolveInstants(decodeWhere(linkedSearch.where)),
    [linkedSearch.where],
  );
  const [linkedOff, setLinkedOff] = useState(false);
  const linkedOn = linked.length > 0 && !linkedOff;

  const cols = resource.cols;
  // The status column is headed by the resource's own word for the field when it gave one.
  const statusHeader =
    (live.plan.status ? givenFieldLabel(live.descriptor, live.plan.status) : undefined) ??
    t("list.col.status");

  // ── Tabs ────────────────────────────────────────────────────────────────
  //
  // Each tab is a named filter: the resource's own (`tabs`), or one per value
  // of its status field. The chosen one lives in the URL (`?tab=`), so another
  // screen can link straight to "To ship", and the default tab is left out of it.
  const statusField = live.plan.status;
  const statusEnum = useMemo(
    () => (statusField ? (live.plan.metas[statusField]?.enumValues ?? []) : []),
    [live.plan, statusField],
  );
  const tabs = useMemo(
    () => resolveTabs(live.descriptor, statusField, statusEnum),
    [live.descriptor, statusField, statusEnum],
  );
  // The tab the list opens on. A resource's `defaultTab` (its "needs you" tab) opens when it holds rows,
  // decided once per visit when the counts arrive; until then it is assumed. Otherwise the first tab.
  const preferredTab = live.descriptor.defaultTab;
  const [opened, setOpened] = useState<{ resource: string; id: string }>();
  const settledTab = opened?.resource === live.descriptor.name ? opened.id : undefined;
  const defaultTab = settledTab ?? openingTab(tabs, preferredTab, undefined).id;
  const askedTab = linkedSearch.tab == null ? undefined : String(linkedSearch.tab);
  const tabId = askedTab && tabs.some((x) => x.id === askedTab) ? askedTab : defaultTab;
  const currentTab = tabs.find((x) => x.id === tabId);
  // The open tab's own order (a queue oldest first), else the resource's, else newest first on its own date.
  const sorting = useMemo<SortingState>(
    () => chosenSort ?? openingSortFor(fieldNames, live.descriptor.defaultSort, currentTab),
    [chosenSort, fieldNames, live.descriptor.defaultSort, currentTab],
  );
  // Whether the reader picked an order other than the one the list opens in (the sort icon's dot).
  const sortChanged = useMemo(
    () =>
      chosenSort !== null &&
      JSON.stringify(chosenSort) !==
        JSON.stringify(openingSortFor(fieldNames, live.descriptor.defaultSort, currentTab)),
    [chosenSort, fieldNames, live.descriptor.defaultSort, currentTab],
  );
  const setSorting = useCallback<OnChangeFn<SortingState>>(
    (next) => setChosenSort(typeof next === "function" ? next(sorting) : next),
    [sorting],
  );
  const setTab = useCallback(
    (id: string) => {
      // biome-ignore lint/suspicious/noExplicitAny: a per-resource path is not in the typed route union
      const go = navigate as (opts: any) => Promise<void>;
      void go({
        to: ".",
        search: (prev: Record<string, unknown>) => ({
          ...prev,
          // The opening tab is left out of the address. A list with a `defaultTab` names every tab it
          // moves to, since an address without one opens wherever the counts point.
          tab: id === defaultTab && !preferredTab ? undefined : id,
        }),
        replace: true,
      });
    },
    [navigate, defaultTab, preferredTab],
  );
  const tabLabel = useCallback(
    (tab: ListTab) =>
      tab.label ? t(tab.label as MessageKey) : valueWord(live.descriptor, statusField, tab.id),
    [t, live.descriptor, statusField],
  );
  // The tab a list state is reached through, for the heading's next-move button.
  const tabOfState = (value: string) =>
    tabs.find((x) => tabStates(x, statusField)?.includes(value))?.id;

  // ── Named filters and the sort ──────────────────────────────────────────
  const filterDefs = useMemo(
    () =>
      resolveFilters(
        live.descriptor,
        live.descriptor.listFields?.length
          ? live.descriptor.listFields
          : [live.plan.label, ...live.plan.cells],
        // The status the tabs choose is not offered again as a filter.
        tabs.length > 1 && statusField ? [statusField] : [],
      ),
    [live.descriptor, live.plan, tabs.length, statusField],
  );
  const namedFilters = useMemo<NamedFilter[]>(
    () =>
      filterDefs.map((def) => {
        const v = named[def.field];
        return {
          def,
          label: def.label ? t(def.label as MessageKey) : fieldLabel(live.descriptor, def.field),
          summary: isSet(v)
            ? chipValue(def, v, {
                value: (field, value) => valueWord(live.descriptor, field, value),
                yes: t("common.yes"),
                no: t("common.no"),
                date: (day) => formatDate(day),
              })
            : undefined,
        };
      }),
    [filterDefs, named, t, live.descriptor],
  );
  const namedSpecs = useMemo(
    () => filterDefs.flatMap((def) => filterSpecs(def, named[def.field])),
    [filterDefs, named],
  );
  const setFilter = (field: string, next: FilterValue | undefined) =>
    setNamed((prev) => ({ ...prev, [field]: next }));
  const namedOn = namedFilters.filter((f) => f.summary).length;

  const sorts = useMemo(
    () => sortOptions(live.descriptor, fieldNames, live.plan.label),
    [live.descriptor, fieldNames, live.plan.label],
  );
  const sortItems = sorts.map((sort) => ({ sort, label: t(sort.label as MessageKey) }));
  const activeSort = currentSort(sorts, sorting);
  const sortLabel = activeSort
    ? t(activeSort.label as MessageKey)
    : sorting[0]
      ? t(sorting[0].desc ? "list.sorts.desc" : "list.sorts.asc", {
          field: fieldLabel(live.descriptor, sorting[0].id),
        })
      : t("list.sorts.default");
  const pickSort = (sort: ListSort) => setSorting([{ id: sort.field, desc: sort.dir === "desc" }]);

  // The condition builder (field, operator, value) only where a product turns it on.
  const advanced = advancedFilters();

  // ── Filtering ───────────────────────────────────────────────────────────
  const fieldOptions = useMemo(
    () => [
      { key: "name", label: t("list.nameField", { noun: resource.noun }) },
      { key: "sub", label: resource.subLabel },
      // One entry per column the resource actually shows, however many that is —
      // a fixed three offered filters on columns that were not there, and hid the
      // ones past the third from a resource that shows more.
      ...cols.map((label, i) => ({ key: `c${i}`, label })),
      { key: "status", label: statusHeader },
    ],
    [resource, cols, t, statusHeader],
  );

  // ── The query ───────────────────────────────────────────────────────────
  //
  // Paging, sorting, searching, and filtering are all the server's job now. The
  // fixtures were filtered in memory because they were in memory; a real table
  // cannot be, without the row count and the pages both being wrong.

  // Sort and the per-column filters go through the engine's own mapper, so a
  // filter set on this table is encoded exactly as one set on the schema-driven
  // table — including the relation columns, which filter on their FK.
  const { sort, filters: columnSpecs } = useListQueryParams(
    live.descriptor,
    sorting,
    columnFilters,
    null,
  );

  // Everything set on screen to narrow the list: what each tab is counted within. Neither the tab nor the list's
  // own slice is among them; `readFilters` adds both.
  const baseFilters = useMemo<FilterSpec[]>(() => {
    const out = [...columnSpecs, ...namedSpecs];

    // The page's own filter panel, which builds conditions across several
    // columns at once. It writes the same specs the column menus do, so the two
    // compose rather than fight.
    for (const c of conditions) {
      if (!VALUELESS.has(c.op) && !c.value.trim()) continue;
      const field = fieldOf(c.field, live.plan);
      if (!field) continue;
      const spec = toFilterSpec(field, c.op, c.value.trim());
      if (spec) out.push(spec);
    }

    // The linked condition goes last so it wins the `field[op]` wire key
    // against a panel condition on the same field and operator. It is the more
    // specific of the two — the person followed a link to these rows — and a
    // silent half-application would be worse than either filter alone. Two that
    // name a field's values (`eq`, `in`) are narrowed to what both allow instead
    // (`readFilters`).
    if (linkedOn) out.push(...linked);
    return out;
  }, [columnSpecs, namedSpecs, conditions, live, linked, linkedOn]);

  // The tab's own condition goes first, so a filter the person set on the same
  // field narrows within it rather than replacing it; the
  // slice the resource lists goes last, so nothing set on screen widens it
  // (unless the tab lists rows outside that slice).
  const filters = useMemo<FilterSpec[]>(
    () => readFilters(live.descriptor, currentTab, baseFilters),
    [live.descriptor, currentTab, baseFilters],
  );

  // Every status counted in one read, grouped on the server, within the filter
  // the screen was opened on. A count taken from the page in hand would
  // understate every status past it, and one read per status would cost a
  // round trip each.
  const statusCounts = useQuery({
    queryKey: [live.descriptor.name, "status-counts", statusField, linkedOn ? linked : []],
    queryFn: () =>
      fetchAggregate(
        live.descriptor,
        [...(linkedOn ? linked : []), ...scopeFilters(live.descriptor)],
        {
          groupBy: statusField as string,
        },
      ),
    enabled: !!statusField && resource.statuses.length > 0,
    retry: false,
  });
  const scopeTotal = statusCounts.data?.total.count;

  // Each tab's count, within the search and every other filter in force, so a
  // tab says how many rows opening it would show. The key starts with the
  // resource, so anything that changes its records counts again. A failed
  // count leaves the tabs without numbers rather than taking them away.
  const tabCounts = useQuery({
    queryKey: [
      live.descriptor.name,
      "tab-counts",
      tabs.map((x) => x.id),
      baseFilters,
      search.trim(),
    ],
    queryFn: () => countTabs(live.descriptor, tabs, statusField, baseFilters, search.trim()),
    enabled: tabs.length > 1 && !trashView,
    retry: false,
  });
  // The first counts settle which tab a `defaultTab` list opens on; later counts never move it.
  useEffect(() => {
    if (!preferredTab || settledTab !== undefined) return;
    if (tabCounts.isPending && !tabCounts.isError) return;
    const pick = openingTab(tabs, preferredTab, tabCounts.data, tabCounts.isError);
    if (pick.settled) setOpened({ resource: live.descriptor.name, id: pick.id });
  }, [
    preferredTab,
    settledTab,
    tabs,
    tabCounts.isPending,
    tabCounts.isError,
    tabCounts.data,
    live.descriptor.name,
  ]);
  // What the list holds, in the order a record moves: said in the heading,
  // drawn as one figure, and offered as the chips that narrow it.
  const scope = useMemo(
    () =>
      listScope(
        live.descriptor,
        resource.statuses.map((label) => ({ label, value: live.statusValues[label] })),
        (value) =>
          statusCounts.data
            ? (statusCounts.data.groups.find((g) => g.key === value)?.count ?? 0)
            : undefined,
        scopeTotal,
      ),
    [live.descriptor, live.statusValues, resource.statuses, statusCounts.data, scopeTotal],
  );

  const {
    rows,
    total,
    counted,
    isFetching,
    isPlaceholderData,
    error,
    unavailableOffline: offlineNoData,
    refetch,
  } = useLiveList(live, {
    page: pager.request.page ?? 1,
    pageSize: pager.state.pageSize,
    after: pager.request.after,
    search: search.trim(),
    sort,
    filters,
    trashed: trashView,
  });
  // A failed read says so in place of the list; the figure would draw a guess.
  const scopeShown = scope && !trashView && !error ? scope : undefined;

  // biome-ignore lint/correctness/useExhaustiveDependencies: absorb once per page that arrives; the pager is a fresh object every render
  useEffect(() => {
    if (counted) pager.absorb(counted);
  }, [counted]);
  // A board or a calendar draws the page in hand, which on a log of hundreds of
  // thousands is a random fifty rows; past a few thousand they only mislead.
  const bigList =
    !!counted && (counted.estimated || counted.total === undefined || counted.total > 5000);
  // A resource whose records hang under one another (`crud/tree.ts`) can be read
  // as its tree. The tree reads its own rows, so it is offered on a big list too
  // and says so when it draws only part of it.
  const treeField = treeParentOf(live.descriptor);
  // The views a resource asks for (`views`); absent, the table and, for a
  // hierarchy, its tree. Board, calendar and timeline show only when named.
  // The calendar and the timeline are the design's: one draws a fixed month
  // from the rows' display stamps, the other spaces bars by row position. They
  // are offered only where drafts are shown, until they read real dates.
  const declaredViews = live.descriptor.views;
  const wants = (m: ViewMode) =>
    m === "Table" ||
    (declaredViews ? declaredViews.includes(m.toLowerCase() as ListView) : m === "Tree") ||
    (m === "Tree" && live.descriptor.defaultView === "Tree");
  // A list opened on a linked condition reads as the table: the tree and the other views read their own rows and
  // would not be narrowed by it, under a line saying they are.
  const modes = VIEW_MODES.filter((m) =>
    !wants(m) || (linkedOn && m !== "Table")
      ? false
      : m === "Tree"
        ? Boolean(treeField)
        : m === "Calendar" || m === "Timeline"
          ? SHOW_DRAFTS && !bigList
          : !bigList || m === "Table",
  );
  const shownMode: ViewMode = modes.includes(mode) ? mode : "Table";
  // How many named filters fit the toolbar's row at the list's own width: the search, the sort, reload, the
  // menu and a view switch keep their room, and a filter that would wrap the row waits behind "More filters".
  const fittedFilters = toolbarFilterCount({
    width: listWidth,
    fixed:
      260 +
      (sortItems.length ? buttonWidth(sortLabel, 70) : 0) +
      34 * (2 + (advanced ? 1 : 0)) +
      (modes.length > 1 ? 190 : 0) +
      TOOLBAR_GAP * (3 + (advanced ? 1 : 0) + (modes.length > 1 ? 1 : 0)),
    texts: namedFilters.map((f) =>
      f.summary ? t("list.filters.chip", { label: f.label, value: f.summary }) : f.label,
    ),
    moreText: t("list.filters.more"),
  });
  const toolbarFilters =
    look.filtersInToolbar === undefined
      ? fittedFilters
      : Math.min(namedFilters.length, look.filtersInToolbar);
  // A cursor only means anything for the query that issued it: any change to
  // the question starts the walk over.
  const signature = JSON.stringify([sort, filters, search.trim(), trashView]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: keyed on the query's signature
  useEffect(() => {
    pager.reset();
  }, [signature]);
  const onPaginationChange: OnChangeFn<PaginationState> = (updater) => {
    const next =
      typeof updater === "function"
        ? updater({ pageIndex: pager.state.index, pageSize: pager.state.pageSize })
        : updater;
    if (next.pageSize !== pager.state.pageSize) pager.setPageSize(next.pageSize);
    else if (next.pageIndex > pager.state.index) pager.next();
    else if (next.pageIndex < pager.state.index) pager.prev();
  };

  // The server returns exactly the page being shown, so the three names the
  // screen used for progressively narrowed arrays all refer to the same rows.
  const filtered = rows;
  const paged = rows;

  // Rows that hang under each row (a product's variants): read with the rows,
  // their extra facts (stock) read once for the page, the first few drawn.
  const nested = trashView ? undefined : live.descriptor.nested;
  const [openNested, setOpenNested] = useState<ReadonlySet<string>>(() => new Set());
  const childrenOf = useCallback(
    (raw: Record<string, unknown> | undefined): NestedChild[] => {
      if (!nested || !raw) return [];
      const kids = [...(nested.of(raw) ?? [])];
      return nested.order ? kids.sort(nested.order) : kids;
    },
    [nested],
  );
  const pageChildren = useMemo(() => rows.flatMap((r) => childrenOf(r.raw)), [rows, childrenOf]);
  const childKeys = nested ? pageChildren.map((c) => nested.key(c)).join(",") : "";
  const childFacts = useQuery({
    queryKey: ["nested-facts", resourceId, childKeys],
    queryFn: (): Promise<Record<string, Record<string, unknown>>> =>
      nested?.enrich ? nested.enrich(pageChildren) : Promise.resolve({}),
    enabled: Boolean(nested?.enrich && pageChildren.length),
    staleTime: 30_000,
  });
  const withFacts = useCallback(
    (c: NestedChild): NestedChild => {
      const extra = nested ? childFacts.data?.[nested.key(c)] : undefined;
      return extra ? { ...c, ...extra } : c;
    },
    [nested, childFacts.data],
  );
  const nestedRows = nested
    ? (r: SeedRecord): NestedBlock | null => {
        const kids = childrenOf(r.raw).map(withFacts);
        if (kids.length === 0 || (kids.length === 1 && nested.showSingle === false)) return null;
        const shown = nested.shown ?? 2;
        const open = openNested.has(r.id);
        const hidden = kids.length - shown;
        return {
          rows: (open ? kids : kids.slice(0, shown)).map((c) => {
            // A child in its parent's own state says nothing the parent's pill does not.
            const said = nested.status?.(c);
            const state =
              said &&
              (nested.showSameStatus ||
                !sameState(said, r.status, live.descriptor, live.plan.status))
                ? said
                : undefined;
            return {
              key: nested.key(c),
              cells: {
                [live.plan.label]: <NestedName child={c} spec={nested} />,
                ...(live.plan.status && state
                  ? { [live.plan.status]: <StatusPill status={state} /> }
                  : {}),
                // Each in its own column, or in the row's column it names (`column`), which then wins over
                // the state pill above.
                ...Object.fromEntries(
                  (nested.columns ?? []).map((nc) => [
                    nc.column ?? `nested:${nc.id}`,
                    nc.edit && r.raw && mayUpdate ? (
                      <NestedEditableCell
                        key={`${nested.key(c)}:${nc.id}`}
                        descriptor={live.descriptor}
                        child={c}
                        row={r.raw}
                        spec={nc.edit}
                        field={nc.header}
                        name={nested.title(c)}
                        presenter={nc.child(c, r.raw)}
                      />
                    ) : (
                      nc.child(c, r.raw ?? {})
                    ),
                  ]),
                ),
              },
            };
          }),
          more:
            hidden > 0
              ? {
                  open,
                  label: open
                    ? t("list.nested.fewer", { noun: nested.noun.many })
                    : t("list.nested.more", {
                        count: hidden,
                        noun: hidden === 1 ? nested.noun.one : nested.noun.many,
                      }),
                  onToggle: () =>
                    setOpenNested((prev) => {
                      const next = new Set(prev);
                      if (next.has(r.id)) next.delete(r.id);
                      else next.add(r.id);
                      return next;
                    }),
                }
              : undefined,
        };
      }
    : undefined;
  // ── The phone's edit sheet ─────────────────────────────────────────────
  //
  // Under 640px nothing edits inside a row: a row with something to change carries "Ubah", which opens a sheet
  // of its editable fields (and its children's editable values) as 44px fields (`CellEditSheet`).
  const isOnline = useIsOnline();
  const sheetFields = useMemo<SheetField[]>(() => {
    const editable = cellEditableFieldsOf(live.descriptor);
    if (!editable.size) return [];
    const metas = new Map(
      deriveFields(live.descriptor.schema.entity ?? live.descriptor.schema.update).map((m) => [
        m.name,
        m,
      ]),
    );
    const order = [
      ...(live.descriptor.cellFields ?? []),
      ...live.plan.cells,
      ...(live.plan.status ? [live.plan.status] : []),
    ];
    const out: SheetField[] = [];
    for (const field of new Set(order)) {
      const meta = live.plan.metas[field] ?? metas.get(field);
      if (!meta || !editable.has(field)) continue;
      const editor = editorOf(live.descriptor, field);
      // The sheet holds the fields that edit in a row; one that needs a dialog (json, a picture) or brings its
      // own editor is changed on the record.
      if (editModeOf(meta.kind, editor, field) !== "inline" || editor?.component) continue;
      const ref = live.plan.refs[field];
      out.push({
        field,
        kind: ref ? "relation" : meta.kind,
        meta,
        enumValues: meta.enumValues,
        relation: ref ? { resource: ref.resource, labelField: ref.label } : undefined,
        editor,
      });
    }
    return out;
  }, [live.descriptor, live.plan]);
  const nestedEditColumns = useMemo(() => (nested?.columns ?? []).filter((c) => c.edit), [nested]);
  // The sheet's fields for one row: a field its editor locks for that row is left out (`CellEditor.locked`).
  const sheetFieldsOf = (raw: Record<string, unknown> | undefined) =>
    raw ? sheetFields.filter((f) => !f.editor?.locked?.(raw)) : sheetFields;
  const [sheetRowId, setSheetRowId] = useState<string | null>(null);
  const sheetRow = sheetRowId ? rows.find((r) => r.id === sheetRowId) : undefined;
  // A yes/no switch flips on the phone row itself (its controls line), so a row whose only field to change is a
  // switch needs no "Ubah" sheet as well.
  const sheetBeyondSwitches = (raw: Record<string, unknown> | undefined) =>
    sheetFieldsOf(raw).some((f) => f.kind !== "boolean" || f.editor);
  const rowEdit =
    isOnline && !trashView && mayUpdate && (sheetFields.length || nestedEditColumns.length)
      ? {
          label: t("table.sheet.open"),
          can: (r: SeedRecord) =>
            Boolean(r.raw) &&
            (sheetBeyondSwitches(r.raw) ||
              childrenOf(r.raw)
                .map(withFacts)
                .some((c) => nestedEditColumns.some((nc) => nc.edit?.value(c) !== undefined))),
          open: (r: SeedRecord) => setSheetRowId(r.id),
        }
      : undefined;

  // The panel steps through the rows of the page in hand, in their order.
  const pagedIds = paged.map((r) => r.id).join(",");
  useEffect(() => {
    setSiblings(panelKey, pagedIds ? pagedIds.split(",") : []);
  }, [panelKey, pagedIds, setSiblings]);

  const selectedIds = Object.keys(selection).filter((id) => selection[id]);

  // Bulk behaviour comes from the CRUD engine rather than being re-implemented
  // here: `useResourceActions` wraps every batch call in its confirm dialog and
  // result toast, and `BulkEditModal` derives its field list and input types
  // from the schema. This page previously deleted straight from the button with
  // no confirmation, and offered a single hard-coded "set to the first status"
  // action in place of the field picker.
  const actions = useResourceActions(live.descriptor, {
    idField: live.descriptor.idField ?? "id",
    selectedIds,
    clearSelection,
    // These rows are this screen's display shape, not the records the server
    // sent, so they hold none of the schema's field names — a descriptor whose
    // label field is `from_currency` found nothing on one and every delete
    // dialog offered to bin "undefined". The title is already computed for the
    // row's own first line; a dialog about that row should say the same thing.
    titleOf: (row: SeedRecord) => row.name || String(row.id),
  });
  // The hook hands back a fresh object every render, so the row menu reaches it
  // through a ref: naming `actions` as a column dependency would rebuild every
  // column on every render, and dropping it from the list would leave the menu
  // calling a stale closure over the previous selection.
  const actionsRef = useRef(actions);
  actionsRef.current = actions;

  // Batch endpoints exist only where the generated service port does.
  // Bulk edit and bulk delete are generic writes too.
  const generic = writesGenerically(live.descriptor);
  // Moving records in and out needs a page this build may not have: the entries show only where it does.
  const transfers = transferPages();
  const showImport = generic && transfers.import && live.descriptor.imports === true;
  const showExport = exportsResource(live.descriptor.name);
  const canBatch = !!live.descriptor.service && generic;
  // The resource's own dialog for "Edit selected", where it brings one (`bulkEdit`).
  const OwnBulkEdit = live.descriptor.bulkEdit;
  // A row gets a tick box only when the bar has something to do with the selection: the generic edit or delete
  // the service can batch (for a caller who may write or delete), restore and purge in the trash, or a move of
  // the resource's own. A read-only list has no selection column at all.
  const mayBatch =
    !!live.descriptor.service &&
    (trashView
      ? may(live.descriptor, "restore") || may(live.descriptor, "purge")
      : mayUpdate || may(live.descriptor, "delete"));
  const bulkMoves = useMemo(
    () => (trashView ? [] : bulkActionsOf(live.descriptor)),
    [live.descriptor, trashView],
  );
  const selectable = trashView ? mayBatch : (canBatch && mayBatch) || bulkMoves.length > 0;
  // On a phone the same selection is reached from the ⋮ menu as well as by a long press: a press-and-hold is
  // not discoverable, and some people cannot make it.
  const selectEntry =
    compact && selectable ? (
      <>
        <Menu.Divider />
        <Menu.Item
          leftSection={<IconChecklist size={16} />}
          data-select-mode
          onClick={() => setSelecting(true)}
        >
          {t("list.select.mode")}
        </Menu.Item>
      </>
    ) : null;
  // The selected rows as the service sent them, kept while they are off the page in view, so a move that reads
  // each row (its state, its verb's path) can still reach one selected on an earlier page.
  const seenRows = useRef(new Map<string, BulkRow>());
  const selectedRows = useMemo<BulkRow[]>(() => {
    for (const r of rows) {
      if (selection[r.id] && r.raw)
        seenRows.current.set(r.id, { id: r.id, name: r.name, raw: r.raw });
    }
    for (const id of [...seenRows.current.keys()]) if (!selection[id]) seenRows.current.delete(id);
    return selectedIds.flatMap((id) => seenRows.current.get(id) ?? []);
  }, [rows, selection, selectedIds]);
  // With one row ticked the bar offers only the moves that row takes (an active record gets Deactivate, not
  // Activate): a move that would skip the only row is noise. With several, every move stays, each saying in its
  // dialog how many it reaches.
  const barMoves = useMemo(() => {
    const only = selectedRows.length === 1 ? selectedRows[0] : undefined;
    return only ? bulkMoves.filter((a) => appliesTo(live.descriptor, a, only.raw)) : bulkMoves;
  }, [bulkMoves, selectedRows, live.descriptor]);
  // The move being asked about and the rows it was asked for: kept as they were when it opened, so the dialog
  // can still name them after a run has cleared the selection.
  const [bulkMove, setBulkMove] = useState<{ action: BulkAction; rows: BulkRow[] } | null>(null);
  // A move may bring its own dialog (`BulkAction.dialog`); it is handed the rows the move applies to.
  const OwnMove = bulkMove?.action.dialog;
  const ownMoveRows = useMemo(
    () =>
      bulkMove
        ? bulkMove.rows.filter((r) => appliesTo(live.descriptor, bulkMove.action, r.raw))
        : [],
    [bulkMove, live.descriptor],
  );
  // Only a soft-deleting resource keeps its deleted rows anywhere, so anywhere
  // else the trash button would open a view that can never hold a record.
  // The trash is offered to a caller who may restore from it or delete for good: one who may do neither would only
  // read rows they cannot act on, and a service that guards its trash by those grants refuses them the read too.
  const softDelete =
    isSoftDelete(live.descriptor) &&
    (may(live.descriptor, "restore") || may(live.descriptor, "purge"));

  // Crossing between the two reads starts the view over: a selection made on
  // live rows must not carry into trash, where the same ids mean restore and
  // delete-permanently instead, and a page number past the end of the other
  // list would land on nothing.
  const showTrash = (next: boolean) => {
    setTrashView(next);
    clearSelection();
    setTab(defaultTab);
    setConditions([]);
    setColumnFilters([]);
    setNamed({});
    pager.reset();
  };

  // Counts both kinds — the panel's conditions and the column-menu filters — so
  // the toolbar never reads "Filters" while a column menu is quietly narrowing
  // the list.
  const activeFilters = conditions.length + columnFilters.length + (linkedOn ? linked.length : 0);

  // One chip per filter in force: the named ones and any set from a column's
  // header menu, which otherwise narrow the list with nothing on screen to say so.
  const columnValue = (v: unknown) =>
    typeof v === "object" && v !== null
      ? String((v as ColumnFilterValue).value ?? "")
      : String(v ?? "");
  const chips = [
    ...namedFilters
      .filter((f) => f.summary)
      .map((f) => ({
        key: `named:${f.def.field}`,
        label: f.label,
        value: f.summary as string,
        onRemove: () => setFilter(f.def.field, undefined),
      })),
    ...columnFilters.map((f) => ({
      key: `column:${f.id}`,
      label: fieldLabel(live.descriptor, f.id),
      value: columnValue(f.value),
      onRemove: () => setColumnFilters((prev) => prev.filter((x) => x.id !== f.id)),
    })),
  ];
  const clearChips = () => {
    setNamed({});
    setColumnFilters([]);
    pager.reset();
  };

  // A resource that pictures its records draws a tile before each name, which the name column makes room for.
  const pictured = Boolean(live.descriptor.identity?.image || live.descriptor.identity?.avatar);
  // The shape of the tile a loading row holds in its name cell.
  const pictureShape: "square" | "wide" | "round" | undefined = live.descriptor.identity?.avatar
    ? "round"
    : live.descriptor.identity?.image
      ? live.descriptor.identity.imageShape === "wide"
        ? "wide"
        : "square"
      : undefined;

  // ── Columns for the shared DataTable ────────────────────────────────────
  //
  // Each column is identified by the REAL field behind it, not by the slot it
  // occupies. That is what makes the header menu useful: sorting sends that
  // field, and `meta.fieldMeta` is what `ColumnHeaderMenu` checks before it
  // offers a filter editor at all — without it the menu collapses to sort and
  // hide, which is what this table showed while the ids were positional.
  // Whether the resource puts moves of its own in a row's ⋮ menu (`RecordAction.inMenu`).
  const menuActions =
    !trashView && Boolean(live.descriptor.actions?.some((a) => a.inMenu && permitted(a)));
  const columns = useMemo<ColumnDef<SeedRecord, unknown>[]>(() => {
    // Direct editing, on the same terms as the schema-driven tables: the policy
    // in src/crud/editability.ts decides which fields accept an edit, and the
    // cell writes the same single-field PATCH. This screen assembles its columns
    // by hand, so it has to opt each one in — the presenter it already renders
    // becomes the cell's read-only face.
    const editable = cellEditableFieldsOf(live.descriptor);
    const editableCell = (field: string, rec: SeedRecord, presenter: ReactNode): ReactNode => {
      const meta = live.plan.metas[field];
      // A row from the design seeds carries no record behind it, and a field the
      // plan cannot resolve has no kind to pick an editor by. Both read fine —
      // they just do not edit.
      if (!meta || !rec.raw || !editable.has(field)) return presenter;
      const editor = editorOf(live.descriptor, field);
      const mode = editModeOf(meta.kind, editor, field);
      if (!mode) return presenter;
      // A row this field cannot change in its cell shows the value read-only, the reason as its title.
      const why = editor?.locked?.(rec.raw);
      if (why)
        return (
          <span title={why} data-locked-cell>
            {presenter}
          </span>
        );
      // A reference cell shows the related record's name; editing it picks a
      // record and writes that record's id back to the FK this column is.
      const ref = live.plan.refs[field];
      return (
        <EditableCell
          descriptor={live.descriptor}
          field={field}
          kind={ref ? "relation" : meta.kind}
          rowId={rec.id}
          value={rec.raw[field]}
          presenter={presenter}
          enumValues={meta.enumValues}
          relation={ref ? { resource: ref.resource, labelField: ref.label } : undefined}
          mode={mode}
          editor={editor}
          meta={meta}
          row={rec.raw}
        />
      );
    };

    // Whether a column sorts and offers a header filter (`crud/columnFilters.ts`).
    const sortFilter = (field: string, kind = live.plan.metas[field]?.kind) => ({
      enableSorting: columnSortable(live.descriptor, field, kind),
      enableColumnFilter: columnFilterable(live.descriptor, field, kind),
    });

    const metaFor = (field: string) => {
      const m = live.plan.metas[field];
      if (!m) return undefined;
      // A reference column filters by the related record, so its editor needs to
      // know which endpoint to list and which of its fields to show — without
      // that the dropdown opens empty and the column cannot be filtered at all.
      const ref = live.plan.refs[field];
      return {
        fieldMeta: {
          kind: m.kind,
          enumValues: m.enumValues,
          field,
          ...(ref ? { relation: { resource: ref.resource, labelField: ref.label } } : {}),
        },
      };
    };

    // How long each column holds its place as the list narrows, and the room it needs: the resource's own
    // priority where it gave one, else one read off the column's kind (`crud/columnFit.ts`).
    const priorities = live.descriptor.columnPriority;
    const fitMeta = (id: string, traits: ColumnTraits) => ({
      priority: priorityOf(priorities, id) ?? defaultColumnPriority(traits),
      // The resource's own width for a column whose cell it draws (a switch, a badge), else the estimate.
      minWidth:
        live.descriptor.columns?.find((c) => c.field === id)?.width ?? estimateColumnWidth(traits),
    });
    const traitsOf = (field: string, header: string): ColumnTraits => {
      const m = live.plan.metas[field];
      const format = live.plan.formats?.[field];
      return {
        kind: m?.kind,
        field,
        header,
        reference: Boolean(live.plan.refs[field]),
        // A money-named number, or a money-named field the resource formats itself (an order's `totals`).
        money:
          format === "currency" ||
          (isMoneyField(field) && (m?.kind === "number" || format !== undefined)),
      };
    };

    const alignOf = (field: string) =>
      live.descriptor.columns?.find((c) => c.field === field)?.align;
    // A control a phone row keeps in reach: one the resource names (`ColumnOverride.control`), or a yes/no field
    // switched in its cell, which is a control on a wide row too.
    const controlOf = (field: string): boolean => {
      if (live.descriptor.columns?.find((c) => c.field === field)?.control) return true;
      const m = live.plan.metas[field];
      if (m?.kind !== "boolean" || live.plan.refs[field] || !editable.has(field)) return false;
      const editor = editorOf(live.descriptor, field);
      return !editor && editModeOf(m.kind, editor, field) === "inline";
    };
    const cellCol = (index: number, field: string): ColumnDef<SeedRecord, unknown> => ({
      id: field,
      header: cols[index],
      accessorFn: (r) => r.cells[index],
      // The resource's own sort and filter overrides, else what the field's kind allows (a structured value has
      // no order the service can sort by) and what the webapp offers in header menus (`setColumnFilters`).
      ...sortFilter(field),
      meta: (() => {
        const traits = traitsOf(field, cols[index] ?? field);
        return {
          ...metaFor(field),
          ...fitMeta(field, traits),
          bare: traits.money,
          ...(controlOf(field) ? { control: true } : {}),
          // A value the resource keeps on every phone row (`ColumnOverride.phone`).
          ...(live.descriptor.columns?.find((c) => c.field === field)?.phone
            ? { phone: true }
            : {}),
          // A column the resource keeps even when the whole page leaves it empty.
          ...(live.descriptor.keepEmpty?.includes(field) ? { keepEmpty: true } : {}),
          // Amounts line up on the right, a formatted one too, unless the resource sets the column's side.
          ...(alignOf(field) === "start"
            ? { numeric: false }
            : (alignOf(field) ?? (traits.money ? "end" : "start")) === "end"
              ? { numeric: true }
              : {}),
        };
      })(),
      cell: ({ row }) => {
        const raw = row.original.raw?.[field];
        // A format function may answer with a node (a figure and a flag, a link): it is drawn as it is. Words
        // it answers stay the cell's text, which sort and search read (`cellText`).
        const spec = live.plan.formats?.[field];
        const rich =
          typeof spec === "function"
            ? applyFormat(spec, raw, (row.original.raw ?? {}) as Record<string, unknown>)
            : undefined;
        return editableCell(
          field,
          row.original,
          isValidElement(rich) ? (
            <Box fz={13} c="var(--bb-text)" style={{ minWidth: 0 }}>
              {rich}
            </Box>
          ) : // A flag the resource formats itself keeps its own words.
          typeof raw === "boolean" && live.plan.formats?.[field] === undefined ? (
            <Text component="div" fz={13}>
              <YesNo value={raw} />
            </Text>
          ) : isImageField(field) && typeof raw === "string" && raw !== "" ? (
            // A picture field shows the picture; opening it offers the upload dialog.
            <AuthedImage src={raw} alt="" w={32} h={32} radius={8} fit="cover" />
          ) : (
            <Text fz={13} c="var(--bb-text)" truncate>
              {row.original.cells[index]}
            </Text>
          ),
        );
      },
    });

    const out: ColumnDef<SeedRecord, unknown>[] = [
      // The bulk-action bar below reads `selectedIds`, and the table already
      // holds selection state — but nothing could ever set it without this
      // column, so "Change status" and "Delete" were unreachable.
      ...(selectable ? [selectionColumn<SeedRecord>()] : []),
      {
        id: live.plan.label,
        // `noun` is the schema's singular. Trimming an "s" off the plural gave
        // "Companie name" for anything whose plural is not just noun + s.
        header: resource.noun,
        accessorFn: (r) => r.name,
        ...sortFilter(live.plan.label),
        // The record's name is never hidden for room, and the phone row titles itself with it.
        meta: {
          ...metaFor(live.plan.label),
          keep: true,
          role: "title" as const,
          picture: pictureShape,
          minWidth: pictured ? 210 : 180,
        },
        cell: ({ row }) => (
          <Group gap={12} wrap="nowrap" style={{ minWidth: 0 }}>
            {row.original.picture ? (
              <RecordPicture picture={row.original.picture} name={row.original.name} preview />
            ) : null}
            {/* Capped: a long name (a marketplace product title) wraps to two
                lines instead of widening its column until the other columns
                leave the screen. */}
            <Box style={{ minWidth: 0, maxWidth: 360, flex: "1 1 auto" }}>
              <Text fz={13.5} fw={500} lineClamp={2} title={row.original.name}>
                {row.original.name}
                {row.original.tag ? (
                  <span className="bb-name-tag" data-name-tag>
                    {row.original.tag}
                  </span>
                ) : null}
              </Text>
              {row.original.sub ? (
                // One line, cut with an ellipsis, and never what makes the column wider: its own width does
                // not count toward the column's (`contain`), so a long code cannot push the columns off. The box
                // around it grows to the room the cell has, so a short name does not cut a longer line under it.
                <Text
                  fz={12}
                  c="var(--bb-dim)"
                  truncate
                  title={row.original.sub}
                  style={{ contain: "inline-size" }}
                >
                  {row.original.sub}
                </Text>
              ) : null}
              <NameMarks
                marks={live.descriptor.identity?.marks}
                row={row.original.raw as Record<string, unknown> | undefined}
              />
            </Box>
          </Group>
        ),
      },
    ];

    // Only the slots that resolved to a field. A resource with fewer usable
    // columns than slots used to render "—" as a heading over a column of
    // dashes, which is a column that cannot be sorted, filtered, or read.
    for (const [i, field] of live.plan.cells.entries()) {
      out.push(cellCol(i, field));
    }

    // Columns of the resource's own (`formats` keys that name no field): a value worked out from the whole row
    // ("Live", "3 products"), after the field columns, in the order the resource wrote them. Display only.
    for (const [key, spec] of virtualFormats(live.descriptor)) {
      const header = fieldLabel(live.descriptor, key);
      out.push({
        id: key,
        header,
        enableSorting: false,
        enableColumnFilter: false,
        meta: {
          ...fitMeta(key, { field: key, header }),
          ...(live.descriptor.columns?.find((c) => c.field === key)?.phone ? { phone: true } : {}),
        },
        cell: ({ row }) => (
          <Text component="div" fz={13} c="var(--bb-text)" truncate>
            {applyFormat(spec, undefined, (row.original.raw ?? {}) as Record<string, unknown>)}
          </Text>
        ),
      });
    }

    // Columns a row shares with its children: the row shows their summary. One drawn in a column the row already
    // has (`column`) adds none.
    for (const nc of nested?.columns ?? []) {
      if (nc.column) continue;
      out.push({
        id: `nested:${nc.id}`,
        header: nc.header,
        enableSorting: false,
        enableColumnFilter: false,
        meta: {
          numeric: nc.numeric,
          bare: nc.money,
          ...fitMeta(`nested:${nc.id}`, {
            numeric: nc.numeric,
            money: nc.money,
            kind: nc.numeric ? "number" : undefined,
            header: nc.header,
          }),
        },
        cell: ({ row }) => {
          const kids = childrenOf(row.original.raw).map(withFacts);
          const summary = nc.parent ? nc.parent(kids) : null;
          // A row whose only child is not drawn under it is that child: its value edits in the row's own cell.
          const only = kids.length === 1 && nested?.showSingle === false ? kids[0] : undefined;
          if (!nc.edit || !mayUpdate || !only || !row.original.raw || !nested) return summary;
          return (
            <NestedEditableCell
              descriptor={live.descriptor}
              child={only}
              row={row.original.raw}
              spec={nc.edit}
              field={nc.header}
              name={nested.title(only)}
              presenter={summary}
            />
          );
        },
      });
    }

    if (live.plan.status) {
      out.push({
        id: live.plan.status,
        header: statusHeader,
        accessorFn: (r) => r.status,
        ...sortFilter(live.plan.status),
        meta: {
          ...metaFor(live.plan.status),
          ...fitMeta(live.plan.status, { status: true, header: statusHeader }),
          role: "status" as const,
        },
        cell: ({ row }) => {
          const field = live.plan.status as string;
          // A resource that formats its status with a function draws this cell itself (a switch that saves when
          // flipped); otherwise the state's pill.
          const own = live.plan.formats?.[field];
          const presenter =
            typeof own === "function" && row.original.raw ? (
              applyFormat(own, row.original.raw[field], row.original.raw)
            ) : (
              <StatusPill
                status={row.original.status}
                tone={stateTone(row.original, live.plan.status, live.descriptor.name)}
              />
            );
          return editableCell(field, row.original, presenter);
        },
      });
    }

    out.push({
      id: "updated_at",
      header: t("list.col.updated"),
      accessorFn: (r) => r.updated,
      ...sortFilter("updated_at", "date"),
      meta: {
        fieldMeta: { kind: "date" as const, field: "updated_at" },
        ...fitMeta("updated_at", { kind: "date", header: t("list.col.updated") }),
      },
      cell: ({ row }) => (
        <Text fz={12.5} c="var(--bb-dim)">
          {row.original.updated}
        </Text>
      ),
    });

    // The move each row is ready for, where the resource declares its moves: run
    // in place, with the same dialog, reason and answer as on the record.
    const nextHere = !trashView && listActions(live.descriptor.actions).length > 0;
    // With the row's icons after it, one "Actions" header stands over both, set to the row's end.
    const oneActionsHeader = nextHere && look.rowActions === "icons";
    if (nextHere) {
      out.push({
        id: "__next",
        header: oneActionsHeader ? t("list.col.actions") : t("list.col.action"),
        enableSorting: false,
        enableColumnFilter: false,
        // The row's buttons are not a column a person switches off.
        enableHiding: false,
        // Pinned, so never hidden; as wide as its longest move's button.
        meta: {
          keep: true,
          ...(oneActionsHeader ? { numeric: true } : {}),
          minWidth: Math.max(
            110,
            ...listActions(live.descriptor.actions).map((a) =>
              actionButtonWidth(String(a.label ?? "")),
            ),
          ),
        },
        cell: ({ row }) =>
          row.original.raw ? (
            <RecordActions
              descriptor={live.descriptor}
              row={row.original.raw as Record<string, unknown> & { id: string }}
              identity={{ name: row.original.name }}
              compact
            />
          ) : null,
      });
    }

    // The trash as its own page (`ListLook.listMenu: "header"`): when each record was deleted, and by whom.
    if (trashView && look.listMenu === "header") {
      out.push({
        id: "__deleted",
        header: t("list.col.deleted"),
        enableSorting: false,
        enableColumnFilter: false,
        meta: { keep: true, minWidth: 180 },
        cell: ({ row }) => {
          const raw = (row.original.raw ?? {}) as Record<string, unknown>;
          const meta = (raw.metadata ?? {}) as Record<string, unknown>;
          const at = raw.deleted_at ?? meta.deleted_at;
          const by = raw.deleted_by ?? meta.deleted_by;
          return typeof at === "string" ? (
            <Stack gap={2}>
              <Text fz={14} fw={500}>
                {formatDateTime(at)}
              </Text>
              {typeof by === "string" && by ? (
                <Text fz={12} c="var(--bb-muted)">
                  {t("list.deletedBy", { name: by })}
                </Text>
              ) : null}
            </Stack>
          ) : (
            "—"
          );
        },
      });
    }

    // The per-row kebab. `buildColumns` appends this to every schema-driven
    // list, but this screen assembles its columns by hand, so the only way to
    // act on a single row here was to open it first — and a soft-deleted row
    // had no way back at all.
    //
    // Which handlers are passed decides which items the menu shows, so the
    // trash view offers restore / delete-permanently in place of the actions
    // that only mean something for a live record.
    out.push({
      id: "__actions",
      enableSorting: false,
      enableColumnFilter: false,
      enableHiding: false,
      header: look.rowActions === "icons" && !oneActionsHeader ? t("list.col.actions") : "",
      size:
        look.rowActions === "icons" ? (trashView ? 150 : 96) : editor?.edit && !trashView ? 80 : 44,
      meta: {
        keep: true,
        // Its "Actions" header sits over the icons, at the row's end.
        numeric: look.rowActions === "icons",
        minWidth:
          look.rowActions === "icons"
            ? trashView
              ? 150
              : 96
            : editor?.edit && !trashView
              ? 88
              : 52,
      },
      cell: ({ row }) => {
        const menu = (extra?: readonly { id: string; label: string; start: () => void }[]) => (
          <RowActionsMenu
            row={row.original}
            look={look.rowActions}
            permissions={live.descriptor.permissions}
            creates={live.descriptor.creates}
            deletes={live.descriptor.deletes}
            edits={live.descriptor.edits}
            extra={extra}
            handlers={
              trashView
                ? {
                    onRestore: (r) => actionsRef.current.restoreRow(r),
                    onPermanentDelete: (r) => actionsRef.current.confirmPermanentDelete(r),
                  }
                : {
                    onView: (r) => go(paths.record(appId, resourceId, r.id)),
                    // A resource moved only by its verbs offers no generic edit,
                    // copy or delete of a row (`descriptor.writes`).
                    ...(generic
                      ? {
                          // On a record laid out as cards, editing is a mode the record opens in.
                          onEdit: (r: SeedRecord) =>
                            go(
                              `${paths.record(appId, resourceId, r.id)}${recordLook().layout === "cards" ? "?edit=1" : ""}`,
                            ),
                          onDuplicate: (r: SeedRecord) =>
                            go(paths.duplicate(appId, resourceId, r.id)),
                          onDelete: (r: SeedRecord) => actionsRef.current.confirmDelete(r),
                        }
                      : {}),
                    // A row that opens a screen of its own keeps the side panel one click away, where the
                    // panel stands beside the list.
                    ...(editor?.edit
                      ? {
                          ...(panelBeside ? { onPeek: (r: SeedRecord) => openRow(r.id) } : {}),
                          onEdit: (r: SeedRecord) => go(editor.edit?.(r.id) ?? ""),
                        }
                      : {}),
                  }
            }
          />
        );
        // The resource's own moves that ask to be in the row's menu run through the same dialog as on the record.
        return !trashView && row.original.raw && menuActions ? (
          <RecordActions
            descriptor={live.descriptor}
            row={row.original.raw as Record<string, unknown> & { id: string }}
            identity={{ name: row.original.name }}
            menu={menu}
          />
        ) : (
          menu()
        );
      },
    });

    return out;
  }, [
    look.rowActions,
    look.listMenu,
    live,
    resource,
    cols,
    appId,
    resourceId,
    go,
    trashView,
    generic,
    nested,
    childrenOf,
    withFacts,
    t,
    statusHeader,
    pictured,
    editor,
    openRow,
    panelBeside,
    selectable,
    menuActions,
    pictureShape,
    mayUpdate,
  ]);

  const columnVisibility = useMemo(
    () => Object.fromEntries(Object.entries(hidden).map(([k, v]) => [k, !v])),
    [hidden],
  );

  // What the picker shows: a person's own choices, and the columns the table hid to fit as unticked.
  const pickerHidden = useMemo(
    () => ({
      ...hidden,
      ...Object.fromEntries([...fitHidden, ...emptyHidden].map((id) => [id, true])),
    }),
    [hidden, fitHidden, emptyHidden],
  );
  const onPickerChange = (next: Record<string, boolean>) => {
    const shown = new Set(shownCols);
    const own: Record<string, boolean> = {};
    const left = new Set([...fitHidden, ...emptyHidden]);
    const brought = fitHidden.some((id) => next[id] === false);
    // Bringing one back keeps what is already on screen too, so the table scrolls rather than trading the
    // column for another.
    if (brought)
      for (const c of columns) if (c.id && !hidden[c.id] && !left.has(c.id)) shown.add(c.id);
    for (const [id, off] of Object.entries(next)) {
      // A column a person turned on after hiding it is one they asked for: an empty page does not take it back.
      if (!off && hidden[id]) shown.add(id);
      if (left.has(id)) {
        // Ticked: the person wants it, room or not.
        if (!off) shown.add(id);
        continue;
      }
      own[id] = off;
      if (off) shown.delete(id);
    }
    setShownCols(shown);
    setHidden(own);
    setAskedCols((prev) => {
      const asked = new Set(prev);
      for (const [id, off] of Object.entries(next)) {
        if (off) asked.delete(id);
        else if (pickerHidden[id]) asked.add(id);
      }
      return asked;
    });
  };

  // A column hidden from its own header menu lands in the same state the column picker writes.
  const onColumnVisibilityChange: OnChangeFn<VisibilityState> = useCallback(
    (updater) =>
      setHidden((prev) => {
        const current = Object.fromEntries(Object.entries(prev).map(([k, v]) => [k, !v]));
        const next = typeof updater === "function" ? updater(current) : updater;
        return Object.fromEntries(Object.entries(next).map(([k, v]) => [k, !v]));
      }),
    [],
  );

  // What emptied the list, when someone narrowed it, and the one way out.
  const emptied = emptyFor(resource.plural, query, [
    ...(currentTab?.where?.length
      ? [
          tabStates(currentTab, statusField)
            ? { label: statusHeader, value: tabLabel(currentTab) }
            : { label: tabLabel(currentTab) },
        ]
      : []),
    ...namedFilters.filter((f) => f.summary).map((f) => ({ label: f.label, value: f.summary })),
    ...conditions
      .filter((c) => VALUELESS.has(c.op) || c.value.trim())
      .map((c) => ({
        label: fieldLabel(live.descriptor, c.field),
        value: VALUELESS.has(c.op)
          ? opLabel(t, c.op)
          : t("list.filter.condition", { op: opLabel(t, c.op), value: c.value.trim() }),
      })),
    ...columnFilters.map((f) => ({
      label: fieldLabel(live.descriptor, f.id),
      value: columnValue(f.value),
    })),
  ]);
  // Nothing narrows the list and it still holds nothing: a list with no records at all.
  const bareEmpty = !emptied && !trashView && !offlineNoData;
  // A tree with no record at all reads as the other views do: what the list is for, and the way to its first one.
  const emptyTree = bareEmpty && !isFetching && filtered.length === 0;

  const clearFilters = () => {
    setQuery("");
    setTab(defaultTab);
    setNamed({});
    setConditions([]);
    // Column filters are set from the header menus rather than this panel, but
    // "Clear all" has to mean all of them — otherwise a filter the panel cannot
    // show keeps narrowing the list with nothing on screen to explain it.
    setColumnFilters([]);
    pager.reset();
  };

  // How the header reads with the list's options beside the create button (`ListLook.listMenu: "header"`).
  const headerMenu = look.listMenu === "header";
  // Filter, sort and the list's menu as icon buttons at the toolbar's end (`ListLook.controls: "icons"`); the
  // filters the toolbar keeps beside the search read as select boxes.
  const iconControls = look.controls === "icons";
  const controlsLook: "buttons" | "selects" = look.controls === "icons" ? "selects" : look.controls;
  // With the list's options in the header, the trash is a button of its own, unless the resource keeps it in the
  // options menu (`trashIn: "menu"`), as a screen whose design draws no such button.
  const trashButton = softDelete && headerMenu && live.descriptor.trashIn !== "menu";
  const trashInMenu = softDelete && !trashButton;
  const shownTotal = error ? undefined : (counted?.total ?? total);
  const countNoun = midSentence(shownTotal === 1 ? resource.noun : resource.plural);
  // The tick box and the row menu are not columns a person picks.
  const columnOptions = columns
    .filter((c) => c.enableHiding !== false)
    .map((c) => ({
      id: c.id as string,
      label: typeof c.header === "string" && c.header ? c.header : (c.id as string),
    }));
  // Moving records in and out touches something outside the list, so it
  // is the last group in the menu, with the trash beside it: a second
  // read of the list, rarely opened, so it waits in the menu.
  // A collection that reads a report offers it with the other ways to work on the whole list.
  const showReport = Boolean(live.descriptor.report) && !trashView;
  const listMenuItems =
    selectEntry || showImport || showExport || trashInMenu || showReport ? (
      <>
        {selectEntry}
        {showImport || showExport || trashInMenu || showReport ? (
          <>
            <Menu.Divider />
            <Menu.Label>{t("list.menu.records")}</Menu.Label>
            {showReport ? (
              <Menu.Item
                leftSection={<IconChartBar size={16} />}
                onClick={() => go(paths.report(appId, resourceId))}
              >
                {t("list.menu.report")}
              </Menu.Item>
            ) : null}
            {trashInMenu ? (
              <Menu.Item
                leftSection={trashView ? <IconList size={16} /> : <IconTrash size={16} />}
                onClick={() => showTrash(!trashView)}
              >
                {trashView ? t("list.records") : t("list.trash")}
              </Menu.Item>
            ) : null}
            {showImport ? (
              <Menu.Item
                leftSection={<IconUpload size={16} />}
                onClick={() => setTransfer("import")}
              >
                {t("list.menu.import")}
              </Menu.Item>
            ) : null}
            {/* Opens the export dialog: which rows, which format. */}
            {showExport ? (
              <Menu.Item
                leftSection={<IconDownload size={16} />}
                onClick={() => setTransfer("export")}
              >
                {t("list.menu.export")}
              </Menu.Item>
            ) : null}
          </>
        ) : null}
      </>
    ) : undefined;

  const Notice = live.descriptor.notice;
  const CountNote = live.descriptor.countNote;
  // The resource's own header buttons, for whoever may use them.
  const pageActions =
    trashView || ordering ? [] : (live.descriptor.pageActions ?? []).filter(permitted);
  const runPage = async (a: NonNullable<typeof live.descriptor.pageActions>[number]) => {
    if (a.to) {
      go(a.to);
      return;
    }
    try {
      await a.run?.();
    } catch (err) {
      toast(err instanceof Error && err.message ? err.message : t("actions.run.failed"));
    }
  };

  return (
    <>
      <PageHeading
        // The heading carries which of the two lists is on screen, so the view
        // is named even when every control below it looks the same in both.
        title={
          trashView
            ? headerMenu
              ? t("list.trash")
              : t("list.trashTitle", { label: resource.label })
            : live.descriptor.listTitle
              ? t(live.descriptor.listTitle as MessageKey)
              : resource.label
        }
        sub={
          scopeShown ? (
            <ScopeSentence scope={scopeShown} resource={resource} />
          ) : look.countLine && shownTotal !== undefined ? (
            trashView ? (
              t("list.trash.count", { count: formatNumber(shownTotal), plural: countNoun })
            ) : (
              <>
                {[
                  t("list.countLine", { count: formatNumber(shownTotal), plural: countNoun }),
                  resource.blurb,
                ]
                  .filter(Boolean)
                  .join(" · ")}
                {CountNote ? (
                  <span className={lc.countNote}>
                    <CountNote />
                  </span>
                ) : null}
              </>
            )
          ) : (
            resource.blurb
          )
        }
        // With the list's options beside the create button, the trash is a page under the list: a way back
        // beside its title, and the list's name above it.
        backButton={
          headerMenu && trashView ? (
            <BackButton label={t("list.trash.back")} onClick={() => showTrash(false)} />
          ) : undefined
        }
        breadcrumb={
          headerMenu && trashView ? (
            <Crumbs
              items={[
                ...(findApp(appId)?.name ? [{ label: findApp(appId)?.name ?? "" }] : []),
                { label: resource.label, onClick: () => showTrash(false) },
              ]}
            />
          ) : undefined
        }
        actions={
          <>
            {headerMenu && !trashView && !ordering ? (
              <>
                {iconControls ? null : (
                  <ListOptionsMenu
                    placement="header"
                    columnOptions={columnOptions}
                    hiddenCount={Object.values(pickerHidden ?? {}).filter(Boolean).length}
                    columnsOpen={colsOpen}
                    onColumnsOpenChange={setColsOpen}
                    density={density}
                    onDensityChange={setDensity}
                    menuItems={listMenuItems}
                  />
                )}
                {trashButton ? (
                  <Button
                    variant="default"
                    leftSection={<IconTrash size={18} />}
                    onClick={() => showTrash(true)}
                  >
                    {t("list.trash")}
                  </Button>
                ) : null}
              </>
            ) : null}
            {pageActions.map((a) => {
              const Icon = a.icon;
              return (
                <Button
                  key={a.id}
                  variant={a.primary ? "filled" : "default"}
                  leftSection={Icon ? <Icon size={20} stroke={1.6} /> : undefined}
                  onClick={() => void runPage(a)}
                >
                  {t(a.label as MessageKey)}
                </Button>
              );
            })}
            {/* No Export CSV here: this one only ever raised a toast, and the
                export that does the work sits in the toolbar's own menu beside
                the other things done TO the list rather than to a record. */}
            {/* The contextual action follows the view: creating a record from a
                trash screen means nothing, and the two whole-trash actions have
                nowhere else to live — they act on the list being shown, not on
                any selection in it. */}
            {trashView ? (
              <>
                <Gate permission={permissionFor(live.descriptor, "restore")}>
                  <Button
                    variant="default"
                    color="teal"
                    leftSection={<IconArrowBackUp size={16} />}
                    loading={actions.pending.restoreAll}
                    onClick={actions.confirmRestoreAll}
                  >
                    {t("list.restoreAll")}
                  </Button>
                </Gate>
                {/* Neutral, like every action that destroys: the red is kept for
                    the confirm that follows, where the decision is taken. */}
                <Gate permission={permissionFor(live.descriptor, "purge")}>
                  <Button
                    variant="default"
                    leftSection={<IconTrashX size={16} />}
                    loading={actions.pending.emptyTrash}
                    onClick={actions.confirmEmptyTrash}
                  >
                    {t("list.emptyTrash")}
                  </Button>
                </Gate>
              </>
            ) : ordering ? (
              <Button onClick={() => setOrdering(false)}>{t("list.reorder.done")}</Button>
            ) : (generic || editor?.create) && mayCreate ? (
              <Button
                variant={scopeShown?.next ? "default" : "filled"}
                leftSection={headerMenu ? <IconPlus size={18} /> : undefined}
                onClick={openCreate}
              >
                {createLabel}
              </Button>
            ) : null}
            {canReorder && !trashView && !ordering ? (
              <Gate permission={permissionFor(live.descriptor, "update")}>
                <Button
                  variant="default"
                  leftSection={<IconArrowsSort size={16} />}
                  onClick={() => setOrdering(true)}
                >
                  {t("list.reorder.start")}
                </Button>
              </Gate>
            ) : null}
            {scopeShown?.next && tabOfState(scopeShown.next.state.value) ? (
              // The move waiting on the most-advanced work, as the way into it:
              // it opens the tab holding those rows, each offering the move.
              <Button
                onClick={() => {
                  const to = scopeShown.next && tabOfState(scopeShown.next.state.value);
                  if (to) setTab(to);
                }}
              >
                {t("list.nextMove", {
                  count: scopeShown.next.state.count,
                  action: midSentence(scopeShown.next.action),
                })}
              </Button>
            ) : null}
            {trashView && !headerMenu ? (
              <>
                {/* The way into the trash is in the ⋮ menu; the way back out is
                    in plain sight, or a trash screen reads as a dead end. It is
                    labelled by where it goes, and the icon follows the word. */}
                <Divider orientation="vertical" style={{ alignSelf: "stretch" }} />
                <Button
                  variant="default"
                  leftSection={<IconList size={16} />}
                  onClick={() => showTrash(false)}
                >
                  {t("list.records")}
                </Button>
              </>
            ) : null}
          </>
        }
      />

      {ordering ? <ReorderView descriptor={live.descriptor} /> : null}
      {/* Kept mounted while the records are being ordered, so the list returns as it was left. */}
      <Stack gap={12} ref={listRef} style={ordering ? { display: "none" } : undefined}>
        {/* Where the list stands, as one figure: its states in the order a
            record moves, each a share of the bar. */}
        {scopeShown && scopeShown.total > 0 && resource.statuses.length > 1 ? (
          <WhereTheyStand
            scope={scopeShown}
            noun={resource.noun}
            moves={Boolean(live.descriptor.lifecycle)}
          />
        ) : null}
        {/* The resource's own calm line over the list (a suggestion its rows lead to). */}
        {Notice && !trashView ? <Notice /> : null}
        {/* The tabs: each a named filter, counted within the search and the
            other filters, in a fixed order. Saved views sit beside. */}
        {!trashView ? (
          <ListTabs
            label={t("list.tabs.label", { plural: midSentence(resource.plural) })}
            value={tabId}
            onChange={setTab}
            items={visibleTabs(tabs, tabCounts.data, tabId).map((tab) => ({
              id: tab.id,
              label: tabLabel(tab),
              // "All" carries no number; the footer says how many rows the list holds.
              count: tab.where?.length ? tabCounts.data?.[tab.id] : undefined,
              attention: tab.attention,
            }))}
          />
        ) : null}
        {savedViews.length ? (
          <Group gap={8} wrap="wrap">
            {savedViews.map((v) => (
              <Chip
                key={v.name}
                dashed
                onClick={() => {
                  setTab(v.tab);
                  setQuery(v.query);
                }}
                count="saved"
              >
                {v.name}
              </Chip>
            ))}
          </Group>
        ) : null}

        {headerMenu && trashView ? (
          <Group gap={10} wrap="nowrap" className="bb-trash-notice" data-trash-notice>
            <IconAlertTriangle size={20} stroke={1.5} style={{ flex: "none" }} />
            <Text fz={14}>{t("list.trash.notice")}</Text>
          </Group>
        ) : null}
        <ListCard
          compact={compact}
          // A failed read is reported where the list would be, alone: a table or an
          // empty state under it would read as "none exist", the opposite of what happened.
          failure={
            error ? (
              <LoadError
                error={error}
                what={midSentence(resource.plural)}
                onRetry={() => refetch()}
              />
            ) : undefined
          }
          // The named filters, the first few in the toolbar and the rest behind
          // "More filters"; on a phone both they and the sort open in a sheet.
          filters={
            namedFilters.length && !(headerMenu && trashView) ? (
              <>
                {namedFilters.slice(0, toolbarFilters).map((f) => (
                  <ToolbarFilter
                    key={f.def.field}
                    look={controlsLook}
                    filter={f}
                    resource={live.descriptor.name}
                    value={named[f.def.field]}
                    onChange={(next) => setFilter(f.def.field, next)}
                  />
                ))}
                {iconControls ? null : (
                  <MoreFilters
                    filters={namedFilters.slice(toolbarFilters)}
                    resource={live.descriptor.name}
                    values={named}
                    onChange={setFilter}
                  />
                )}
              </>
            ) : undefined
          }
          sort={
            headerMenu && trashView ? undefined : iconControls ? (
              <>
                <FilterBuilder
                  filters={namedFilters}
                  resource={live.descriptor.name}
                  values={named}
                  onChange={setFilter}
                  onClearAll={() => {
                    setNamed({});
                    pager.reset();
                  }}
                />
                <SortIconMenu
                  label={sortLabel}
                  options={sortItems}
                  current={activeSort?.id}
                  onPick={pickSort}
                  changed={sortChanged}
                />
              </>
            ) : (
              <SortControl
                label={sortLabel}
                options={sortItems}
                current={activeSort?.id}
                onPick={pickSort}
                look={controlsLook}
              />
            )
          }
          phoneBar={
            <>
              {sortItems.length ? (
                // Only the word: the order in force is ticked inside the sheet, and a long
                // one ("Sort: Newest edit…") would be cut off on a narrow button.
                <PhoneBarButton icon="sort" onClick={() => setSheet("sort")}>
                  {t("list.sort.short")}
                </PhoneBarButton>
              ) : null}
              {namedFilters.length ? (
                <PhoneBarButton
                  icon="filter"
                  active={namedOn > 0}
                  onClick={() => setSheet("filter")}
                >
                  {namedOn ? t("list.filter.buttonCount", { count: namedOn }) : t("common.filter")}
                </PhoneBarButton>
              ) : null}
            </>
          }
          // What is narrowing the list, one chip each, and how many rows that leaves.
          below={
            chips.length ? (
              <FilterChips
                chips={chips}
                onClearAll={clearChips}
                results={error ? undefined : (counted?.total ?? total)}
              />
            ) : undefined
          }
          // How the rows are drawn sits with the other list controls, so a long
          // run of status tabs never pushes it onto a row of its own. A switch
          // with one way to look is a control that does nothing.
          viewSwitch={
            modes.length > 1 ? (
              <Segmented
                size="sm"
                value={shownMode}
                onChange={setMode}
                options={modes}
                labelOf={(m) => t(`list.view.${m}` as const)}
              />
            ) : undefined
          }
          // The condition this screen was opened on, said out loud. A list that
          // silently shows a subset is a list somebody will read a total off and
          // be wrong about.
          banner={
            linkedOn ? (
              <>
                <Text fz={12.5} c="var(--bb-dim)">
                  {t("list.linked.opened")}
                </Text>
                {linked.map((f) => (
                  <LinkedFilter
                    key={`${f.field}[${f.op}]`}
                    descriptor={live.descriptor}
                    filter={f}
                  />
                ))}
                <InlineLink onClick={() => setLinkedOff(true)}>
                  {t("list.linked.showAll")}
                </InlineLink>
              </>
            ) : undefined
          }
          // A resource whose service has no search (`search: false`) draws no box and answers no "/" key.
          search={searchable ? query : undefined}
          onSearch={
            searchable
              ? (v) => {
                  setQuery(v);
                  pager.reset();
                }
              : undefined
          }
          searchPlaceholder={
            resource.search ??
            t("list.search.placeholder", { plural: midSentence(resource.plural) })
          }
          // Re-reads the list as it stands — same search, filters, sort and page —
          // and doubles as the fetch indicator, which is why nothing else spins.
          onReload={look.reload ? refetch : undefined}
          reloading={isFetching}
          // The condition builder keeps a control of its own, where a product
          // turns it on; its count counts every kind of condition.
          filterCount={activeFilters}
          filterPanel={
            advanced ? (
              <>
                <Eyebrow>{t("list.filter.panel")}</Eyebrow>

                <Stack gap={8}>
                  {conditions.map((c, i) => (
                    <Group gap={8} wrap="wrap" key={c.id} align="center">
                      <Box
                        component="button"
                        type="button"
                        onClick={() => setJoin(join === "AND" ? "OR" : "AND")}
                        style={{
                          width: 58,
                          flex: "none",
                          fontSize: 12,
                          color: "var(--bb-dim)",
                          cursor: i === 0 ? "default" : "pointer",
                          fontFamily: "var(--bb-mono)",
                          background: "none",
                          border: "none",
                          textAlign: "left",
                        }}
                        disabled={i === 0}
                      >
                        {i === 0
                          ? t("list.filter.where")
                          : join === "AND"
                            ? t("list.filter.and")
                            : t("list.filter.or")}
                      </Box>
                      <NativeSelect
                        aria-label={t("list.filter.field")}
                        value={c.field}
                        onChange={(e) => {
                          const value = e.currentTarget.value;
                          setConditions((prev) =>
                            prev.map((x) => (x.id === c.id ? { ...x, field: value } : x)),
                          );
                        }}
                        data={fieldOptions.map((f) => ({ value: f.key, label: f.label }))}
                        size="xs"
                        styles={{ input: { height: 32, fontSize: 13 } }}
                      />
                      <NativeSelect
                        aria-label={t("list.filter.operator")}
                        value={c.op}
                        onChange={(e) => {
                          const value = e.currentTarget.value;
                          setConditions((prev) =>
                            prev.map((x) => (x.id === c.id ? { ...x, op: value } : x)),
                          );
                        }}
                        data={OPERATORS.map((op) => ({ value: op, label: opLabel(t, op) }))}
                        size="xs"
                        styles={{ input: { height: 32, fontSize: 13 } }}
                      />
                      {!VALUELESS.has(c.op) ? (
                        <TextInput
                          aria-label={t("list.filter.value")}
                          value={c.value}
                          onChange={(e) => {
                            const value = e.currentTarget.value;
                            setConditions((prev) =>
                              prev.map((x) => (x.id === c.id ? { ...x, value } : x)),
                            );
                          }}
                          placeholder={t("list.filter.valuePlaceholder")}
                          styles={{
                            input: { height: 32, fontSize: 13 },
                            root: { flex: 1, minWidth: 120 },
                          }}
                        />
                      ) : null}
                      <Box
                        component="button"
                        type="button"
                        aria-label={t("list.filter.remove")}
                        onClick={() => setConditions((prev) => prev.filter((x) => x.id !== c.id))}
                        style={{
                          cursor: "pointer",
                          color: "var(--bb-faint)",
                          padding: "0 4px",
                          background: "none",
                          border: "none",
                          fontSize: 16,
                        }}
                      >
                        ×
                      </Box>
                    </Group>
                  ))}

                  <Group gap={12} wrap="wrap" align="center">
                    <Button
                      variant="light"
                      size="compact-sm"
                      leftSection={<IconPlus size={14} stroke={2} />}
                      onClick={() =>
                        setConditions((prev) => [
                          ...prev,
                          { id: ++condSeq, field: "name", op: "contains", value: "" },
                        ])
                      }
                    >
                      {t("list.filter.add")}
                    </Button>
                    {conditions.length > 1 ? (
                      <Button
                        variant="subtle"
                        color="gray"
                        size="compact-sm"
                        fw={400}
                        onClick={() => setJoin(join === "AND" ? "OR" : "AND")}
                      >
                        {join === "AND" ? t("list.filter.matchAll") : t("list.filter.matchAny")}
                      </Button>
                    ) : null}
                    {/* A saved view lives in this screen's state only — nothing
                      stores or shares it yet — so it is offered where drafts are. */}
                    {SHOW_DRAFTS ? (
                      <InlineLink
                        onClick={() => {
                          setSavedViews((prev) => [
                            ...prev,
                            {
                              name: t("list.filter.viewName", { count: prev.length + 1 }),
                              tab: tabId,
                              query,
                            },
                          ]);
                          toast(t("list.filter.viewSaved"));
                        }}
                      >
                        {t("list.filter.saveView")}
                      </InlineLink>
                    ) : null}
                    <Button
                      variant="subtle"
                      color="gray"
                      size="compact-sm"
                      fw={400}
                      onClick={clearFilters}
                    >
                      {t("list.filter.clearAll")}
                    </Button>
                  </Group>
                </Stack>
              </>
            ) : undefined
          }
          columnOptions={columnOptions}
          // The picker shows what the table hid to fit as unticked; ticking one brings it back for good,
          // even when the table must then scroll.
          hidden={pickerHidden}
          onHiddenChange={onPickerChange}
          onColumnsReset={columnsChanged ? resetColumns : undefined}
          columnsNote={
            fitHidden.length
              ? t("table.columns.fitNote")
              : emptyHidden.length
                ? t("table.columns.emptyNote")
                : undefined
          }
          columnsOpen={colsOpen}
          onColumnsOpenChange={setColsOpen}
          density={density}
          onDensityChange={setDensity}
          menuItems={listMenuItems}
          // Drawn beside the create button instead, where the product puts the list's options there.
          menuInToolbar={!headerMenu || iconControls}
          fillSearch={look.search === "fill"}
        >
          {/* Modes */}
          {shownMode === "Table" ? (
            // No padding: the table is part of this card rather than something
            // resting inside it, so its header row lines up with the toolbar
            // above it and its rows run to the card's edges. The inset used to
            // leave a strip of card down each side and a second rule under the
            // toolbar, from the table's own frame.
            <Box>
              {showExport ? (
                <ExportDialog
                  descriptor={live.descriptor}
                  opened={transfer === "export"}
                  onClose={() => setTransfer(null)}
                  search={search}
                  filters={filters}
                  sort={sort}
                  filteredTotal={total}
                  selectedIds={selectedIds}
                />
              ) : null}
              {showImport ? (
                <ImportDialog
                  descriptor={live.descriptor}
                  opened={transfer === "import"}
                  onClose={() => setTransfer(null)}
                />
              ) : null}
              {canBatch && !trashView && OwnBulkEdit ? (
                <OwnBulkEdit
                  descriptor={live.descriptor}
                  rows={selectedRows}
                  opened={bulkEditOpen}
                  onClose={() => setBulkEditOpen(false)}
                  onApplied={() => {
                    clearSelection();
                    void qc.invalidateQueries({ queryKey: crudKeys(live.descriptor.name).all });
                  }}
                />
              ) : null}
              {canBatch && !trashView && !OwnBulkEdit && (
                <BulkEditModal
                  descriptor={live.descriptor}
                  ids={selectedIds}
                  opened={bulkEditOpen}
                  onClose={() => setBulkEditOpen(false)}
                  onApplied={clearSelection}
                  titleOf={(id) =>
                    rows.find((r) => String(r.id) === id)?.name || t("list.bulk.otherPage")
                  }
                />
              )}
              <CellEditSheet
                descriptor={live.descriptor}
                row={sheetRow?.raw ?? null}
                rowId={sheetRow?.id ?? ""}
                name={sheetRow?.name ?? ""}
                fields={sheetRow?.raw ? sheetFieldsOf(sheetRow.raw) : sheetFields}
                nested={
                  nested && nestedEditColumns.length && sheetRow?.raw
                    ? {
                        children: childrenOf(sheetRow.raw).map(withFacts),
                        columns: nestedEditColumns,
                        key: nested.key,
                        title: nested.title,
                      }
                    : undefined
                }
                onClose={() => setSheetRowId(null)}
              />
              <DataTable<SeedRecord>
                data={paged}
                columns={columns}
                totalRows={total}
                pagination={{ pageIndex: pager.state.index, pageSize: pager.state.pageSize }}
                onPaginationChange={onPaginationChange}
                pager={({ compact }) =>
                  look.pagination === "numbered" ? (
                    <NumberedPager
                      pager={pager}
                      busy={isFetching}
                      compact={compact}
                      noun={midSentence(resource.plural)}
                    />
                  ) : (
                    <RecordPager pager={pager} busy={isFetching} compact={compact} />
                  )
                }
                pageInfo={{ hasPrev: pager.canPrev, hasNext: pager.canNext }}
                sorting={sorting}
                onSortingChange={setSorting}
                // Without these the header menu hides its filter editor
                // entirely — `getCanFilter()` is false when the table has no
                // filter state to write into.
                columnFilters={columnFilters}
                onColumnFiltersChange={setColumnFilters}
                // A re-read of the rows on screen (after a cell is saved) keeps them in place; only a new view
                // (another page, search or filter) waits on its rows.
                isLoading={isFetching && (isPlaceholderData || paged.length === 0)}
                getRowId={(r) => r.id}
                nestedRows={nestedRows}
                rowEdit={rowEdit}
                onRowClick={(r) => openScreen(r.id)}
                isRowActive={(r) => r.id === previewId}
                enableRowSelection={selectable}
                rowSelection={selection}
                onRowSelectionChange={setSelection}
                selectMode={selecting}
                onSelectModeChange={setSelecting}
                columnVisibility={columnVisibility}
                onColumnVisibilityChange={onColumnVisibilityChange}
                fit
                shownColumns={shownCols}
                phoneAside={startsHidden}
                phoneAsked={askedCols}
                onFitHiddenChange={setFitHidden}
                hideEmptyColumns
                onEmptyHiddenChange={setEmptyHidden}
                onShowColumns={() => setColsOpen(true)}
                exportName={resourceId}
                density={density}
                onDensityChange={setDensity}
                // One options menu per screen, and this screen's is up in the
                // toolbar where the search is.
                withOptionsMenu={false}
                flush
                emptyMessage={
                  offlineNoData
                    ? unavailableOffline(resource.plural).sentence
                    : trashView
                      ? t("list.empty.trash")
                      : (emptied?.sentence ??
                        t("list.empty.none", { plural: midSentence(resource.plural) }))
                }
                // A list that holds nothing at all says what it is for, with the way to make its first record.
                emptyHint={
                  bareEmpty && live.descriptor.emptyHint
                    ? t(live.descriptor.emptyHint as MessageKey)
                    : undefined
                }
                emptyAction={
                  emptied && !trashView ? (
                    <Button size="xs" variant="default" onClick={clearFilters}>
                      {emptied.clear}
                    </Button>
                  ) : bareEmpty && (generic || editor?.create) && mayCreate ? (
                    <Button h={36} onClick={openCreate}>
                      {createLabel}
                    </Button>
                  ) : undefined
                }
              />
              {/* The bar is pinned over the page rather than drawn in the table,
                  so it is a sibling here. Routing it through `toolbarActions`
                  would open the toolbar band on every selection and leave it
                  empty, since the bar itself no longer sits in the flow. */}
              <ListSelectionBar
                count={selectedIds.length}
                selecting={selecting && compact}
                trash={trashView}
                canBatch={canBatch}
                permissions={live.descriptor.permissions}
                deletes={live.descriptor.deletes}
                edits={live.descriptor.edits}
                pending={actions.pending}
                onClear={clearSelection}
                onBulkEdit={() => setBulkEditOpen(true)}
                onBulkDelete={actions.confirmBulkDelete}
                onBulkRestore={actions.bulkRestore}
                onBulkPermanentDelete={actions.confirmBulkPermanentDelete}
                bulkActions={barMoves}
                onBulkAction={(action) => setBulkMove({ action, rows: selectedRows })}
                paused={bulkMove !== null || bulkEditOpen}
              />
              {OwnMove ? (
                <OwnMove
                  descriptor={live.descriptor}
                  action={bulkMove?.action as BulkAction}
                  rows={ownMoveRows}
                  opened={bulkMove !== null}
                  onClose={() => setBulkMove(null)}
                  onDone={() => {
                    clearSelection();
                    void qc.invalidateQueries({ queryKey: crudKeys(live.descriptor.name).all });
                  }}
                />
              ) : (
                <BulkActionDialog
                  descriptor={live.descriptor}
                  action={bulkMove?.action ?? null}
                  rows={bulkMove?.rows ?? []}
                  onClose={() => setBulkMove(null)}
                  onDone={clearSelection}
                />
              )}
            </Box>
          ) : null}

          {shownMode === "Tree" && treeField && !emptyTree ? (
            <Box p="10px 12px 14px">
              <ListTree
                live={live}
                parentField={treeField}
                currentId={previewId ?? undefined}
                onOpen={openScreen}
                // The search box narrows the tree too: matches in their places, the rows above them kept.
                search={search}
                // The row's ⋮ menu: the table row's own (View, Edit, the resource's moves that ask to be in it,
                // Duplicate, Delete) and "Add child", which opens the create form with this row as the parent.
                menu={(row) => {
                  const raw = row.raw as (Record<string, unknown> & { id: string }) | undefined;
                  if (!raw) return null;
                  const childLabel = live.descriptor.addChildLabel
                    ? t(live.descriptor.addChildLabel as MessageKey)
                    : undefined;
                  // A screen of the resource's own for creating cannot be told the parent, so it offers none.
                  const addChild =
                    generic && !editor?.create && mayCreate
                      ? (r: SeedRecord) =>
                          dialogForm
                            ? setFormDialog({ id: null, initial: { [treeField]: r.id } })
                            : go(paths.createUnder(appId, resourceId, r.id))
                      : undefined;
                  const rowMenu = (
                    extra?: readonly { id: string; label: string; start: () => void }[],
                  ) => (
                    <RowActionsMenu
                      row={row}
                      permissions={live.descriptor.permissions}
                      creates={live.descriptor.creates}
                      deletes={live.descriptor.deletes}
                      edits={live.descriptor.edits}
                      extra={extra}
                      handlers={{
                        onView: (r) => go(paths.record(appId, resourceId, r.id)),
                        ...(generic
                          ? {
                              onEdit: (r: SeedRecord) =>
                                editor?.edit
                                  ? go(editor.edit(r.id))
                                  : go(paths.record(appId, resourceId, r.id)),
                              onDuplicate: (r: SeedRecord) =>
                                go(paths.duplicate(appId, resourceId, r.id)),
                              onDelete: (r: SeedRecord) => actionsRef.current.confirmDelete(r),
                              onAddChild: addChild,
                              addChildLabel: childLabel,
                            }
                          : {}),
                        ...(!generic && editor?.edit
                          ? { onEdit: (r: SeedRecord) => go(editor.edit?.(r.id) ?? "") }
                          : {}),
                      }}
                    />
                  );
                  return menuActions ? (
                    <RecordActions
                      descriptor={live.descriptor}
                      row={raw}
                      identity={{ name: row.name }}
                      menu={rowMenu}
                    />
                  ) : (
                    rowMenu()
                  );
                }}
                // The same next move a table row offers (a category's Move), at the row's end.
                trailing={
                  listActions(live.descriptor.actions).length
                    ? (row) =>
                        row.raw ? (
                          <RecordActions
                            descriptor={live.descriptor}
                            row={row.raw as Record<string, unknown> & { id: string }}
                            identity={{ name: row.name }}
                            compact
                          />
                        ) : null
                    : undefined
                }
              />
            </Box>
          ) : null}

          {shownMode === "Board" ? (
            <BoardView
              rows={filtered}
              statuses={resource.statuses}
              title={resource.plural}
              onOpen={openScreen}
              toneOfStatus={(word) => toneOf(live.statusValues[word] ?? word, live.descriptor.name)}
            />
          ) : null}

          {shownMode === "Calendar" ? (
            <CalendarView
              rows={filtered}
              onOpen={openScreen}
              toneOfRow={(r) => stateTone(r, live.plan.status, live.descriptor.name)}
            />
          ) : null}

          {shownMode === "Timeline" ? (
            <TimelineView
              rows={filtered}
              onOpen={openScreen}
              toneOfRow={(r) => stateTone(r, live.plan.status, live.descriptor.name)}
            />
          ) : null}

          {shownMode !== "Table" && (shownMode !== "Tree" || emptyTree) && filtered.length === 0 ? (
            <EmptyState
              title={
                offlineNoData
                  ? unavailableOffline(resource.plural).sentence
                  : (emptied?.sentence ??
                    t("list.empty.none", { plural: midSentence(resource.plural) }))
              }
              body={
                offlineNoData
                  ? unavailableOffline(resource.plural).body
                  : emptied
                    ? t("list.empty.clearBody")
                    : t(
                        bareEmpty && live.descriptor.emptyHint
                          ? (live.descriptor.emptyHint as MessageKey)
                          : "list.empty.createBody",
                      )
              }
              actions={
                <>
                  {emptied ? (
                    <Button variant="default" h={36} onClick={clearFilters}>
                      {emptied.clear}
                    </Button>
                  ) : null}
                  {(generic || editor?.create) && mayCreate ? (
                    <Button h={36} onClick={openCreate}>
                      {createLabel}
                    </Button>
                  ) : null}
                </>
              }
            />
          ) : null}
        </ListCard>

        {dialogForm ? (
          <RecordFormDialog
            resource={live.descriptor}
            id={formDialog?.id}
            opened={formDialog !== null}
            initial={formDialog?.initial}
            onClose={() => setFormDialog(null)}
          />
        ) : null}

        {/* A phone's sort and filters, each in a sheet from the bottom. */}
        <ListSheet
          opened={sheet === "sort"}
          onClose={() => setSheet(null)}
          title={t("list.sort.title")}
        >
          <SortChoices
            options={sortItems}
            current={activeSort?.id}
            onPick={(sort) => {
              pickSort(sort);
              setSheet(null);
            }}
            as="sheet"
          />
        </ListSheet>
        <ListSheet
          opened={sheet === "filter"}
          onClose={() => setSheet(null)}
          title={t("common.filters")}
          footer={
            <>
              <Button variant="subtle" color="gray" h={44} onClick={clearChips}>
                {t("list.filter.clearAll")}
              </Button>
              <Button h={44} onClick={() => setSheet(null)}>
                {t("list.filters.show")}
              </Button>
            </>
          }
        >
          {namedFilters.map((f) => (
            <Stack key={f.def.field} gap={8}>
              <Text fz={13} fw={600}>
                {f.label}
              </Text>
              <FilterField
                def={f.def}
                resource={live.descriptor.name}
                value={named[f.def.field]}
                onChange={(next) => setFilter(f.def.field, next)}
              />
            </Stack>
          ))}
        </ListSheet>
      </Stack>
    </>
  );
}

/**
 * Kanban read: one column per status.
 *
 * The columns are worked out from the rows as well as from the schema, because
 * the schema alone cannot fill a board. Two things went wrong when it was the
 * only source:
 *
 * A resource with no status enum — which is most lookup tables, provinces and
 * currencies among them — reported no statuses at all, so the board drew no
 * columns and therefore no cards. The whole view came up blank on a list of
 * thirty-eight records, and not even the empty state appeared, since the list
 * was not empty. Nothing to group by is not the same as nothing to show, so the
 * board falls back to a single column holding every record.
 *
 * And a card only appeared in a column whose title matched its status exactly,
 * so any row carrying a value the enum does not list was dropped without trace
 * — a record present in every other view and missing here, with nothing to say
 * why. Whatever the columns are, any value the rows actually carry gets one.
 */
function BoardView({
  rows,
  statuses,
  title,
  onOpen,
  toneOfStatus,
}: {
  rows: SeedRecord[];
  statuses: string[];
  /** Names the single column when the resource has no status to group by. */
  title: string;
  onOpen: (id: string) => void;
  /** The tone of a column's state, read by the stored value behind the word the column is headed with. */
  toneOfStatus: (word: string) => Tone;
}) {
  const t = useT();
  // Declared statuses first, in the schema's order, then any value the rows
  // hold that the schema never mentioned — so a column is never a surprise and
  // a record is never invisible.
  const extras = [...new Set(rows.map((r) => r.status))].filter((s) => !statuses.includes(s));
  const columns = statuses.length > 0 ? [...statuses, ...extras] : null;

  return (
    <Box style={{ overflowX: "auto", padding: "16px 18px" }}>
      <Group gap={12} align="flex-start" wrap="nowrap">
        {(columns ?? [title]).map((status) => {
          const cards = columns ? rows.filter((r) => r.status === status) : rows;
          return (
            <Box
              key={status}
              component="section"
              // Named, so the column a card sits in is announced with it rather
              // than being a visual grouping only.
              aria-label={status}
              style={{
                width: columns ? 250 : "100%",
                flex: "none",
                background: "var(--bb-surface-alt)",
                border: "1px solid var(--bb-rule)",
                borderRadius: 14,
                padding: 12,
              }}
            >
              <Group gap={8} p="2px 4px 12px" wrap="nowrap">
                <Dot color={TONE_VARS[toneOfStatus(status)].fg} size={7} />
                <Text fz={13} fw={600} style={{ flex: 1 }}>
                  {status}
                </Text>
                <Text ff="var(--bb-mono)" fz={11} c="var(--bb-faint)">
                  {cards.length}
                </Text>
              </Group>
              {cards.map((c) => (
                <Box
                  key={c.id}
                  className="bb-hover-tile"
                  onClick={() => onOpen(c.id)}
                  style={{
                    background: "var(--bb-surface)",
                    border: "1px solid var(--bb-border)",
                    borderRadius: 11,
                    padding: 12,
                    marginBottom: 8,
                    cursor: "pointer",
                    transition: "border-color 0.12s",
                  }}
                >
                  <Text fz={13} fw={500} truncate>
                    {c.name}
                  </Text>
                  <Text fz={12} c="var(--bb-dim)" mt={2} truncate>
                    {c.sub}
                  </Text>
                </Box>
              ))}
              {cards.length === 0 ? (
                <Text fz={12} c="var(--bb-faint)" p="8px 4px">
                  {t("list.board.nothing")}
                </Text>
              ) : null}
            </Box>
          );
        })}
      </Group>
    </Box>
  );
}

/** Monday to Sunday, short, in the interface's language: 2 Aug 2027 is a Monday. */
function weekDays(locale: string): string[] {
  const f = new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" });
  return Array.from({ length: 7 }, (_, i) => f.format(Date.UTC(2027, 7, 2 + i)).toUpperCase());
}

/**
 * Calendar read for August 2026 — the month the fixtures live in. Records are
 * placed on the day parsed out of their `updated` stamp.
 */
function CalendarView({
  rows,
  onOpen,
  toneOfRow,
}: {
  rows: SeedRecord[];
  onOpen: (id: string) => void;
  /** The tone of a row's state, read by its stored value. */
  toneOfRow: (row: SeedRecord) => Tone;
}) {
  const t = useT();
  const locale = useLocale();
  // 1 Aug 2026 is a Saturday, so the grid starts with five blank leading cells.
  const LEAD = 5;
  const DAYS = 31;

  const byDay = new Map<number, SeedRecord[]>();
  for (const r of rows) {
    const day = Number(r.updated.slice(0, 2));
    if (!Number.isFinite(day) || day < 1 || day > DAYS) continue;
    const list = byDay.get(day) ?? [];
    list.push(r);
    byDay.set(day, list);
  }

  const cells = Array.from({ length: LEAD + DAYS }, (_, i) => (i < LEAD ? null : i - LEAD + 1));

  return (
    <Box p="16px 18px">
      <Group justify="space-between" mb={12}>
        <Text fz={14} fw={600}>
          {t("list.calendar.month")}
        </Text>
        <Text fz={12} c="var(--bb-dim)">
          {t("list.calendar.caption")}
        </Text>
      </Group>
      <Box
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(7, minmax(0,1fr))",
          gap: 6,
          marginBottom: 6,
        }}
      >
        {weekDays(locale).map((d) => (
          <Text key={d} ff="var(--bb-mono)" fz={10} c="var(--bb-faint)" px={4}>
            {d}
          </Text>
        ))}
      </Box>
      <Box style={{ display: "grid", gridTemplateColumns: "repeat(7, minmax(0,1fr))", gap: 6 }}>
        {cells.map((day, i) => (
          <Box
            key={day ?? `lead-${i}`}
            style={{
              minHeight: 78,
              border: "1px solid var(--bb-rule-soft)",
              borderRadius: 10,
              padding: 7,
              background: day ? "var(--bb-surface)" : "var(--bb-surface-alt)",
            }}
          >
            {day ? (
              <>
                <Text ff="var(--bb-mono)" fz={10.5} c="var(--bb-faint)">
                  {day}
                </Text>
                {(byDay.get(day) ?? []).map((r) => {
                  const tone = TONE_VARS[toneOfRow(r)];
                  return (
                    <Box
                      key={r.id}
                      onClick={() => onOpen(r.id)}
                      title={`${r.name} · ${r.status}`}
                      style={{
                        marginTop: 5,
                        padding: "3px 7px",
                        borderRadius: 6,
                        background: tone.bg,
                        color: tone.fg,
                        fontSize: 11,
                        cursor: "pointer",
                        whiteSpace: "nowrap",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                      }}
                    >
                      {r.name}
                    </Box>
                  );
                })}
              </>
            ) : null}
          </Box>
        ))}
      </Box>
    </Box>
  );
}

/** August to November, short, in the interface's language. */
function timelineMonths(locale: string): string[] {
  const f = new Intl.DateTimeFormat(locale, { month: "short", timeZone: "UTC" });
  return [7, 8, 9, 10].map((m) => f.format(Date.UTC(2026, m, 1)).toUpperCase());
}

/**
 * Timeline read: a bar per record, staggered across the four-month window so the
 * relative spread is visible. Position comes from the record's own day-of-month.
 */
function TimelineView({
  rows,
  onOpen,
  toneOfRow,
}: {
  rows: SeedRecord[];
  onOpen: (id: string) => void;
  /** The tone of a row's state, read by its stored value. */
  toneOfRow: (row: SeedRecord) => Tone;
}) {
  const locale = useLocale();
  return (
    <Box p="16px 18px">
      <Group gap={12} pl={200} mb={8}>
        {timelineMonths(locale).map((m) => (
          <Text key={m} ff="var(--bb-mono)" fz={10} c="var(--bb-faint)" style={{ flex: 1 }}>
            {m}
          </Text>
        ))}
      </Group>
      {rows.map((r, i) => {
        const tone = TONE_VARS[toneOfRow(r)];
        const day = Number(r.updated.slice(0, 2));
        // Spread across the window: the day sets the offset, the index nudges
        // each row so identical dates don't stack into one vertical line.
        const left = Math.min(78, ((Number.isFinite(day) ? day : 1) / 31) * 55 + (i % 4) * 5);
        const width = 18 + ((i * 7) % 22);
        return (
          <Group
            key={r.id}
            gap={12}
            align="center"
            wrap="nowrap"
            py={7}
            style={{ borderTop: i === 0 ? undefined : "1px solid var(--bb-rule-faint)" }}
          >
            <Box style={{ width: 188, flex: "none", minWidth: 0 }}>
              <Text fz={13} fw={500} truncate>
                {r.name}
              </Text>
              <Text fz={11.5} c="var(--bb-dim)" truncate>
                {r.sub}
              </Text>
            </Box>
            <Box
              style={{
                flex: 1,
                position: "relative",
                height: 26,
                background:
                  "repeating-linear-gradient(90deg, var(--bb-surface-alt) 0 1px, transparent 1px 25%)",
                borderRadius: 6,
              }}
            >
              <Box
                onClick={() => onOpen(r.id)}
                style={{
                  position: "absolute",
                  top: 3,
                  left: `${left}%`,
                  width: `${width}%`,
                  height: 20,
                  borderRadius: 6,
                  background: tone.bg,
                  color: tone.fg,
                  fontSize: 11,
                  display: "flex",
                  alignItems: "center",
                  padding: "0 8px",
                  cursor: "pointer",
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                }}
              >
                {r.status}
              </Box>
            </Box>
          </Group>
        );
      })}
    </Box>
  );
}

/** Every record of a tree-shaped resource under its parent, the one previewed marked. */
function ListTree({
  live,
  parentField,
  currentId,
  onOpen,
  trailing,
  menu,
  search,
}: {
  live: LiveResource;
  parentField: string;
  currentId?: string;
  onOpen: (id: string) => void;
  trailing?: (row: SeedRecord) => ReactNode;
  menu?: (row: SeedRecord) => ReactNode;
  search?: string;
}) {
  const t = useTreeRows(live.descriptor, parentField);
  const treeFacts = live.descriptor.treeFacts;
  const facts = useMemo(
    () =>
      treeFacts
        ? (row: SeedRecord, children: number) =>
            treeFacts((row.raw ?? {}) as Record<string, unknown>, children)
        : undefined,
    [treeFacts],
  );
  return (
    <TreeList
      nodes={t.nodes}
      rows={t.rows}
      parentOf={t.parentOf}
      currentId={currentId}
      onOpen={onOpen}
      isLoading={t.isLoading}
      capped={t.capped}
      trailing={trailing}
      menu={menu}
      facts={facts}
      // The branches a person opened stay open the next time this list's tree is drawn.
      memory={live.descriptor.name}
      search={search}
    />
  );
}

/** The heading's sentence: how many, and where work waits. */
function ScopeSentence({ scope, resource }: { scope: ListScope; resource: ResourceDef }) {
  const t = useT();
  const many = midSentence(scope.total === 1 ? resource.noun : resource.plural);
  if (scope.total === 0)
    return <>{t("list.empty.none", { plural: midSentence(resource.plural) })}</>;
  return (
    <>
      <b>{formatNumber(scope.total)}</b> {many}
      {scope.allIn && scope.total > 1
        ? t("list.scope.allIn", { state: midSentence(scope.allIn.label) })
        : null}
      {scope.allIn
        ? null
        : scope.underWay.map((st) => (
            <span key={st.value}>
              {" · "}
              <b>{formatNumber(st.count)}</b> {midSentence(st.label)}
            </span>
          ))}
      .
    </>
  );
}

const SPLIT_TONE = {
  good: "good",
  info: "accent",
  warn: "warn",
  bad: "bad",
  neutral: undefined,
  purple: "purple",
  orange: "orange",
} as const;

/** One figure for the whole list: its states as shares of a bar, named underneath. */
function WhereTheyStand({
  scope,
  noun,
  moves,
}: {
  scope: ListScope;
  noun: string;
  /** The states are a lifecycle a record moves along, not categories it is filed under. */
  moves: boolean;
}) {
  const t = useT();
  const named = scope.held.map((st) => `${formatNumber(st.count)} ${midSentence(st.label)}`);
  return (
    <FigureGrid cols={1} label={t("list.stand.label")}>
      <Figure
        icon={IconChartBar}
        label={t("list.stand.label")}
        value={formatNumber(scope.total)}
        aside={
          moves
            ? t("list.stand.order", { article: article(noun), noun: midSentence(noun) })
            : undefined
        }
      >
        <SplitBar
          label={named.join(", ")}
          total={scope.total}
          parts={scope.held.map((st) => ({
            key: st.value,
            value: st.count,
            tone: SPLIT_TONE[st.tone],
          }))}
        />
        <FigureNote>
          {[
            ...named,
            ...(scope.empty.length
              ? [
                  t("list.stand.none", {
                    states: midSentence(
                      scope.empty.join(", ").replace(/, ([^,]*)$/, ` ${t("common.or")} $1`),
                    ),
                  }),
                ]
              : []),
          ].join(" · ")}
        </FigureNote>
      </Figure>
    </FigureGrid>
  );
}

/** The marks a resource sets under a row's name on the list (`identity.marks`): nothing when it sets none. */
function NameMarks({
  marks,
  row,
}: {
  marks: ((row: Record<string, unknown>) => ReactNode) | undefined;
  row: Record<string, unknown> | undefined;
}) {
  const drawn = marks && row ? marks(row) : null;
  if (drawn === null || drawn === undefined || drawn === false) return null;
  return (
    <Group gap={4} mt={4} wrap="wrap" data-name-marks>
      {drawn}
    </Group>
  );
}

/** A child row's name: under its parent's name, with its tag and the line under it. */
function NestedName({ child, spec }: { child: NestedChild; spec: NestedRows }) {
  const tag = spec.tag?.(child);
  const sub = spec.sub?.(child);
  const hasTag = tag !== undefined && tag !== null && tag !== false && tag !== "";
  return (
    <div className="bb-nested-name">
      <IconCornerDownRight size={14} aria-hidden />
      <Box style={{ minWidth: 0 }}>
        <Text component="div" fz={13} fw={500} c="var(--bb-ink)">
          {spec.title(child)}
          {/* Words in the quiet pill; a node of the resource's own (a coloured badge) as it is. */}
          {!hasTag ? null : typeof tag === "string" || typeof tag === "number" ? (
            <span className="bb-nested-tag">{tag}</span>
          ) : (
            <span style={{ marginLeft: 6, verticalAlign: 1 }}>{tag}</span>
          )}
        </Text>
        {sub ? (
          <Text fz={12} c="var(--bb-dim)" truncate>
            {sub}
          </Text>
        ) : null}
      </Box>
    </div>
  );
}
