# Query API — Search, Filter, Sort & Pagination

How the list/collection endpoints (`GET /<resource>`) accept query-string parameters
to filter, search, sort and paginate results.

> **Where this comes from:** all parsing lives in the upstream `backbone-orm` crate, not in
> this service. Source of truth:
> - [`filter/parser.rs`](../../../modules/backbone-framework/backbone-orm/src/filter/parser.rs) — query-string → `QueryFilter`
> - [`filter/types.rs`](../../../modules/backbone-framework/backbone-orm/src/filter/types.rs) — operator keywords
> - [`filter/condition.rs`](../../../modules/backbone-framework/backbone-orm/src/filter/condition.rs) — SQL generation
> - [`filter/query.rs`](../../../modules/backbone-framework/backbone-orm/src/filter/query.rs) — WHERE / ORDER BY assembly
>
> Don't edit `modules/*` here — fix upstream and re-sync.

---

## 1. Filtering

### Plain equality (no brackets)

```
?status=active
?owner_id=42
```

`field=value` → `field = $1`. Any query key that isn't a reserved word (see §5) is treated as
an equality filter on that column.

> ⚠️ `?status=active,pending` is **not** an `IN`. Without brackets the comma is split but only the
> first value is used. Use `status[in]=active,pending` for set membership.

### Operator syntax (brackets)

```
?field[operator]=value
```

| Operator              | Accepted keyword(s)           | SQL                   | Example                     |
| --------------------- | ----------------------------- | --------------------- | --------------------------- |
| Equal                 | `eq`, `where` (or no bracket) | `=`                   | `age[eq]=30`                |
| Not equal             | `ne`, `noteq`                 | `!=`                  | `status[ne]=closed`         |
| Greater than          | `gt`                          | `>`                   | `price[gt]=100`             |
| Greater or equal      | `gte`, `gteq`                 | `>=`                  | `price[gte]=100`            |
| Less than             | `lt`                          | `<`                   | `price[lt]=100`             |
| Less or equal         | `lte`, `lteq`                 | `<=`                  | `price[lte]=100`            |
| Like                  | `like`                        | `LIKE`                | `name[like]=%jo%`           |
| Case-insensitive like | `ilike`                       | `ILIKE`               | `name[ilike]=%jo%`          |
| Not like              | `notlike`                     | `NOT LIKE`            | `name[notlike]=%test%`      |
| Contains              | `contain`                     | `LIKE %value%`        | `name[contain]=jo`          |
| Not contains          | `notcontain`                  | `NOT LIKE %value%`    | `name[notcontain]=spam`     |
| Starts with           | `startwith`, `startswith`     | `LIKE value%`         | `name[startwith]=jo`        |
| Ends with             | `endwith`, `endswith`         | `LIKE %value`         | `email[endwith]=@x.com`     |
| In list               | `in`                          | `IN (...)`            | `status[in]=active,pending` |
| Not in list           | `notin`                       | `NOT IN (...)`        | `status[notin]=closed,void` |
| Between               | `between`                     | `BETWEEN a AND b`     | `age[between]=18,65`        |
| Not between           | `notbetween`                  | `NOT BETWEEN a AND b` | `age[notbetween]=18,65`     |
| Is null               | `isnull`                      | `IS NULL`             | `deleted_at[isnull]=1`      |
| Is not null           | `isnotnull`                   | `IS NOT NULL`         | `approved_at[isnotnull]=1`  |
| OR group              | `or`, `orwhere`               | OR-joined condition   | `name[or]=jo`               |

### ⚠️ Footguns

- **An unknown operator is refused.** `[neq]`, `[contains]`, `[==]`, `[gt_eq]` are _not_ valid
  keywords. The service answers `400` with an `invalid_query` violation whose `path` is the
  parameter as sent (for example `priority[neq]`) and whose `params` hold `parameter` and `reason`;
  it no longer drops the condition and returns unfiltered rows. The same applies to a key that is not a
  field, a `sort_by` column that does not exist, a non-numeric `page` or `limit`, a `sort_order` other
  than `asc` or `desc`, and an unknown `include`. Use the exact keywords above (`ne`, `contain`, …).
- **`in` / `between` need commas.** `status[in]=active,pending`, `age[between]=18,65`.
  `between` uses exactly the first two values.
- **`isnull` / `isnotnull`** take no real value — pass any placeholder (`=1`).
- Conditions on multiple fields are **AND**-ed by default. Use `[or]` to OR a condition in.

---

## 2. Full-text search

```
?search=john
?search=john&searchfields=name,email
```

- `search=<term>` runs `ILIKE '%term%'` across the entity's **default searchable columns**
  (each entity declares these via `search_fields()` in its schema; injected automatically —
  see [`repository.rs:234`](../../../modules/backbone-framework/backbone-orm/src/repository.rs#L234)).
- `searchfields=<a,b,c>` overrides which columns are searched.
- Multiple fields are OR-joined: `(name ILIKE %term% OR email ILIKE %term%)`.

> ⚠️ If an entity has no default `search_fields()` **and** you don't pass `searchfields=`,
> `search=` matches nothing (the search clause is skipped entirely).
> `search` differs from `field[contain]=` — `search` spans several columns at once;
> `contain` targets one named column.

---

## 3. Sorting

Three equivalent forms; all support **multiple sort keys** with mixed directions
(they append to one `ORDER BY a ASC, b DESC, …`).

| Form                                      | Example                                      | Notes                  |
| ----------------------------------------- | -------------------------------------------- | ---------------------- |
| Bracket — field outside, `orderby` inside | `name[orderby]=asc&created_at[orderby]=desc` | direction in the value |
| Comma list (`sort=` or `orderby=`)        | `sort=name,-created_at`                      | `-` prefix = DESC      |
| Single field                              | `sort=name`                                  | defaults to ASC        |

> ⚠️ The bracket form is `field[orderby]=dir`, **not** `sort[field]=dir`. `sort[field]=asc`
> is parsed as field=`sort`, operator=`field` → unknown operator → ignored.
>
> ⚠️ `?sort_by=…&sort_order=…` (the `ListQueryParams` HTTP fields) are **deserialized but never
> applied** — they don't sort. Use `sort=` / `orderby=` / `field[orderby]=`.

---

## 4. Pagination

Two ways to page. **Use cursors** for anything a user can scroll deep into —
offset paging pays for every row before the window (page 25,000 of clock
events discards ~1.25M rows to return 50); a cursor walk starts at the last
row's position, so the deep page costs what page 1 costs.

### 4a. Offset paging (page numbers)

| Parameter                                       | Effect                        |
| ----------------------------------------------- | ----------------------------- |
| `page=<n>`                                      | Page number (1-based)         |
| `pagesize=<n>` / `perpage=<n>` / `per_page=<n>` | Items per page (sets `limit`) |
| `limit=<n>`                                     | Max rows returned             |
| `offset=<n>`                                    | Rows to skip                  |

Use either `page` + `pagesize` **or** `limit` + `offset`. Non-numeric values
are ignored.

### 4b. Cursor paging (keyset)

| Parameter         | Effect                                                                 |
| ----------------- | ---------------------------------------------------------------------- |
| `after=<cursor>`  | Next page, strictly after this position in the requested order         |
| `before=<cursor>` | Previous page (the query walks backwards, the rows still read forward) |
| `estimate=1`      | (either mode) Replace the exact total with the planner's row estimate  |

The cursor is an **opaque string** from the previous response — pass it back
verbatim, never construct or parse one. A cursor is only meaningful for the
sort it was issued in: replaying it against a different `orderby` is refused
with `cursor refused: ...`.

The response's `pagination` object grows beside the rows:

```json
"pagination": {
  "page": 1, "per_page": 50, "total": 0, "total_pages": 0,
  "count_mode": "none",
  "has_more": true,
  "next_cursor": "eyJ2IjoxLCJmIjpb...",
  "prev_cursor": "eyJ2IjoxLCJmIjpb..."
}
```

- `next_cursor` — present while another page follows (and always on a
  backwards page). `null`/absent means the walk is done.
- `prev_cursor` — the position of this page's first row, for `before=`.
- `has_more` — from the fetched extra row, never from a count.
- `count_mode` — `"exact"` (offset mode: counted, as before), `"estimate"`
  (`estimate=1`: the planner's number, cheap, approximate), or `"none"` (a
  cursor walk: no count was run — `total` is 0 and MEANS "not counted", not
  "empty"). The exact figure for a filtered set is the separate
  [count endpoint](#) (`/count`).
- A page-mode list that carries an `orderby` also hands out `next_cursor`,
  so a screen can start a keyset walk from a page-1 fetch.

**Which columns page well:** exact deep paging needs the sort to be
index-backed. Sort on the table's indexed columns (nearly always:
`id`, timestamps like `created_at`/`punched_at`, and the foreign keys the
screen filters on) and the cursor rides the index. Sorting on an unindexed
column still pages correctly, but each page sorts the filtered set — offer
such sorts as page-local (client-side) instead. NULLs do not key a cursor:
if a sort column is NULL at a page boundary, that side's cursor is omitted.

---

## 5. Reserved / special parameters

These keys are **not** treated as column filters:

| Key                                                          | Purpose                                                                                 |
| ------------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| `orderby`, `sort`                                            | Sorting (§3)                                                                            |
| `search`                                                     | Full-text search term (§2)                                                              |
| `searchfields`                                               | Columns to search (§2)                                                                  |
| `limit`, `offset`, `page`, `pagesize`, `perpage`, `per_page` | Pagination (§4a)                                                                        |
| `after`, `before`, `estimate`                                | Cursor paging (§4b)                                                                     |
| `fields`, `include`, `with`                                  | Reserved (skipped by the filter parser)                                                 |
| `__base_condition`                                           | Internal — raw SQL ANDed to every query (soft-delete / tenant scoping); not for clients |

---

## 6. Worked examples

```http
# Active products priced over 100, newest first, page 2
GET /products?status=active&price[gte]=100&sort=-created_at&page=2&pagesize=20

# Search products by name, only active ones
GET /products?search=widget&is_active[eq]=true

# Products in a set of categories, sorted by name asc then price desc
GET /products?category[in]=tools,parts&name[orderby]=asc&price[orderby]=desc

# Records created in a date range that haven't been deleted
GET /records?created_at[between]=2026-01-01,2026-06-01&deleted_at[isnull]=1
```

---

## 7. Notes & safety

- Field names are **sanitized** and (when an allow-list is configured) validated against it;
  unknown/invalid fields are silently skipped rather than erroring.
- All values are passed as **bound parameters** (`$1`, `$2`, …) — no string interpolation, so the
  filter layer is not SQL-injectable. `__base_condition` is the only raw-SQL path and is
  server-internal.
- Custom enum columns auto-normalize `PascalCase` → `snake_case` values.
- Audit timestamp fields stored in `metadata` JSONB are rewritten to the correct SQL expression
  automatically.
