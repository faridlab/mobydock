import {
  ActionIcon,
  Button,
  Checkbox,
  Group,
  Indicator,
  Loader,
  Menu,
  MultiSelect,
  NumberInput,
  Popover,
  SegmentedControl,
  Select,
  Stack,
  Text,
  TextInput,
  Tooltip,
  UnstyledButton,
} from "@mantine/core";
import { DatePicker } from "@mantine/dates";
import { IconArrowsSort, IconCheck, IconChevronDown, IconFilter, IconX } from "@tabler/icons-react";
import { useQuery } from "@tanstack/react-query";
import dayjs from "dayjs";
import { type ReactNode, useState } from "react";
import { useOptionWord } from "@/crud/fieldLabels";
import type { FilterDef, FilterValue } from "@/crud/listFilters";
import type { ListSort } from "@/crud/types";
import { useRelationSearch } from "@/crud/useRelationOptions";
import { zonedToday } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { midSentence } from "@/lib/words";
import { BottomSheet } from "../BottomSheet";
import { resolvePreset } from "./DateRangeFilter";
import s from "./listFilters.module.css";

/**
 * The list's named filters, its sort control and the chips that say what is narrowing it.
 *
 * Each filter is chosen with the control its field calls for: a tick list for a set of states, a range for
 * dates and numbers, a searchable picker for a record it points at, yes or no for a flag. On a laptop the
 * first few sit in the toolbar as buttons that open their control; on a phone the same controls stack in a
 * bottom sheet. Nothing here builds a query: a filter hands back a `FilterValue` and the page turns it into
 * wire filters (`crud/listFilters.ts`).
 */

/** One filter as the screen names it. */
export interface NamedFilter {
  def: FilterDef;
  /** Its name, in the reader's words. */
  label: string;
  /** Its value as the chip says it, when set. */
  summary?: string;
}

/** The control for one filter, drawn in place (a popover's body, a row of the phone sheet). */
export function FilterField({
  def,
  resource,
  value,
  onChange,
}: {
  def: FilterDef;
  /** The resource the list is of, so an enum value reads in its own words. */
  resource?: string;
  value: FilterValue | undefined;
  onChange: (next: FilterValue | undefined) => void;
}) {
  const t = useT();
  const word = useOptionWord(resource);
  switch (def.control) {
    case "enum":
      if (def.choices)
        return <ChoicesField def={def} resource={resource} value={value} onChange={onChange} />;
      return (
        <Checkbox.Group
          value={value?.values ?? []}
          onChange={(values) => onChange(values.length ? { values } : undefined)}
        >
          <Stack gap={8}>
            {(def.enumValues ?? []).map((v) => (
              <Checkbox key={v} value={v} label={word(def.field, v)} size="sm" />
            ))}
          </Stack>
        </Checkbox.Group>
      );
    case "reference":
      return <ReferenceField def={def} value={value} onChange={onChange} />;
    case "boolean":
      return (
        <SegmentedControl
          fullWidth
          value={value?.values?.[0] ?? ""}
          onChange={(v) => onChange(v ? { values: [v] } : undefined)}
          data={[
            { value: "", label: t("list.filters.any") },
            { value: "true", label: t("common.yes") },
            { value: "false", label: t("common.no") },
          ]}
        />
      );
    case "number":
      return (
        <Group gap={8} wrap="nowrap" grow>
          <NumberInput
            label={t("list.filters.min")}
            value={value?.from ?? ""}
            onChange={(v) => onChange(rangeOf(value, "from", v === "" ? undefined : String(v)))}
          />
          <NumberInput
            label={t("list.filters.max")}
            value={value?.to ?? ""}
            onChange={(v) => onChange(rangeOf(value, "to", v === "" ? undefined : String(v)))}
          />
        </Group>
      );
    case "date":
      return <DateField value={value} onChange={onChange} />;
    default:
      return (
        <TextInput
          value={value?.values?.[0] ?? ""}
          placeholder={t("list.filters.contains")}
          onChange={(e) => {
            const v = e.currentTarget.value;
            onChange(v ? { values: [v] } : undefined);
          }}
        />
      );
  }
}

/** A range with one end changed; nothing at all when both ends are empty. */
function rangeOf(
  v: FilterValue | undefined,
  end: "from" | "to",
  next: string | undefined,
): FilterValue | undefined {
  const out = { ...v, [end]: next };
  return out.from || out.to ? { from: out.from, to: out.to } : undefined;
}

/** A record it points at, picked by name from that resource's own list. */
function ReferenceField({
  def,
  value,
  onChange,
}: {
  def: FilterDef;
  value: FilterValue | undefined;
  onChange: (next: FilterValue | undefined) => void;
}) {
  const t = useT();
  // Searched on the service as typed, so a related table past its first 100 rows is reached whole.
  const { options, isLoading, isFetching, searchProps } = useRelationSearch(
    def.relation?.resource,
    def.relation?.labelField,
    { selected: value?.values ?? [] },
  );
  const labelOf = (id: string) => options.find((o) => o.value === id)?.label ?? "—";
  // A filter the service matches by equality only takes one record at a time.
  if (def.single) {
    return (
      <Select
        data={options}
        value={value?.values?.[0] ?? null}
        onChange={(id) => onChange(id ? { values: [id], labels: [labelOf(id)] } : undefined)}
        searchable
        {...searchProps}
        clearable
        placeholder={t("list.filters.choose")}
        nothingFoundMessage={
          isLoading || isFetching ? t("common.loading") : t("table.filter.noData")
        }
        rightSection={isLoading ? <Loader size="xs" /> : undefined}
        comboboxProps={{ withinPortal: false }}
      />
    );
  }
  return (
    <MultiSelect
      data={options}
      value={value?.values ?? []}
      onChange={(values) =>
        onChange(
          values.length
            ? {
                values,
                labels: values.map(labelOf),
              }
            : undefined,
        )
      }
      searchable
      {...searchProps}
      clearable
      placeholder={t("list.filters.choose")}
      nothingFoundMessage={isLoading || isFetching ? t("common.loading") : t("table.filter.noData")}
      rightSection={isLoading ? <Loader size="xs" /> : undefined}
      comboboxProps={{ withinPortal: false }}
    />
  );
}

/**
 * A choice among the values the service keeps for a field (`ListFilter.choices`), read when the filter is drawn
 * and kept for a while, so opening it again costs nothing. One value at a time with `single`, else several.
 */
function ChoicesField({
  def,
  resource,
  value,
  onChange,
}: {
  def: FilterDef;
  resource?: string;
  value: FilterValue | undefined;
  onChange: (next: FilterValue | undefined) => void;
}) {
  const t = useT();
  const read = def.choices;
  const { data, isLoading } = useQuery({
    queryKey: ["list-filter-choices", resource ?? "", def.field],
    enabled: Boolean(read),
    staleTime: 60_000,
    queryFn: async () => (read ? read() : []),
  });
  const options = (data ?? [])
    .map((c) => (typeof c === "string" ? { value: c, label: c } : c))
    .filter((o, i, all) => o.value !== "" && all.findIndex((x) => x.value === o.value) === i);
  const labelOf = (v: string) => options.find((o) => o.value === v)?.label ?? v;
  const shared = {
    data: options,
    searchable: true,
    clearable: true,
    placeholder: t("list.filters.choose"),
    nothingFoundMessage: isLoading ? t("common.loading") : t("table.filter.noData"),
    rightSection: isLoading ? <Loader size="xs" /> : undefined,
    comboboxProps: { withinPortal: false },
  };
  if (def.single) {
    return (
      <Select
        {...shared}
        value={value?.values?.[0] ?? null}
        onChange={(v) => onChange(v ? { values: [v], labels: [labelOf(v)] } : undefined)}
      />
    );
  }
  return (
    <MultiSelect
      {...shared}
      value={value?.values ?? []}
      onChange={(values) =>
        onChange(values.length ? { values, labels: values.map(labelOf) } : undefined)
      }
    />
  );
}

/** A span of days: a few ready ranges, or two days picked on the calendar. */
function DateField({
  value,
  onChange,
}: {
  value: FilterValue | undefined;
  onChange: (next: FilterValue | undefined) => void;
}) {
  const t = useT();
  const preset = (p: "today" | "last7" | "last30" | "thisMonth") => {
    const r = resolvePreset(p);
    if (r) onChange({ from: zonedToday(r.start), to: zonedToday(r.end) });
  };
  return (
    <Stack gap={10}>
      <Group gap={6} wrap="wrap">
        <Button size="compact-sm" variant="default" onClick={() => preset("today")}>
          {t("table.dates.today")}
        </Button>
        <Button size="compact-sm" variant="default" onClick={() => preset("last7")}>
          {t("table.dates.last7")}
        </Button>
        <Button size="compact-sm" variant="default" onClick={() => preset("last30")}>
          {t("table.dates.last30")}
        </Button>
        <Button size="compact-sm" variant="default" onClick={() => preset("thisMonth")}>
          {t("table.dates.thisMonth")}
        </Button>
      </Group>
      <DatePicker
        type="range"
        size="sm"
        value={[value?.from ?? null, value?.to ?? null]}
        onChange={([a, b]) =>
          onChange(
            a || b
              ? {
                  from: a ? dayjs(a).format("YYYY-MM-DD") : undefined,
                  to: b ? dayjs(b).format("YYYY-MM-DD") : undefined,
                }
              : undefined,
          )
        }
      />
    </Stack>
  );
}

/** A filter in the toolbar: its name, and what it is set to, opening its control. */
export function ToolbarFilter({
  filter,
  resource,
  value,
  onChange,
  look = "buttons",
}: {
  filter: NamedFilter;
  resource?: string;
  value: FilterValue | undefined;
  onChange: (next: FilterValue | undefined) => void;
  /**
   * `buttons`: a labelled button ("Type", "Type: Product"). `selects`: a select box reading "All types" until a
   * value is chosen, then the value (`ListLook.controls`).
   */
  look?: "buttons" | "selects";
}) {
  const t = useT();
  const on = !!filter.summary;
  const select = look === "selects";
  return (
    <Popover position="bottom-start" width={300} shadow="md" trapFocus>
      <Popover.Target>
        <Button
          variant={on && !select ? "light" : "default"}
          h={select ? "var(--bb-field-height)" : 34}
          radius="md"
          fw={select ? 400 : 500}
          fz={select ? 14 : 13}
          rightSection={<IconChevronDown size={14} />}
          data-filter={filter.def.field}
          data-look={look}
          className={select ? s.select : s.button}
          justify={select ? "space-between" : undefined}
        >
          <span className={s.buttonText}>
            {select
              ? on
                ? (filter.summary ?? "")
                : t("list.filters.all", { label: midSentence(filter.label) })
              : on
                ? t("list.filters.chip", { label: filter.label, value: filter.summary ?? "" })
                : filter.label}
          </span>
        </Button>
      </Popover.Target>
      <Popover.Dropdown p={14}>
        <Stack gap={12}>
          <Text fz={12.5} fw={600} c="var(--bb-dim)">
            {filter.label}
          </Text>
          <FilterField def={filter.def} resource={resource} value={value} onChange={onChange} />
          {on ? (
            <Group justify="flex-end">
              <Button
                size="compact-sm"
                variant="subtle"
                color="gray"
                onClick={() => onChange(undefined)}
              >
                {t("common.clear")}
              </Button>
            </Group>
          ) : null}
        </Stack>
      </Popover.Dropdown>
    </Popover>
  );
}

/**
 * The toolbar's filter icon (`ListLook.controls: "icons"`): a badge with how many filters are set, and a popover
 * that builds them one field at a time. Each filter in force is a row (its field, its value, ×); "Add filter" picks
 * another field, whose row then asks for its value. A change applies at once, so the rows narrow the list while the
 * popover stays open.
 */
export function FilterBuilder({
  filters,
  resource,
  values,
  onChange,
  onClearAll,
}: {
  filters: readonly NamedFilter[];
  resource?: string;
  values: Record<string, FilterValue | undefined>;
  onChange: (field: string, next: FilterValue | undefined) => void;
  onClearAll: () => void;
}) {
  const t = useT();
  // Fields picked with "Add filter" whose value is not given yet: their rows stay until filled or removed.
  const [pending, setPending] = useState<string[]>([]);
  if (filters.length === 0) return null;
  const on = filters.filter((f) => f.summary);
  const rows = [...on, ...filters.filter((f) => !f.summary && pending.includes(f.def.field))];
  const unused = filters.filter((f) => !rows.some((r) => r.def.field === f.def.field));
  const remove = (field: string) => {
    setPending((was) => was.filter((p) => p !== field));
    onChange(field, undefined);
  };
  return (
    <Indicator
      label={on.length}
      size={16}
      disabled={on.length === 0}
      offset={4}
      data-filter-count={on.length || undefined}
    >
      <Popover position="bottom-end" width={380} shadow="md" trapFocus>
        <Popover.Target>
          <Tooltip label={t("common.filter")} openDelay={300}>
            <ActionIcon
              variant={on.length ? "light" : "default"}
              size={36}
              radius="md"
              aria-label={
                on.length ? t("list.filter.buttonCount", { count: on.length }) : t("common.filter")
              }
              data-list-filters
            >
              <IconFilter size={17} stroke={1.6} />
            </ActionIcon>
          </Tooltip>
        </Popover.Target>
        <Popover.Dropdown p={0}>
          <Stack gap={14} p={14} mah={480} style={{ overflowY: "auto" }}>
            {rows.length === 0 ? (
              <Text fz={13} c="var(--bb-dim)">
                {t("list.filters.none")}
              </Text>
            ) : null}
            {rows.map((f) => (
              <Stack key={f.def.field} gap={8} data-filter-row={f.def.field}>
                <Group justify="space-between" wrap="nowrap" gap={8}>
                  <Text fz={12.5} fw={600} c="var(--bb-dim)">
                    {f.label}
                  </Text>
                  <ActionIcon
                    variant="subtle"
                    color="gray"
                    size="sm"
                    aria-label={t("list.filter.removeChip", { label: f.label })}
                    onClick={() => remove(f.def.field)}
                  >
                    <IconX size={14} />
                  </ActionIcon>
                </Group>
                <FilterField
                  def={f.def}
                  resource={resource}
                  value={values[f.def.field]}
                  onChange={(next) => onChange(f.def.field, next)}
                />
              </Stack>
            ))}
            {unused.length ? (
              <Select
                aria-label={t("list.filters.add")}
                placeholder={t("list.filters.add")}
                data={unused.map((f) => ({ value: f.def.field, label: f.label }))}
                value={null}
                searchable
                comboboxProps={{ withinPortal: false }}
                onChange={(field) => {
                  if (field) setPending((was) => [...was, field]);
                }}
                data-filter-add
              />
            ) : null}
            {on.length ? (
              <Group justify="flex-end">
                <Button
                  size="compact-sm"
                  variant="subtle"
                  color="gray"
                  onClick={() => {
                    setPending([]);
                    onClearAll();
                  }}
                >
                  {t("list.filter.clearAll")}
                </Button>
              </Group>
            ) : null}
          </Stack>
        </Popover.Dropdown>
      </Popover>
    </Indicator>
  );
}

/**
 * The toolbar's sort icon (`ListLook.controls: "icons"`): the orders as a menu, the one in force ticked and named
 * in the icon's tooltip, and a dot on the icon while the list stands in an order other than its opening one.
 */
export function SortIconMenu({
  label,
  options,
  current,
  onPick,
  changed,
}: {
  /** The order in force, in words. */
  label: string;
  options: readonly { sort: ListSort; label: string }[];
  current?: string;
  onPick: (sort: ListSort) => void;
  /** The list stands in an order the reader chose, not its opening one. */
  changed: boolean;
}) {
  const t = useT();
  if (options.length === 0) return null;
  return (
    <Indicator size={8} disabled={!changed} offset={4} data-sort-changed={changed || undefined}>
      <Menu position="bottom-end" shadow="md" width={220}>
        <Menu.Target>
          <Tooltip label={t("list.sort.button", { label })} openDelay={300}>
            <ActionIcon
              variant={changed ? "light" : "default"}
              size={36}
              radius="md"
              aria-label={t("list.sort.button", { label })}
              data-list-sort
            >
              <IconArrowsSort size={17} stroke={1.6} />
            </ActionIcon>
          </Tooltip>
        </Menu.Target>
        <Menu.Dropdown>
          <Menu.Label>{t("list.sort.title")}</Menu.Label>
          <SortChoices options={options} current={current} onPick={onPick} as="menu" />
        </Menu.Dropdown>
      </Menu>
    </Indicator>
  );
}

/** "More filters": every filter past the toolbar's, stacked in one popover. */
export function MoreFilters({
  filters,
  resource,
  values,
  onChange,
}: {
  filters: readonly NamedFilter[];
  resource?: string;
  values: Record<string, FilterValue | undefined>;
  onChange: (field: string, next: FilterValue | undefined) => void;
}) {
  const t = useT();
  if (filters.length === 0) return null;
  const on = filters.filter((f) => f.summary).length;
  return (
    <Popover position="bottom-start" width={320} shadow="md" trapFocus>
      <Popover.Target>
        <Button
          variant={on ? "light" : "subtle"}
          color={on ? undefined : "gray"}
          h={34}
          radius="md"
          fw={500}
          fz={13}
          leftSection={<IconFilter size={15} />}
        >
          {on ? t("list.filters.moreCount", { count: on }) : t("list.filters.more")}
        </Button>
      </Popover.Target>
      <Popover.Dropdown p={0}>
        <Stack gap={16} p={14} mah={460} style={{ overflowY: "auto" }}>
          {filters.map((f) => (
            <Stack key={f.def.field} gap={8}>
              <Text fz={12.5} fw={600} c="var(--bb-dim)">
                {f.label}
              </Text>
              <FilterField
                def={f.def}
                resource={resource}
                value={values[f.def.field]}
                onChange={(next) => onChange(f.def.field, next)}
              />
            </Stack>
          ))}
        </Stack>
      </Popover.Dropdown>
    </Popover>
  );
}

/**
 * The filters in force, one chip each ("Courier: J&T ×"), then "Clear all" and how many rows they leave.
 * Drawn under the toolbar only while something narrows the list.
 */
export function FilterChips({
  chips,
  onClearAll,
  results,
}: {
  chips: readonly { key: string; label: string; value: string; onRemove: () => void }[];
  onClearAll: () => void;
  /** Rows the list holds as narrowed; absent while unknown. */
  results?: number;
}) {
  const t = useT();
  if (chips.length === 0) return null;
  return (
    <Group gap={6} wrap="wrap" className={s.chips}>
      {chips.map((c) => (
        <span key={c.key} className={s.chip}>
          <span className={s.chipText}>
            {t("list.filters.chip", { label: c.label, value: c.value })}
          </span>
          <button
            type="button"
            className={s.chipX}
            aria-label={t("list.filter.removeChip", { label: c.label })}
            onClick={c.onRemove}
          >
            <IconX size={12} />
          </button>
        </span>
      ))}
      <Button variant="subtle" color="gray" size="compact-sm" fw={500} onClick={onClearAll}>
        {t("list.filter.clearAll")}
      </Button>
      {results !== undefined ? (
        <Text fz={12.5} c="var(--bb-dim)" className={s.results} data-results>
          {t("list.filters.results", { count: results })}
        </Text>
      ) : null}
    </Group>
  );
}

/** The sort options with the one in force ticked, as menu items or as the phone sheet's rows. */
export function SortChoices({
  options,
  current,
  onPick,
  as,
}: {
  options: readonly { sort: ListSort; label: string }[];
  current?: string;
  onPick: (sort: ListSort) => void;
  as: "menu" | "sheet";
}) {
  return (
    <>
      {options.map(({ sort, label }) =>
        as === "menu" ? (
          <Menu.Item
            key={sort.id}
            onClick={() => onPick(sort)}
            rightSection={current === sort.id ? <IconCheck size={14} /> : null}
            fw={current === sort.id ? 600 : undefined}
          >
            {label}
          </Menu.Item>
        ) : (
          <UnstyledButton
            key={sort.id}
            className={s.sheetRow}
            data-on={current === sort.id || undefined}
            aria-pressed={current === sort.id}
            onClick={() => onPick(sort)}
          >
            <span>{label}</span>
            {current === sort.id ? <IconCheck size={16} /> : null}
          </UnstyledButton>
        ),
      )}
    </>
  );
}

/** "Sort: Newest ▾" in the toolbar: the order in force, named, and the others one click away. */
export function SortControl({
  label,
  options,
  current,
  onPick,
  look = "buttons",
}: {
  /** The order in force, in words. */
  label: string;
  options: readonly { sort: ListSort; label: string }[];
  current?: string;
  onPick: (sort: ListSort) => void;
  /** `buttons`: a quiet button with a sort mark. `selects`: a select box (`ListLook.controls`). */
  look?: "buttons" | "selects";
}) {
  const t = useT();
  if (options.length === 0) return null;
  const select = look === "selects";
  return (
    <Menu position="bottom-end" shadow="md" width={220}>
      <Menu.Target>
        {/* The order in force is the button's words; what the button does is its name and its tooltip. */}
        <Tooltip label={t("list.sort.title")} openDelay={300}>
          <Button
            aria-label={t("list.sort.button", { label })}
            variant={select ? "default" : "subtle"}
            color={select ? undefined : "gray"}
            h={select ? "var(--bb-field-height)" : 34}
            radius="md"
            fw={select ? 400 : 500}
            fz={select ? 14 : 13}
            leftSection={select ? undefined : <IconArrowsSort size={15} />}
            rightSection={<IconChevronDown size={14} />}
            className={select ? s.select : undefined}
            justify={select ? "space-between" : undefined}
            data-look={look}
          >
            {label}
          </Button>
        </Tooltip>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Label>{t("list.sort.title")}</Menu.Label>
        <SortChoices options={options} current={current} onPick={onPick} as="menu" />
      </Menu.Dropdown>
    </Menu>
  );
}

/**
 * A sheet that rises from the bottom of a phone screen: the home of the list's sort and filters there. It is
 * the shared `BottomSheet`, kept under this name for the list's own code.
 */
export function ListSheet(props: {
  opened: boolean;
  onClose: () => void;
  title: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}) {
  return <BottomSheet {...props} />;
}

/** The phone toolbar's Sort and Filter buttons, each opening its sheet. */
export function PhoneBarButton({
  icon,
  children,
  onClick,
  active,
}: {
  icon: "sort" | "filter";
  children: ReactNode;
  onClick: () => void;
  active?: boolean;
}) {
  return (
    <Button
      variant={active ? "light" : "default"}
      h={36}
      radius="md"
      fw={500}
      fz={13}
      leftSection={icon === "sort" ? <IconArrowsSort size={15} /> : <IconFilter size={15} />}
      onClick={onClick}
      className={s.phoneButton}
    >
      <span className={s.buttonText}>{children}</span>
    </Button>
  );
}
