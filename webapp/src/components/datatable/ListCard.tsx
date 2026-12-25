import {
  ActionIcon,
  Box,
  Button,
  Checkbox,
  Group,
  Indicator,
  Menu,
  Paper,
  Stack,
  Text,
  TextInput,
  Tooltip,
} from "@mantine/core";
import { useElementSize, useMediaQuery } from "@mantine/hooks";
import {
  IconBaselineDensityMedium,
  IconBaselineDensitySmall,
  IconCheck,
  IconColumns3,
  IconDots,
  IconDotsVertical,
  IconFilter,
  IconRefresh,
  IconSearch,
} from "@tabler/icons-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { useT } from "@/lib/i18n";
import type { Density } from "./DataTableToolbar";
import c from "./listCard.module.css";

/**
 * The card every list in the product sits in — the CRUD list's own chrome,
 * lifted out so a desk screen's list and a generated list are one thing.
 *
 * Top to bottom: an optional banner (the condition a list was opened on), the
 * toolbar, the column picker and the filter panel when open, then the table
 * the caller drops in as `children` (a `DataTable` with `flush` and
 * `withOptionsMenu={false}`, since the options live here).
 *
 * The toolbar keeps one order on every screen: search holds the left edge;
 * `extra` sits right after it for a screen's own filters (a month stepper, a
 * date); then, pushed right, the screen's `actions`, and last the three
 * controls that act on the list as a whole — reload, filters, and the ⋮ menu.
 */

/** Below this width, of the screen or of the list's own column, the toolbar takes its phone shape. */
const PHONE_WIDTH = 640;

/**
 * Whether a list is narrow enough for its phone toolbar: the screen is under 640px, or the column the list
 * sits in is (a list beside an open record panel). Attach `ref` to the element whose width counts; that
 * width (0 until measured) is returned too, for what sizes itself by the list's own room.
 */
export function useCompactList<T extends HTMLElement = HTMLDivElement>() {
  const { ref, width } = useElementSize<T>();
  const phone = useMediaQuery(`(max-width: ${PHONE_WIDTH - 1}px)`) ?? false;
  return { ref, width, compact: phone || (width > 0 && width < PHONE_WIDTH) };
}

export interface ListColumnOption {
  id: string;
  label: string;
}

export function ListCard({
  search,
  onSearch,
  searchPlaceholder,
  extra,
  actions,
  viewSwitch,
  onReload,
  reloading = false,
  filterPanel,
  filterCount = 0,
  defaultFiltersOpen = false,
  columnOptions,
  hidden,
  onHiddenChange,
  onColumnsReset,
  columnsNote,
  columnsOpen,
  onColumnsOpenChange,
  density,
  onDensityChange,
  menuItems,
  banner,
  below,
  leading,
  filters,
  sort,
  phoneBar,
  compact = false,
  failure,
  fillSearch = false,
  menuInToolbar = true,
  children,
}: {
  /** Omit both to drop the search box — a list of a dozen rows needs none. */
  search?: string;
  onSearch?: (value: string) => void;
  searchPlaceholder?: string;
  /** A screen's own filters, right after the search. */
  extra?: ReactNode;
  /** A screen's own buttons, right-aligned before the list controls. */
  actions?: ReactNode;
  /** The switch between the list's views. On a phone it has a row of its own: beside `phoneBar` it cut its words. */
  viewSwitch?: ReactNode;
  onReload?: () => void;
  reloading?: boolean;
  /** What the filter button opens. Absent, there is no filter button. */
  filterPanel?: ReactNode;
  /** How many conditions are narrowing the list — shown on the filter button. */
  filterCount?: number;
  defaultFiltersOpen?: boolean;
  /** The columns the picker offers, with the hidden set it edits. */
  columnOptions?: ListColumnOption[];
  hidden?: Record<string, boolean>;
  onHiddenChange?: (next: Record<string, boolean>) => void;
  /** Puts the columns back to what the list starts with; absent while nothing was changed. */
  onColumnsReset?: () => void;
  /** A line at the top of the column picker (why some columns are unticked). */
  columnsNote?: ReactNode;
  /** Whether the column picker is open, for a screen that opens it from elsewhere; uncontrolled when absent. */
  columnsOpen?: boolean;
  onColumnsOpenChange?: (open: boolean) => void;
  density?: Density;
  onDensityChange?: (d: Density) => void;
  /** More groups for the ⋮ menu, after columns and row height. */
  menuItems?: ReactNode;
  banner?: ReactNode;
  /** A line under the toolbar while it has something to say: the filters in force. */
  below?: ReactNode;
  /** The list's own tabs, on the left of the toolbar; search and controls go right. */
  leading?: ReactNode;
  /** The named filters, right after the search (laptop). */
  filters?: ReactNode;
  /** The sort control, before the list's own buttons (laptop). */
  sort?: ReactNode;
  /** On a phone, what replaces `filters` and `sort`: one row of buttons that open bottom sheets. */
  phoneBar?: ReactNode;
  /**
   * The phone shape: the search takes the whole first row, and a second row holds `phoneBar`, the screen's
   * actions and the ⋮ menu. The key hint and reload are left off.
   */
  compact?: boolean;
  /**
   * A list that could not be read: shown alone in the card's place, under the toolbar. The card, its table
   * and its empty state are not drawn, because a list that failed is not a list with nothing in it.
   */
  failure?: ReactNode;
  /** The search box takes the toolbar's free width rather than 260px (`ListLook.search: "fill"`). */
  fillSearch?: boolean;
  /**
   * Whether the ⋮ menu is drawn at the end of the toolbar. A screen that draws the same menu elsewhere (beside its
   * create button, `ListOptionsMenu`) turns it off; the column picker still opens here.
   */
  menuInToolbar?: boolean;
  children: ReactNode;
}) {
  const tr = useT();
  // A touch screen has no "/" key to press, so the hint is not drawn there.
  const touch = useMediaQuery("(hover: none)") ?? false;
  const placeholder = searchPlaceholder ?? tr("table.searchPlaceholder");
  const [filtersOpen, setFiltersOpen] = useState(defaultFiltersOpen);
  const [ownColsOpen, setOwnColsOpen] = useState(false);
  const colsOpen = columnsOpen ?? ownColsOpen;
  const setColsOpen = (open: boolean) => {
    setOwnColsOpen(open);
    onColumnsOpenChange?.(open);
  };
  const hiddenCount = Object.values(hidden ?? {}).filter(Boolean).length;
  const hasMenu = !!columnOptions?.length || !!onDensityChange || !!menuItems;
  const band = { borderBottom: "1px solid var(--bb-rule)" };
  const panel = { ...band, background: "var(--bb-surface-alt)" };

  // "/" puts the cursor in the search, as in the tools people already use; only
  // the first list on the page answers, and never while someone is typing.
  const searchRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!onSearch) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      const first = document.querySelector("[data-list-search]");
      if (first !== searchRef.current) return;
      e.preventDefault();
      searchRef.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onSearch]);

  const searchBox = onSearch ? (
    <TextInput
      ref={searchRef}
      data-list-search
      value={search ?? ""}
      onChange={(e) => onSearch(e.currentTarget.value)}
      placeholder={placeholder}
      aria-label={placeholder}
      aria-keyshortcuts="/"
      leftSection={<IconSearch size={15} />}
      rightSection={touch || compact ? undefined : <kbd className={c.kbd}>/</kbd>}
      classNames={{ input: c.search }}
      styles={{
        root: compact
          ? { flex: "1 1 100%", minWidth: 0 }
          : fillSearch
            ? { flex: "1 1 260px", minWidth: 180 }
            : { flex: "0 1 260px", minWidth: 180, maxWidth: 260 },
      }}
    />
  ) : null;
  const reload = onReload ? (
    <Tooltip label={tr("common.reload")} withinPortal>
      <ActionIcon
        variant="transparent"
        size={34}
        radius="md"
        aria-label={tr("common.reload")}
        loading={reloading}
        onClick={onReload}
        loaderProps={{ size: 14, color: "var(--bb-dim)" }}
      >
        <IconRefresh size={16} />
      </ActionIcon>
    </Tooltip>
  ) : null;
  const filterButton = filterPanel ? (
    <Indicator
      label={filterCount}
      size={16}
      offset={4}
      color="var(--bb-ink)"
      disabled={!filterCount}
    >
      <Tooltip
        label={
          filterCount ? tr("table.filtersCount", { count: filterCount }) : tr("common.filters")
        }
        withinPortal
      >
        <ActionIcon
          variant={filtersOpen || filterCount ? "light" : "transparent"}
          size={34}
          radius="md"
          aria-label={
            filterCount ? tr("table.filtersCount", { count: filterCount }) : tr("common.filters")
          }
          aria-expanded={filtersOpen}
          onClick={() => setFiltersOpen(!filtersOpen)}
        >
          <IconFilter size={16} />
        </ActionIcon>
      </Tooltip>
    </Indicator>
  ) : null;
  const menu =
    hasMenu && menuInToolbar ? (
      <ListOptionsMenu
        columnOptions={columnOptions}
        hiddenCount={hiddenCount}
        columnsOpen={colsOpen}
        onColumnsOpenChange={setColsOpen}
        density={density}
        onDensityChange={onDensityChange}
        menuItems={menuItems}
      />
    ) : null;

  return (
    <Stack gap={12}>
      {banner ? (
        <Group gap={8} wrap="wrap" p="10px 16px" className={c.banner}>
          {banner}
        </Group>
      ) : null}

      {compact ? (
        <Stack gap={8}>
          {leading}
          {searchBox}
          {viewSwitch ? <Box style={{ alignSelf: "flex-start" }}>{viewSwitch}</Box> : null}
          <Group gap={8} wrap="nowrap" align="center">
            {phoneBar}
            {actions}
            {filterButton}
            {menu}
          </Group>
        </Stack>
      ) : (
        <Group gap={8} wrap="wrap" align="center">
          {leading}
          {leading ? <Box style={{ marginLeft: "auto" }} /> : null}
          {searchBox}
          {filters}
          {extra}
          {leading || fillSearch ? null : <Box style={{ marginLeft: "auto" }} />}
          {sort}
          {viewSwitch}
          {actions}
          {reload}
          {filterButton}
          {menu}
        </Group>
      )}

      {below ? (
        <Group gap={8} wrap="wrap">
          {below}
        </Group>
      ) : null}

      {failure ? (
        failure
      ) : (
        <Paper radius={14} withBorder p={0} className={c.card}>
          {colsOpen && columnOptions?.length ? (
            <Group gap={16} wrap="wrap" p="14px 18px" style={panel} data-column-picker>
              {columnsNote ? (
                <Text fz={12.5} c="var(--bb-dim)" w="100%">
                  {columnsNote}
                </Text>
              ) : null}
              {columnOptions.map((c) => (
                <Checkbox
                  key={c.id}
                  label={c.label}
                  checked={!hidden?.[c.id]}
                  onChange={(e) => {
                    // Read before handing on: React clears currentTarget once the
                    // handler returns.
                    const on = e.currentTarget.checked;
                    onHiddenChange?.({ ...(hidden ?? {}), [c.id]: !on });
                  }}
                  styles={{ label: { fontSize: 13 } }}
                />
              ))}
              {onColumnsReset ? (
                <Button variant="subtle" size="compact-sm" onClick={onColumnsReset}>
                  {tr("table.columns.reset")}
                </Button>
              ) : null}
            </Group>
          ) : null}

          {filtersOpen && filterPanel ? (
            <Stack gap={12} p="14px 18px" style={panel}>
              {filterPanel}
            </Stack>
          ) : null}

          <Box>{children}</Box>
        </Paper>
      )}
    </Stack>
  );
}

/**
 * The row above a list card: its views as chips on the left, and — pushed
 * right — anything that switches how the list reads (a mode switch).
 */
export function ListViews({
  title,
  children,
  right,
}: {
  title?: ReactNode;
  children?: ReactNode;
  right?: ReactNode;
}) {
  return (
    <Group gap={8} wrap="wrap" align="center">
      {title ? (
        <Text fz={13.5} fw={600} mr={4} c="var(--bb-ink)">
          {title}
        </Text>
      ) : null}
      {children}
      <Box style={{ flex: 1 }} />
      {right}
    </Group>
  );
}

/**
 * The list's own options: the column picker, the row height, and the groups a screen adds (`menuItems`: the trash,
 * import, export). Drawn by `ListCard` at the end of its toolbar, or by a screen beside its create button
 * (`ListLook.listMenu: "header"`), where its button is an outlined "⋯" like the header's other buttons.
 */
export function ListOptionsMenu({
  columnOptions,
  hiddenCount = 0,
  columnsOpen = false,
  onColumnsOpenChange,
  density,
  onDensityChange,
  menuItems,
  placement = "toolbar",
}: {
  columnOptions?: ListColumnOption[];
  /** How many of `columnOptions` are hidden, said beside "Choose columns". */
  hiddenCount?: number;
  columnsOpen?: boolean;
  onColumnsOpenChange?: (open: boolean) => void;
  density?: Density;
  onDensityChange?: (d: Density) => void;
  menuItems?: ReactNode;
  /** `toolbar`: a quiet ⋮ icon. `header`: an outlined ⋯ button the height of the header's buttons. */
  placement?: "toolbar" | "header";
}) {
  const tr = useT();
  if (!columnOptions?.length && !onDensityChange && !menuItems) return null;
  const header = placement === "header";
  return (
    <Menu position="bottom-end" withinPortal shadow="md" width={228}>
      <Menu.Target>
        <Tooltip label={tr("table.more")} withinPortal>
          <ActionIcon
            variant={header ? "default" : "transparent"}
            size={header ? 36 : 34}
            radius={header ? "var(--bb-r-sm)" : "md"}
            aria-label={tr("table.moreOptions")}
            data-list-menu={placement}
          >
            {header ? <IconDots size={18} /> : <IconDotsVertical size={16} />}
          </ActionIcon>
        </Tooltip>
      </Menu.Target>
      <Menu.Dropdown>
        {columnOptions?.length ? (
          <>
            <Menu.Label>{tr("table.columns")}</Menu.Label>
            <Menu.Item
              leftSection={<IconColumns3 size={16} />}
              onClick={() => onColumnsOpenChange?.(!columnsOpen)}
            >
              {columnsOpen ? tr("table.columns.hidePicker") : tr("table.columns.choose")}
              {hiddenCount ? ` ${tr("table.columns.hidden", { count: hiddenCount })}` : ""}
            </Menu.Item>
          </>
        ) : null}
        {onDensityChange ? (
          <>
            {columnOptions?.length ? <Menu.Divider /> : null}
            <Menu.Label>{tr("table.rowHeight")}</Menu.Label>
            <Menu.Item
              leftSection={<IconBaselineDensityMedium size={16} />}
              rightSection={density === "comfortable" ? <IconCheck size={14} /> : null}
              fw={density === "comfortable" ? 600 : undefined}
              onClick={() => onDensityChange("comfortable")}
            >
              {tr("table.density.comfortable")}
            </Menu.Item>
            <Menu.Item
              leftSection={<IconBaselineDensitySmall size={16} />}
              rightSection={density === "compact" ? <IconCheck size={14} /> : null}
              fw={density === "compact" ? 600 : undefined}
              onClick={() => onDensityChange("compact")}
            >
              {tr("table.density.compact")}
            </Menu.Item>
          </>
        ) : null}
        {menuItems}
      </Menu.Dropdown>
    </Menu>
  );
}
