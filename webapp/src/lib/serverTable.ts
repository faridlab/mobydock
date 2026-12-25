import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { OnChangeFn, PaginationState, SortingState, Updater } from "@tanstack/react-table";
import { useEffect, useState } from "react";

/**
 * A list the service pages, sorts and searches for it, shown through `DataTable`: a screen of its own that reads
 * one endpoint (a record's history, what hangs off a record) rather than a resource's list. The hook keeps the
 * table's page, order and search, asks `read` for exactly that page, and hands `DataTable` the props it expects.
 *
 *   const table = useServerTable({
 *     key: ["links", recordId],
 *     sort: [{ id: "created_at", desc: true }],
 *     read: async ({ page, pageSize, sort, search }) => ({ rows, total }),
 *   });
 *   <DataTable columns={columns} {...table.props} />
 *
 * - **Paging and sorting** are the service's: a page or an order that changes asks again, and the rows on screen
 *   stay (marked `stale`) until the new ones arrive. A new order or search starts on the first page.
 * - **Search** is the text in `search`, asked for after a short pause in typing; `read` is told it, trimmed.
 * - `key` names the read in the cache: put in it everything the rows depend on besides the table's own state.
 */
export interface ServerTableAsk {
  /** The page wanted, from 1. */
  page: number;
  pageSize: number;
  /** The column the rows should come sorted by, when one is chosen. */
  sort?: { id: string; desc: boolean };
  /** What was typed to search for, trimmed; empty for none. */
  search: string;
}

export interface ServerTableOptions<T> {
  key: readonly unknown[];
  read: (ask: ServerTableAsk) => Promise<{ rows: T[]; total: number }>;
  pageSize?: number;
  /** The order it opens in; absent, the service's own. */
  sort?: SortingState;
  /** Wait for it (the record is not known yet, or the caller may not read this). Default true. */
  enabled?: boolean;
  /** How long typing must pause before a search is asked for, in milliseconds. */
  searchDelay?: number;
}

export interface ServerTableProps<T> {
  data: T[];
  totalRows: number;
  pagination: PaginationState;
  onPaginationChange: OnChangeFn<PaginationState>;
  sorting: SortingState;
  onSortingChange: OnChangeFn<SortingState>;
  isLoading: boolean;
  /** The rows on screen are the previous view's while the new one loads. */
  stale: boolean;
  error: unknown;
  onRetry: () => void;
}

const apply = <S>(u: Updater<S>, was: S): S =>
  typeof u === "function" ? (u as (s: S) => S)(was) : u;

export function useServerTable<T>({
  key,
  read,
  pageSize = 25,
  sort = [],
  enabled = true,
  searchDelay = 300,
}: ServerTableOptions<T>) {
  const [sorting, setSorting] = useState<SortingState>(sort);
  const [pagination, setPagination] = useState<PaginationState>({ pageIndex: 0, pageSize });
  const [search, setSearch] = useState("");
  const [asked, setAsked] = useState("");

  // Typing is asked for once it pauses, and a new search starts again on the first page.
  useEffect(() => {
    const trimmed = search.trim();
    if (trimmed === asked) return;
    const id = setTimeout(() => {
      setAsked(trimmed);
      setPagination((p) => (p.pageIndex === 0 ? p : { ...p, pageIndex: 0 }));
    }, searchDelay);
    return () => clearTimeout(id);
  }, [search, asked, searchDelay]);

  const first = sorting[0];
  const query = useQuery({
    queryKey: [...key, pagination.pageIndex, pagination.pageSize, first?.id, first?.desc, asked],
    enabled,
    placeholderData: keepPreviousData,
    queryFn: () =>
      read({
        page: pagination.pageIndex + 1,
        pageSize: pagination.pageSize,
        sort: first ? { id: first.id, desc: first.desc } : undefined,
        search: asked,
      }),
  });

  const props: ServerTableProps<T> = {
    data: query.data?.rows ?? [],
    totalRows: query.data?.total ?? 0,
    pagination,
    onPaginationChange: (u) => setPagination((was) => apply(u, was)),
    sorting,
    onSortingChange: (u) => {
      setSorting((was) => apply(u, was));
      setPagination((p) => ({ ...p, pageIndex: 0 }));
    },
    isLoading: query.isPending && enabled,
    stale: query.isPlaceholderData,
    error: query.error,
    onRetry: () => void query.refetch(),
  };
  return { props, search, setSearch, searched: asked !== "" };
}
