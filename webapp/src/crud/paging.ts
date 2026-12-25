import { t } from "@/lib/i18n/core";

/**
 * How a list walks through rows, behind one seam.
 *
 * The API pages by offset today (`page` + `pagesize`, docs/search.md §4). On the
 * tables this design exists for — clock events, sessions, timesheets, payslip
 * lines, between three hundred thousand and two million rows each — offset
 * paging makes the database walk and discard everything before the window, so
 * page 25,000 costs 1.25 million discarded rows to return fifty. Keyset paging
 * costs the same on page 25,000 as on page 1. That is #490 — and
 * `docs/search.md` §4b now documents it as SERVED: `after=` / `before=` with
 * `next_cursor`, `prev_cursor`, `has_more` and `count_mode` beside the rows.
 * What is still missing is the generated client, which has not been regenerated
 * against it, so `driverFor` keeps handing back the offset driver until it is.
 *
 * Rather than wait for it, or build on offset and rewrite later, the walk lives
 * behind a driver. The screen asks for "the next page" and never learns which
 * kind it got.
 *
 * THE INTERFACE HAS NO `goToPage`, DELIBERATELY.
 *
 * An offset driver could offer one; a keyset driver cannot. Putting it here
 * would let a screen promise a jump that has to be withdrawn when the driver
 * swaps, and page numbers on a two-million-row table are a lie on day one
 * anyway. So the contract is the smaller of the two, and the interface is
 * honest under both.
 *
 * React-free on purpose, like `wire.ts`, so the walk is unit-testable without
 * mounting anything.
 */

/** What the driver wants sent with the list read. */
export interface PageRequest {
  /** 1-based. Offset driver only. */
  page?: number;
  pageSize: number;
  /** Opaque cursor. Keyset driver only; needs #490 on the wire. */
  after?: string;
  /** Opaque cursor for stepping back. Keyset driver only. */
  before?: string;
}

/** What came back, in the only terms both drivers can read. */
export interface PageResponse {
  /** Rows actually returned. */
  count: number;
  /**
   * Matching total, or ABSENT when nobody counted.
   *
   * Absent and zero are different answers, and the API says so: a cursor walk
   * returns `count_mode: "none"` with `total: 0`, meaning "not counted". Map
   * that to `undefined` — `fromApi` below does — or every page of every cursor
   * list reads "of 0".
   */
  total?: number;
  /** True when the total is the planner's estimate rather than a count. */
  estimated?: boolean;
  /** Authoritative next-page signal. The API derives it from a fetched extra
   *  row, never from a count, so it is cheaper AND more reliable than a total. */
  hasMore?: boolean;
  nextCursor?: string | null;
  prevCursor?: string | null;
}

/** The pagination block as `docs/search.md` §4b documents it. */
export interface ApiPagination {
  per_page?: number;
  total?: number;
  count_mode?: "exact" | "estimate" | "none";
  has_more?: boolean;
  next_cursor?: string | null;
  prev_cursor?: string | null;
}

/** The regenerated client's flat list response (camelCase envelope). */
export interface PaginatedLike<T = unknown> {
  data: T[];
  total: number;
  hasNext?: boolean;
  nextCursor?: string;
  prevCursor?: string;
  hasMore?: boolean;
  countMode?: "exact" | "estimate" | "none";
}

/**
 * Read the client's response straight into the driver's terms — same rules as
 * `fromApi`, camelCase in. `countMode` absent means an offset read that counted.
 */
export function fromPaginated(r: PaginatedLike): PageResponse {
  const mode = r.countMode ?? "exact";
  return {
    count: r.data.length,
    total: mode === "none" ? undefined : r.total,
    estimated: mode === "estimate",
    hasMore: r.hasMore ?? r.hasNext,
    nextCursor: r.nextCursor ?? null,
    prevCursor: r.prevCursor ?? null,
  };
}

/**
 * Read the API's pagination block into the driver's terms.
 *
 * The one job here that matters: `count_mode` decides whether `total` is a
 * number or an absence. Believing a `total` of 0 from a cursor walk is the
 * defect this function exists to prevent.
 */
export function fromApi(rows: number, p?: ApiPagination): PageResponse {
  const mode = p?.count_mode ?? "exact";
  return {
    count: rows,
    total: mode === "none" ? undefined : p?.total,
    estimated: mode === "estimate",
    hasMore: p?.has_more,
    nextCursor: p?.next_cursor ?? null,
    prevCursor: p?.prev_cursor ?? null,
  };
}

export interface PagerState {
  pageSize: number;
  /** 0-based, for the offset driver and for the range label under both. */
  index: number;
  cursor?: string;
  /** Cursors already visited, so Back is exact rather than recomputed. */
  stack: string[];
  last?: PageResponse;
}

export interface PagerDriver {
  readonly kind: "offset" | "keyset";
  initial(pageSize: number): PagerState;
  request(s: PagerState): PageRequest;
  absorb(s: PagerState, r: PageResponse): PagerState;
  next(s: PagerState): PagerState;
  prev(s: PagerState): PagerState;
  first(s: PagerState): PagerState;
  setPageSize(s: PagerState, pageSize: number): PagerState;
  canNext(s: PagerState): boolean;
  canPrev(s: PagerState): boolean;
}

const base = (pageSize: number): PagerState => ({ pageSize, index: 0, stack: [] });

/**
 * Today's driver. Sends `page` + `pageSize`, and knows whether a next page
 * exists from the total the list endpoint already returns.
 */
export const offsetDriver: PagerDriver = {
  kind: "offset",
  initial: base,
  request: (s) => ({ page: s.index + 1, pageSize: s.pageSize }),
  absorb: (s, r) => ({ ...s, last: r }),
  next: (s) => ({ ...s, index: s.index + 1 }),
  prev: (s) => ({ ...s, index: Math.max(0, s.index - 1) }),
  first: (s) => ({ ...s, index: 0, stack: [] }),
  setPageSize: (s, pageSize) => ({ ...base(pageSize), last: s.last }),
  canPrev: (s) => s.index > 0,
  canNext: (s) => {
    const total = s.last?.total;
    // Without a total, fall back to the honest signal: a full page probably has
    // more behind it, a short one certainly does not.
    if (total == null) return (s.last?.count ?? 0) >= s.pageSize;
    return (s.index + 1) * s.pageSize < total;
  },
};

/**
 * The driver #490 unlocks. Walks the index from where it stopped and keeps the
 * cursors it has seen so Back is a cursor rather than an arithmetic guess.
 */
export const keysetDriver: PagerDriver = {
  kind: "keyset",
  initial: base,
  request: (s) => ({ pageSize: s.pageSize, after: s.cursor }),
  absorb: (s, r) => ({ ...s, last: r }),
  next: (s) => ({
    ...s,
    index: s.index + 1,
    stack: [...s.stack, s.cursor ?? ""],
    cursor: s.last?.nextCursor ?? s.cursor,
  }),
  prev: (s) => {
    const stack = s.stack.slice(0, -1);
    const cursor = s.stack[s.stack.length - 1] || undefined;
    return { ...s, index: Math.max(0, s.index - 1), stack, cursor };
  },
  first: (s) => ({ ...s, index: 0, stack: [], cursor: undefined }),
  setPageSize: (s, pageSize) => ({ ...base(pageSize), last: s.last }),
  canPrev: (s) => s.stack.length > 0,
  // `has_more` first: the API derives it from a fetched extra row, and a
  // backwards page always carries a next cursor whether or not one follows.
  canNext: (s) => (s.last?.hasMore !== undefined ? s.last.hasMore : Boolean(s.last?.nextCursor)),
};

/**
 * Which driver to use.
 *
 * One place, so the swap when #490 lands is this function and nothing else. It
 * reads a capability rather than a build flag because the backend may gain
 * cursors for some collections before others.
 */
export function driverFor(opts?: { cursors?: boolean }): PagerDriver {
  return opts?.cursors ? keysetDriver : offsetDriver;
}

/**
 * "Rows 101–150 of about 12,480", and never a page number. Told what the rows
 * are, it reads "Showing 101–150 of about 12,480 requests", and an empty page
 * "No requests" rather than "No rows requests".
 *
 * `approximate` exists because a filtered total on a large table is an estimate
 * until somebody pays for the exact one (#490). Saying "about" is cheaper than
 * a number that quietly disagrees with the next screen.
 */
export function rangeLabel(s: PagerState, opts?: { approximate?: boolean; noun?: string }): string {
  const count = s.last?.count ?? 0;
  const noun = opts?.noun;
  if (count === 0) return noun ? t("list.range.noneOf", { noun }) : t("list.range.none");
  const vars = {
    from: s.index * s.pageSize + 1,
    to: s.index * s.pageSize + count,
    noun: noun ?? "",
  };
  const total = s.last?.total;
  if (total == null) return noun ? t("list.range.showing", vars) : t("list.range.rows", vars);
  const approx = opts?.approximate ?? s.last?.estimated ?? false;
  if (approx)
    return noun
      ? t("list.range.showingOfAbout", { ...vars, total })
      : t("list.range.rowsOfAbout", { ...vars, total });
  return noun
    ? t("list.range.showingOf", { ...vars, total })
    : t("list.range.rowsOf", { ...vars, total });
}

/**
 * The range on its own, short enough for a phone's one-row footer: "1–25 of 80", "26–50", and "" for an
 * empty page (the footer is not drawn for one).
 */
export function compactRangeLabel(s: PagerState): string {
  const count = s.last?.count ?? 0;
  if (count === 0) return "";
  const vars = { from: s.index * s.pageSize + 1, to: s.index * s.pageSize + count };
  const total = s.last?.total;
  if (total == null) return t("list.range.span", vars);
  return s.last?.estimated
    ? t("list.range.spanOfAbout", { ...vars, total })
    : t("list.range.spanOf", { ...vars, total });
}
