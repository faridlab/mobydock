import type { OptionsFilter } from "@mantine/core";
import { useDebouncedValue } from "@mantine/hooks";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { getResource } from "./registry";

/**
 * Fetch a related resource's records as `{ value, label }` select options — the
 * single source for every relation picker (form async-select, the column filter's
 * RelationEditor, and the inline EditableCell). Options are the related resource's
 * own rows via its repository `findAll`.
 *
 * A page holds the first 100 rows. A picker over a larger table passes `search` (what the person typed, sent to
 * the service) so every row can be reached, and `selected` (the chosen rows' ids) so the chosen rows keep their
 * names whatever page or search is showing: those the page does not hold are read by id. `useRelationSearch`
 * wires both into a select.
 *
 * The label is read by BOTH casings: rows fetched directly via `findAll` arrive
 * snake_case, while a label authored against a hydrated `?include=` object is
 * camelCase (the shallow casing bridge doesn't recurse into nested relations).
 */
export function useRelationOptions(
  resource?: string,
  labelField?: string,
  opts?: {
    enabled?: boolean;
    filter?: { field: string; value: string };
    /** What the person typed: the service searches the whole table for it. */
    search?: string;
    /** The chosen rows' ids (one, or several for a multi-select), kept among the options. */
    selected?: string | readonly string[] | null;
  },
): { options: { value: string; label: string }[]; isLoading: boolean; isFetching: boolean } {
  const related = getResource(resource);
  const field = labelField ?? related?.labelField ?? "name";
  const fieldSnake = field.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();

  // Cascading reference: filter the related rows by a parent FK (e.g. only
  // provinces of the chosen country) via backbone-orm's `field[eq]=value` syntax.
  const filter = opts?.filter;
  const search = opts?.search?.trim() || undefined;
  const enabled = !!related && (opts?.enabled ?? true);
  const { data, isLoading, isFetching } = useQuery({
    // Under the resource's root: creating one refreshes the pickers that offer it.
    queryKey: [resource, "relation-options", filter?.field, filter?.value, search ?? ""],
    queryFn: () =>
      related?.repository().findAll(
        { page: 1, limit: 100, sortOrder: "asc", ...(search ? { search } : {}) },
        // biome-ignore lint/suspicious/noExplicitAny: per-resource filter shape
        filter ? ({ [`${filter.field}[eq]`]: filter.value } as any) : undefined,
      ),
    enabled,
    // A new search keeps the last rows on offer while it loads, so the list never blinks empty.
    placeholderData: keepPreviousData,
  });

  // The chosen rows the page does not hold (past the first 100, or outside the search), read by id.
  const selected = (
    Array.isArray(opts?.selected) ? opts.selected : opts?.selected ? [opts.selected] : []
  )
    .map(String)
    .filter(Boolean);
  // biome-ignore lint/suspicious/noExplicitAny: related rows are heterogeneous
  const rows: any[] = data?.data ?? [];
  const missing = selected.filter((id) => !rows.some((r) => String(r.id) === id)).sort();
  const missingKey = missing.join(",");
  const chosen = useQuery({
    queryKey: [resource, "relation-options", "by-id", missing],
    queryFn: () =>
      related?.repository().findAll(
        { page: 1, limit: missing.length, sortOrder: "asc" },
        // biome-ignore lint/suspicious/noExplicitAny: per-resource filter shape
        (missing.length === 1 ? { "id[eq]": missing[0] } : { "id[in]": missing.join(",") }) as any,
      ),
    enabled: enabled && missing.length > 0 && !!data,
  });

  const options = useMemo(() => {
    // biome-ignore lint/suspicious/noExplicitAny: related rows are heterogeneous
    const label = (r: any) => ({
      value: String(r.id),
      label: String(r[field] ?? r[fieldSnake] ?? r.id),
    });
    // Only the chosen rows themselves: a backend that ignores a filter on `id` hands back other rows instead.
    const wanted = missingKey.split(",");
    const extra = (chosen.data?.data ?? []).filter(
      (r: { id?: unknown }) =>
        wanted.includes(String(r.id)) && !rows.some((p) => String(p.id) === String(r.id)),
    );
    return [...extra, ...rows].map(label);
  }, [rows, chosen.data, missingKey, field, fieldSnake]);

  return { options, isLoading, isFetching };
}

/**
 * A select over a related resource, searched on the service as the person types: the options, and the props that
 * wire the select's search box (`searchValue`, `onSearchChange`, and a `filter` that keeps what the service found).
 * Once a row is chosen a single select shows its name in the box; that name is no search, so the chosen row's name
 * is never sent (a name the service writes differently in a list would find nothing and make the box flicker).
 *
 *   const { options, searchProps } = useRelationSearch(resource, labelField, { selected: value });
 *   <Select data={options} value={value} {...searchProps} searchable />
 */
export function useRelationSearch(
  resource: string | undefined,
  labelField: string | undefined,
  opts?: {
    enabled?: boolean;
    filter?: { field: string; value: string };
    selected?: string | readonly string[] | null;
  },
) {
  const [search, setSearch] = useState("");
  const [typed, setTyped] = useState("");
  const [term] = useDebouncedValue(typed.trim(), 300);
  const found = useRelationOptions(resource, labelField, { ...opts, search: term });
  const selected = Array.isArray(opts?.selected)
    ? opts.selected
    : opts?.selected
      ? [opts.selected]
      : [];
  return {
    ...found,
    /** What is being searched for, once the pause after typing has passed; empty when nothing is. */
    term,
    searchProps: {
      searchValue: search,
      onSearchChange: (s: string) => {
        setSearch(s);
        const names = found.options.filter((o) => selected.includes(o.value)).map((o) => o.label);
        setTyped(names.includes(s) ? "" : s);
      },
      // The service has already matched what was typed; a row it found by another column stays on offer.
      filter: (({ options }) => options) as OptionsFilter,
    },
  };
}
