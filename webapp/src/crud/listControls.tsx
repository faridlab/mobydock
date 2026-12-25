import {
  ActionIcon,
  Button,
  Checkbox,
  Group,
  Menu,
  Popover,
  SegmentedControl,
  Select,
  Stack,
  Text,
  UnstyledButton,
} from "@mantine/core";
import {
  IconArrowsSort,
  IconCheck,
  IconFilter,
  IconLayoutList,
  IconSortAscending,
  IconSortDescending,
  IconX,
} from "@tabler/icons-react";
import { useQuery } from "@tanstack/react-query";
import type { SortingState } from "@tanstack/react-table";
import { type ReactNode, useMemo } from "react";
import type { Density } from "@/components/datatable/DataTableToolbar";
import { isStateField, stateWord } from "@/components/desk/StateWord";
import { resourceLabels } from "@/crud/labels";
import { formatNumber } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { midSentence } from "@/lib/words";
import { fetchAggregate } from "./aggregate";
import { type ResourceRef, resourceNameOf, valueWord } from "./fieldLabels";
import s from "./listControls.module.css";
import { clearFacet, type FacetSpec, facetValueOn, toggleFacetValue } from "./recordFacets";
import type { AnyResourceDescriptor, FilterSpec } from "./types";

/** The word for a facet value: a state with its dot, anything else as words. */
const optionWord = (resource: ResourceRef | undefined, field: string, value: string) =>
  isStateField(field)
    ? stateWord(value, valueWord(resource, field, value), resourceNameOf(resource))
    : valueWord(resource, field, value);

/**
 * One facet inside the filter popover: every value it holds, each with how many
 * rows carry it given the other filters, ticked when it narrows the list.
 */
function FacetOptions({
  d,
  facet,
  filters,
  onToggle,
}: {
  d: AnyResourceDescriptor;
  facet: FacetSpec;
  filters: readonly FilterSpec[];
  onToggle: (value: string) => void;
}) {
  const t = useT();
  const others = useMemo(
    () => filters.filter((f) => f.field !== facet.field),
    [filters, facet.field],
  );
  const q = useQuery({
    queryKey: [d.name, "facet", facet.field, others],
    queryFn: () => fetchAggregate(d, others, { groupBy: facet.field, groupLimit: 12 }),
  });
  const groups = (q.data?.groups ?? []).filter((g) => g.key != null);
  return (
    <div>
      <Text className={s.facetTitle}>{facet.label}</Text>
      {q.isPending ? (
        <Text className={s.muted}>{t("list.facet.counting")}</Text>
      ) : groups.length === 0 ? (
        <Text className={s.muted}>{t("list.facet.noValues")}</Text>
      ) : (
        <Stack gap={2}>
          {groups.map((g) => {
            const value = String(g.key);
            const on = facetValueOn(filters, facet.field, value);
            return (
              <UnstyledButton
                key={value}
                className={s.option}
                data-on={on || undefined}
                onClick={() => onToggle(value)}
                aria-pressed={on}
              >
                <Checkbox checked={on} readOnly tabIndex={-1} size="xs" radius={4} aria-hidden />
                <span className={s.optionLabel}>{optionWord(d, facet.field, value)}</span>
                <span className={s.count}>{formatNumber(g.count)}</span>
              </UnstyledButton>
            );
          })}
        </Stack>
      )}
    </div>
  );
}

/**
 * "Filter": the list's facets in one popover, each value with its count, and
 * at the foot how many conditions are on and how many rows they leave. A tick
 * narrows the list at once — the count at the foot is the answer, not a promise.
 */
export function FilterButton({
  d,
  facets,
  filters,
  facetFilters,
  onChange,
  total,
  variant = "button",
}: {
  /** `add`: the dashed "+ Filter" at the end of the filters in force. */
  variant?: "button" | "add";
  d: AnyResourceDescriptor;
  facets: readonly FacetSpec[];
  /** Every filter on the list, so each facet counts within the others. */
  filters: readonly FilterSpec[];
  /** The facet conditions the button owns. */
  facetFilters: readonly FilterSpec[];
  onChange: (next: FilterSpec[]) => void;
  /** Rows the list holds as narrowed; absent when nobody counted. */
  total?: number;
}) {
  const t = useT();
  if (facets.length === 0) return null;
  const n = facetFilters.length;
  return (
    <Popover position="bottom-start" width={300} shadow="md">
      <Popover.Target>
        {variant === "add" ? (
          <button type="button" className={s.addFilter}>
            {t("list.filter.addChip")}
          </button>
        ) : (
          <Button
            variant={n ? "light" : "default"}
            size="sm"
            h={34}
            radius="md"
            fw={500}
            fz={13}
            leftSection={<IconFilter size={15} />}
            aria-label={n ? t("list.filter.buttonOn", { count: n }) : t("common.filter")}
          >
            {n ? t("list.filter.buttonCount", { count: n }) : t("common.filter")}
          </Button>
        )}
      </Popover.Target>
      <Popover.Dropdown p={0}>
        <Stack gap={14} p="12px 14px" mah={420} style={{ overflowY: "auto" }}>
          {facets.map((f) => (
            <FacetOptions
              key={f.field}
              d={d}
              facet={f}
              filters={filters}
              onToggle={(value) => onChange(toggleFacetValue(facetFilters, f.field, value))}
            />
          ))}
        </Stack>
        <Group justify="space-between" className={s.foot}>
          <Text className={s.muted}>
            {t("list.filter.count", { count: n })}
            {total != null
              ? ` · ${formatNumber(total)} ${midSentence(total === 1 ? resourceLabels(d).singular : resourceLabels(d).plural)}`
              : ""}
          </Text>
          {n ? (
            <Button variant="subtle" size="compact-xs" onClick={() => onChange([])}>
              {t("list.filter.clearAll")}
            </Button>
          ) : null}
        </Group>
      </Popover.Dropdown>
    </Popover>
  );
}

/** The filters on, as small chips under the toolbar, each removable on its own. */
export function ActiveFilters({
  resource,
  facets,
  facetFilters,
  onChange,
}: {
  /** The resource the filters are on, so a value reads in its own words. */
  resource?: ResourceRef;
  facets: readonly FacetSpec[];
  facetFilters: readonly FilterSpec[];
  onChange: (next: FilterSpec[]) => void;
}) {
  const t = useT();
  if (facetFilters.length === 0) return null;
  return (
    <Group gap={6} wrap="wrap">
      {facetFilters.map((f) => {
        const label = facets.find((x) => x.field === f.field)?.label ?? f.field;
        const values = f.value
          .split(",")
          .filter(Boolean)
          .map((v) => valueWord(resource, f.field, v))
          .join(", ");
        return (
          <span key={`${f.field}-${f.op}`} className={s.chip}>
            <span className={s.chipField}>{label}</span>
            <span className={s.chipIs}>
              {f.op === "isnull" ? t("list.op.isEmpty") : t("list.op.is")}
            </span>
            <b className={s.chipValue}>{values}</b>
            <button
              type="button"
              className={s.chipX}
              aria-label={t("list.filter.removeChip", { label })}
              onClick={() => onChange(clearFacet(facetFilters, f.field))}
            >
              <IconX size={12} />
            </button>
          </span>
        );
      })}
      {facetFilters.length > 1 ? (
        <Button variant="subtle" size="compact-xs" onClick={() => onChange([])}>
          {t("list.filter.clearAll")}
        </Button>
      ) : null}
    </Group>
  );
}

/** A field a list can be grouped by. */
export interface GroupOption {
  field: string;
  label: string;
}

/** "Group by": no grouping, or one of the fields that names a few groups. */
export function GroupByButton({
  options,
  value,
  onChange,
}: {
  options: readonly GroupOption[];
  value: string | null;
  onChange: (field: string | null) => void;
}) {
  const t = useT();
  if (options.length === 0) return null;
  const current = options.find((o) => o.field === value);
  return (
    <Menu position="bottom-start" shadow="md" width={220}>
      <Menu.Target>
        <Button
          variant={current ? "light" : "default"}
          size="xs"
          h={34}
          radius="md"
          leftSection={<IconLayoutList size={15} />}
        >
          {current
            ? t("list.group.by", { field: current.label.toLowerCase() })
            : t("list.group.button")}
        </Button>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Label>{t("list.group.menuLabel")}</Menu.Label>
        <Menu.Item
          onClick={() => onChange(null)}
          rightSection={value == null ? <IconCheck size={14} /> : null}
        >
          {t("list.group.none")}
        </Menu.Item>
        {options.map((o) => (
          <Menu.Item
            key={o.field}
            onClick={() => onChange(o.field)}
            rightSection={value === o.field ? <IconCheck size={14} /> : null}
          >
            {o.label}
          </Menu.Item>
        ))}
      </Menu.Dropdown>
    </Menu>
  );
}

/** A way to read the list: the table, a board by status, later a calendar. */
export interface LayoutOption {
  id: string;
  label: string;
  icon: ReactNode;
}

/**
 * "Display": how the list is laid out and read, in one popover — the layout,
 * what it is grouped by, what it is ordered by, the row height and which
 * columns show. One button instead of a chip per setting and a ⋮ menu.
 */
export function DisplayButton({
  layouts,
  layout,
  onLayout,
  groupLabel,
  groupOptions,
  groupBy,
  onGroupBy,
  allowNoGroup = true,
  sortOptions,
  sorting,
  onSorting,
  density,
  onDensity,
  columnOptions,
  hidden,
  onHidden,
  label,
  pageSize,
  onPageSize,
}: {
  /** The button's words: the order the list is in ("Date, newest"). */
  label?: string;
  pageSize?: number;
  onPageSize?: (n: number) => void;
  layouts: readonly LayoutOption[];
  layout: string;
  onLayout: (id: string) => void;
  /** What the grouping is called in this layout ("Columns" on a board). */
  groupLabel?: string;
  groupOptions: readonly GroupOption[];
  groupBy: string | null;
  onGroupBy: (field: string | null) => void;
  allowNoGroup?: boolean;
  sortOptions: readonly { id: string; label: string }[];
  sorting: SortingState;
  onSorting: (next: SortingState) => void;
  density?: Density;
  onDensity?: (d: Density) => void;
  columnOptions?: readonly { id: string; label: string }[];
  hidden?: Record<string, boolean>;
  onHidden?: (next: Record<string, boolean>) => void;
}) {
  const t = useT();
  const by = sorting[0];
  const groupWord = groupLabel ?? t("list.display.grouping");
  return (
    <Popover position="bottom-start" width={340} shadow="md">
      <Popover.Target>
        <Button
          variant="default"
          size="sm"
          h={34}
          radius="md"
          fw={500}
          fz={13}
          leftSection={<IconArrowsSort size={15} />}
        >
          {label ?? t("list.display.button")}
        </Button>
      </Popover.Target>
      <Popover.Dropdown p={0}>
        <Stack gap={14} p="14px">
          {layouts.length > 1 ? (
            <div className={s.layouts}>
              {layouts.map((l) => (
                <UnstyledButton
                  key={l.id}
                  className={s.layout}
                  data-on={layout === l.id || undefined}
                  aria-pressed={layout === l.id}
                  onClick={() => onLayout(l.id)}
                >
                  {l.icon}
                  <span>{l.label}</span>
                </UnstyledButton>
              ))}
            </div>
          ) : null}
          {groupOptions.length ? (
            <div className={s.setting}>
              <span className={s.settingLabel}>{groupWord}</span>
              <Select
                size="xs"
                w={170}
                allowDeselect={false}
                value={groupBy ?? "__none"}
                onChange={(v) => onGroupBy(v === "__none" || v == null ? null : v)}
                data={[
                  ...(allowNoGroup ? [{ value: "__none", label: t("list.group.none") }] : []),
                  ...groupOptions.map((o) => ({ value: o.field, label: o.label })),
                ]}
                comboboxProps={{ withinPortal: false }}
                aria-label={groupWord}
              />
            </div>
          ) : null}
          {sortOptions.length ? (
            <div className={s.setting}>
              <span className={s.settingLabel}>{t("list.display.ordering")}</span>
              <Group gap={6} wrap="nowrap">
                <Select
                  size="xs"
                  w={136}
                  allowDeselect={false}
                  value={by?.id ?? null}
                  placeholder={t("list.display.asItComes")}
                  onChange={(v) => v && onSorting([{ id: v, desc: by?.desc ?? true }])}
                  data={sortOptions.map((o) => ({ value: o.id, label: o.label }))}
                  comboboxProps={{ withinPortal: false }}
                  aria-label={t("list.display.orderBy")}
                />
                <ActionIcon
                  variant="default"
                  size={30}
                  disabled={!by}
                  aria-label={by?.desc ? t("list.display.descFirst") : t("list.display.ascFirst")}
                  onClick={() => by && onSorting([{ id: by.id, desc: !by.desc }])}
                >
                  {by?.desc ? <IconSortDescending size={15} /> : <IconSortAscending size={15} />}
                </ActionIcon>
              </Group>
            </div>
          ) : null}
          {onPageSize ? (
            <div className={s.setting}>
              <span className={s.settingLabel}>{t("list.display.pageSize")}</span>
              <SegmentedControl
                size="xs"
                value={String(pageSize ?? 50)}
                onChange={(v) => onPageSize(Number(v))}
                data={["25", "50", "100", "200"]}
              />
            </div>
          ) : null}
          {onDensity ? (
            <div className={s.setting}>
              <span className={s.settingLabel}>{t("list.display.rowHeight")}</span>
              <SegmentedControl
                size="xs"
                value={density ?? "comfortable"}
                onChange={(v) => onDensity(v as Density)}
                data={[
                  { value: "comfortable", label: t("list.display.comfortable") },
                  { value: "compact", label: t("list.display.compact") },
                ]}
              />
            </div>
          ) : null}
        </Stack>
        {columnOptions?.length && onHidden ? (
          <div className={s.props}>
            <span className={s.settingLabel}>{t("list.display.columns")}</span>
            <div className={s.propChips}>
              {columnOptions.map((c) => {
                const on = !hidden?.[c.id];
                return (
                  <UnstyledButton
                    key={c.id}
                    className={s.prop}
                    data-on={on || undefined}
                    aria-pressed={on}
                    onClick={() => onHidden({ ...(hidden ?? {}), [c.id]: on })}
                  >
                    {c.label}
                  </UnstyledButton>
                );
              })}
            </div>
          </div>
        ) : null}
      </Popover.Dropdown>
    </Popover>
  );
}
