/**
 * Shared pagination types.
 *
 * @module shared/types/pagination
 */

/** Generic paginated response envelope. */
export interface PaginatedResponse<T> {
  data: T[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  hasNext: boolean;
  hasPrev: boolean;
  // Present when the list was served in keyset mode (after=/before=):
  // hasMore is authoritative over nextCursor's presence (a backwards page
  // always carries a cursor); countMode 'none' means total was not counted.
  nextCursor?: string;
  prevCursor?: string;
  hasMore?: boolean;
  countMode?: 'exact' | 'estimate' | 'none';
}

/** Common list query parameters. */
export interface PaginationParams {
  page?: number;
  limit?: number;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
  search?: string;
  // Keyset paging: pass the cursor the previous page carried. ask for
  // estimate counting instead of exact when the walk is long.
  after?: string;
  before?: string;
  estimate?: boolean;
}
