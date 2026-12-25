import { MantineProvider } from "@mantine/core";
import { type ReactNode, useState } from "react";
import {
  applyChanges,
  type BulkChange,
  type BulkColumn,
  BulkEditTable,
  type BulkGroup,
  flattenRows,
  QuickFill,
} from "@/components/bulk";

/**
 * A neutral fixture for the bulk-edit table: rows of "things" with a list amount to measure against, an amount
 * that may sit a percent below it, a count and a note. The percent rule rounds a result down to 100, the way a
 * caller with its own rounding would.
 */
export interface Thing {
  base: number | null;
}

export const floorTo100 = (value: number) => Math.floor(value / 100) * 100;

export const thingColumns: BulkColumn<Thing>[] = [
  { key: "label", label: "Item", render: (row) => <span>{row.label}</span>, width: "30%" },
  {
    key: "base",
    label: "List amount",
    render: (row) => <span>{`base ${row.data?.base ?? "none"}`}</span>,
  },
  {
    key: "target",
    label: "Amount",
    kind: "money",
    currency: "IDR",
    percent: {
      reference: (row) => row.data?.base,
      fromPercent: (reference, percent) => floorTo100((reference * (100 - percent)) / 100),
      toPercent: (reference, value) => Math.round(((reference - value) / reference) * 100),
    },
  },
  { key: "off", label: "Off", kind: "percent", of: "target" },
  { key: "qty", label: "Count", kind: "number" },
  { key: "note", label: "Note", kind: "text", stacked: "field" },
];

const row = (id: string, base: number | null, target: number | null, qty: number | null) => ({
  id,
  label: id,
  data: { base },
  values: { target, qty, note: null },
  saved: { target, qty, note: null },
});

/** Three groups: a lone row, a headed group of two, and a lone row that has nothing to measure against. */
export const thingGroups = (): BulkGroup<Thing>[] => [
  { id: "g1", rows: [row("Alpha", 450000, 399000, 20)] },
  {
    id: "g2",
    header: <strong>Beta, 2 items</strong>,
    label: "Beta",
    rows: [row("Beta 1", 1299950, 1090000, 10), row("Beta 2", 1625000, null, null)],
  },
  { id: "g3", rows: [row("Gamma", null, null, null)] },
];

export interface HarnessProps {
  initial?: BulkGroup<Thing>[];
  columns?: BulkColumn<Thing>[];
  errors?: Record<string, string>;
  warnings?: Record<string, string>;
  withQuickFill?: boolean;
  withSelection?: boolean;
  onChange?: (changes: BulkChange[]) => void;
  onRemoveRow?: (rowId: string, groupId: string) => void;
  onRemoveGroup?: (groupId: string) => void;
  extra?: (groups: BulkGroup<Thing>[]) => ReactNode;
}

/** A parent that holds the groups and the checked ids, the way a screen does, and shows what it holds. */
export function Harness({
  initial,
  columns = thingColumns,
  errors,
  warnings,
  withQuickFill,
  withSelection = true,
  onChange,
  onRemoveRow,
  onRemoveGroup,
  extra,
}: HarnessProps) {
  const [groups, setGroups] = useState(initial ?? thingGroups());
  const [selected, setSelected] = useState<string[]>([]);
  const put = (changes: BulkChange[]) => {
    onChange?.(changes);
    setGroups((now) => applyChanges(now, changes));
  };
  return (
    <MantineProvider>
      {withQuickFill ? (
        <QuickFill
          columns={columns}
          rows={flattenRows(groups)}
          selected={selected}
          onApply={(changes) => put(changes)}
        />
      ) : null}
      <BulkEditTable
        aria-label="Things"
        columns={columns}
        groups={groups}
        onChange={put}
        errors={errors}
        warnings={warnings}
        selected={withSelection ? selected : undefined}
        onSelectedChange={withSelection ? setSelected : undefined}
        onRemoveRow={onRemoveRow}
        onRemoveGroup={onRemoveGroup}
      />
      {extra?.(groups)}
      <output data-testid="values">
        {JSON.stringify(flattenRows(groups).map((r) => [r.id, r.values.target, r.values.qty]))}
      </output>
    </MantineProvider>
  );
}

/** Answer `(max-width: Npx)` queries for a window `width` px wide, as a browser would. */
export function setWindowWidth(width: number) {
  window.matchMedia = ((query: string) => {
    const max = /max-width:\s*(\d+)px/.exec(query);
    return {
      matches: max ? width <= Number(max[1]) : false,
      media: query,
      onchange: null,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      dispatchEvent: () => false,
    };
  }) as unknown as typeof window.matchMedia;
}
