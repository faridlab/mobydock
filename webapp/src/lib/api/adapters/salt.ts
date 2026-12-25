import { isHTTPError, type KyInstance } from "ky";
import {
  type SessionAdapter,
  type SessionProfile,
  UnsupportedOperation,
  type WireAdapter,
  type WireRequest,
} from "./types";

/**
 * A salt-laravel backend: Laravel with Passport bearer tokens, the generic `ApiResourcesController` at
 * `/api/v1/{collection}`, and laravel-search-query filters on every model (`field[op]=value`).
 *
 * The generated clients are Backbone-shaped (`/api/v1/<module>/<collection>[/…]`, `field[op]=value`, `page`,
 * `limit`, `{ success, data, meta }`), so this adapter translates at the transport. What
 * salt-laravel does was read from its source (salt-laravel `routes/api.php`, `Controllers/Traits`, and
 * laravel-search-query `Filters`); `docs/reference/transport-adapters.md` records it.
 *
 * Paths. Salt has no module segment. Contracts generated with an empty module already call
 * `/api/v1/<collection>[/…]`; a module the contracts were generated under is named with `setSaltModules` and
 * dropped (`/api/v1/<module>/<collection>` → `/api/v1/<collection>`). The collection is the one the generated client
 * spells unless `registerSaltCollections` names it otherwise (a salt collection is the model's route key, e.g.
 * `categories`, `product_variant_items`, `notificationTemplates`).
 */

const MAX_PAGE_SIZE = 100; // the generic index clamps `limit` to 100

/** The module segments generated clients put before a collection, which salt does not have. */
const MODULES = new Set<string>();

/** Name the modules the contracts were generated under, so their segment is dropped from each path. */
export function setSaltModules(modules: readonly string[]): void {
  MODULES.clear();
  for (const m of modules) MODULES.add(m);
}

/** Generated `<module>/<collection>` (or a bare `<collection>`) → the salt collection it lives at. */
const COLLECTIONS: Record<string, string> = {};

/** Name the salt collection a generated collection lives at, where the two are spelt apart. */
export function registerSaltCollections(map: Record<string, string>): void {
  Object.assign(COLLECTIONS, map);
}

/** The salt collection of a generated one: the map's entry, else the collection as the client spells it. */
export function resolveSaltCollection(
  module: string,
  collection: string,
  map: Readonly<Record<string, string>> = COLLECTIONS,
): string {
  return map[`${module}/${collection}`] ?? map[collection] ?? collection;
}

/**
 * Fields a salt model filters with a method of its own, by salt collection. laravel-search-query hands such a
 * method the query parameter exactly as it came, so the method reads `field=value` (often a comma list it splits)
 * and cannot read `field[in][]=a`: PHP sees an array where the method expects a string.
 */
const METHOD_FILTERS = new Map<string, ReadonlySet<string>>();

/**
 * Name the fields a salt model filters with a method of its own (`public function tracking_status($query, $value)`
 * on the model), per salt collection: `{ transactions: ["tracking_status"] }`. On those fields an equality goes as
 * `field=value` and a list as `field=a,b`, the comma list such a method takes; any other operator is refused,
 * since only the method knows what its value means. Each call replaces what a collection had.
 */
export function setSaltMethodFilters(map: Readonly<Record<string, readonly string[]>>): void {
  for (const [collection, fields] of Object.entries(map)) {
    METHOD_FILTERS.set(collection, new Set(fields));
  }
}

/** Forget every method filter (a test seam). */
export function resetSaltMethodFilters(): void {
  METHOD_FILTERS.clear();
}

// Query keys of the Backbone list wire that are not column filters.
const RESERVED = new Set([
  "page",
  "limit",
  "search",
  "searchfields",
  "sort",
  "sort_by",
  "sort_order",
  "include",
  "fields",
  "after",
  "before",
  "estimate",
]);

/** A Backbone filter operator → laravel-search-query's spelling, and whether its value is a list. */
const OPERATORS: Readonly<Record<string, { op: string; list?: true; flag?: true }>> = {
  eq: { op: "eq" },
  where: { op: "eq" },
  ne: { op: "notEq" },
  noteq: { op: "notEq" },
  gt: { op: "gt" },
  gte: { op: "gtEq" },
  gteq: { op: "gtEq" },
  lt: { op: "lt" },
  lte: { op: "ltEq" },
  lteq: { op: "ltEq" },
  // `like` and `notlike` take the pattern as written (a Backbone caller writes the wildcards); `ilike`,
  // `contain` and `notcontain` wrap the value in wildcards themselves, so one written around it is taken off.
  like: { op: "like" },
  notlike: { op: "notlike" },
  ilike: { op: "ilike" },
  contain: { op: "contain" },
  notcontain: { op: "notcontain" },
  startwith: { op: "startwith" },
  endwith: { op: "endwith" },
  in: { op: "in", list: true },
  notin: { op: "notin", list: true },
  between: { op: "between", list: true },
  notbetween: { op: "notbetween", list: true },
  isnull: { op: "isnull", flag: true },
  isnotnull: { op: "isnotnull", flag: true },
};

const bare = (v: string): string => v.replace(/^%/, "").replace(/%$/, "");

/**
 * Backbone list query → laravel-search-query (`field[op]=v`, `field[in][]=a`, `orderby[field]=dir`); `fields` is
 * dropped. A related record's column (`rel.col[eq]=v`) becomes `relationship[rel][col]=v`. `methodFields` are
 * filtered by a model method of their own (`setSaltMethodFilters`), which takes the value
 * as written: `field=v` for an equality, `field=a,b` for a list.
 */
export function translateSaltQuery(
  from: URLSearchParams,
  methodFields: ReadonlySet<string> = new Set(),
): URLSearchParams {
  const out = new URLSearchParams();
  const sorts: [string, "asc" | "desc"][] = [];
  let sortBy: string | null = null;
  let sortOrder: "asc" | "desc" = "asc";
  const dir = (v: string): "asc" | "desc" => (v.toLowerCase() === "desc" ? "desc" : "asc");

  for (const [key, value] of from) {
    const bracket = key.match(/^([^[\]]+)\[([a-z]+)\]$/);
    if (bracket) {
      const [, field, op] = bracket;
      if (op === "orderby") {
        sorts.push([field, dir(value)]);
        continue;
      }
      // A related record's column, spelt with a dot (`showcases.showcase_id`, a relation path before the last
      // dot): laravel-search-query keeps the rows that have a related record with that value,
      // `relationship[showcases][showcase_id]=v`. It matches by equality only.
      const dot = field.lastIndexOf(".");
      if (dot > 0 && dot < field.length - 1) {
        const values = op === "in" ? value.split(",") : [value];
        if ((op !== "eq" && op !== "where" && op !== "in") || values.length !== 1) {
          throw new UnsupportedOperation(
            `Filter [${op}] on ${field} has no equivalent: a salt-laravel API filters a related record's column by one value, by equality.`,
          );
        }
        out.append(`relationship[${field.slice(0, dot)}][${field.slice(dot + 1)}]`, values[0]);
        continue;
      }
      if (methodFields.has(field)) {
        if (op !== "eq" && op !== "where" && op !== "in") {
          throw new UnsupportedOperation(
            `Filter operator [${op}] on ${field} has no equivalent: the service filters ${field} with a method of its own, which takes one value or a comma list.`,
          );
        }
        out.append(field, value);
        continue;
      }
      const mapped = OPERATORS[op];
      if (!mapped) {
        throw new UnsupportedOperation(
          `Filter operator [${op}] has no equivalent on a salt-laravel API (laravel-search-query offers eq, notEq, gt, gtEq, lt, ltEq, like, ilike, contain, notcontain, startwith, endwith, notlike, in, notin, between, notbetween, isnull and isnotnull).`,
        );
      }
      if (mapped.flag) out.append(`${field}[${mapped.op}]`, "1");
      else if (mapped.list) {
        // A single value is taken whole by `whereIn` (`(array) "a,b"` is one value), so a list goes as items.
        for (const item of value.split(",")) out.append(`${field}[${mapped.op}][]`, item);
      } else if (mapped.op === "ilike" || mapped.op === "contain" || mapped.op === "notcontain") {
        out.append(`${field}[${mapped.op}]`, bare(value));
      } else out.append(`${field}[${mapped.op}]`, value);
      continue;
    }
    switch (key) {
      case "page":
        out.set("page", value);
        break;
      case "limit":
        out.set("limit", String(Math.min(Number(value) || MAX_PAGE_SIZE, MAX_PAGE_SIZE)));
        break;
      case "search":
        out.set("search", value);
        break;
      case "sort":
        for (const part of value.split(",").filter(Boolean)) {
          sorts.push(part.startsWith("-") ? [part.slice(1), "desc"] : [part, "asc"]);
        }
        break;
      case "sort_by":
        sortBy = value;
        break;
      case "sort_order":
        sortOrder = dir(value);
        break;
      case "include":
        // Eager-loads each named relation (`relationship[]=category`).
        for (const name of value.split(",").filter(Boolean)) out.append("relationship[]", name);
        break;
      case "fields":
        // A projection is a speed-up only, and salt selects the names as columns as they come: the engine's names
        // (written for a camelCase API, and naming relations too) would be refused as unknown columns.
        break;
      case "after":
      case "before":
        throw new UnsupportedOperation("Paging by cursor is not offered by a salt-laravel API.");
      case "searchfields": // salt's search covers every column of the table
      case "estimate": // no count-estimate mode
        break;
      default:
        if (!RESERVED.has(key)) out.append(key, value); // plain `field=value` is equality
    }
  }
  if (sortBy) sorts.push([sortBy, sortOrder]);
  for (const [field, d] of sorts) out.set(`orderby[${field}]`, d);
  return out;
}

/** A rewritten request: the method, the path after the collection, and the body when it changes. */
interface Tail {
  method: string;
  tail: string;
  /** The ids a batch call carried, which salt takes as `selected`. */
  selected?: true;
  /** An import's body, whose `updateExisting` salt services read as `update_existing`. */
  importBody?: true;
}

const RESERVED_TAIL = new Set([
  "trash",
  "count",
  "aggregate",
  "empty",
  "upsert",
  "bulk",
  "delete",
  "restore",
  "import",
  "export",
  "report",
]);

/**
 * Backbone sub-path → salt's generic routes. Salt names a batch by a word in the id's place: `selected` (the ids in
 * the body's `selected`) or `all`. Anything else is refused.
 */
export function mapSaltTail(method: string, tail: string): Tail {
  const m = method.toUpperCase();
  if (tail === "") {
    if (m === "GET" || m === "POST") return { method: m, tail };
    throw new UnsupportedOperation(
      `${m} on a whole collection is not offered by a salt-laravel API.`,
    );
  }
  if (m === "GET" && tail === "/trash") return { method: m, tail };
  if (m === "GET" && tail === "/report") return { method: m, tail };
  // Salt's generic import and export routes exist; what they do is the service's (see the docs).
  if (m === "POST" && (tail === "/import" || tail === "/export")) return { method: m, tail };
  // A spreadsheet import through a service that adds these routes for the collections it takes (see the docs): the
  // column template, the check of every row, and the apply. Salt-laravel has none of its own; elsewhere they answer
  // 404 and the import dialog says so.
  if (m === "GET" && tail === "/import/template") return { method: m, tail };
  if (m === "POST" && (tail === "/import/check" || tail === "/import/apply"))
    return { method: m, tail, importBody: true };
  // Batches.
  if (m === "POST" && tail === "/delete/bulk")
    return { method: "DELETE", tail: "/selected", selected: true };
  if (m === "POST" && tail === "/restore/bulk")
    return { method: "POST", tail: "/selected/restore", selected: true };
  if (m === "POST" && tail === "/restore/all") return { method: "POST", tail: "/all/restore" };
  if (m === "DELETE" && tail === "/trash/bulk")
    return { method: "DELETE", tail: "/selected/delete", selected: true };
  if (m === "DELETE" && tail === "/empty") return { method: "DELETE", tail: "/all/delete" };
  // One field set across a selection, with its dry run first. Salt-laravel has no such route of its own; a service
  // that adds them (`PATCH /selected/patch`, `POST /selected/preview`) takes it, and on one that does not the preview
  // answers 404, which the bulk-edit dialog reads as "this list takes no bulk edit".
  if (m === "PATCH" && tail === "/bulk")
    return { method: "PATCH", tail: "/selected/patch", selected: true };
  if (m === "POST" && tail === "/bulk/preview")
    return { method: "POST", tail: "/selected/preview", selected: true };

  if (tail === "/trash/count" || tail === "/count") {
    throw new UnsupportedOperation(
      "A salt-laravel API has no count route; a list's meta carries the count.",
    );
  }

  const one = tail.match(/^\/([^/]+)$/);
  if (one && !RESERVED_TAIL.has(one[1])) {
    if (m === "GET" || m === "PUT" || m === "PATCH" || m === "DELETE") return { method: m, tail };
    throw new UnsupportedOperation(`${m} on a single record is not offered by a salt-laravel API.`);
  }
  const restore = tail.match(/^\/([^/]+)\/restore$/);
  if (restore && m === "POST") return { method: m, tail };
  const deleted = tail.match(/^\/(?:trash\/([^/]+)|([^/]+)\/deleted)$/);
  if (deleted && m === "GET") return { method: m, tail: `/${deleted[1] ?? deleted[2]}/trashed` };
  const forced = tail.match(/^\/trash\/([^/]+)$/);
  if (forced && m === "DELETE") return { method: "DELETE", tail: `/${forced[1]}/delete` };

  throw new UnsupportedOperation(
    `${m} ${tail} has no equivalent on a salt-laravel API (it offers list, show, create, update, patch, delete, trash, restore, hard delete, the same by selected ids or all, import, export and report).`,
  );
}

const PATH = /^\/api\/v1\/([^/]+)(\/[^?]*)?$/;

/** `{ ids, ...rest }` (the Backbone batch body) → `{ selected, ...rest }` (salt's): a bulk edit keeps its `patch`. */
function selectedBody(body: BodyInit | null | undefined): BodyInit | null | undefined {
  if (typeof body !== "string") return body;
  try {
    const parsed = JSON.parse(body) as { ids?: unknown };
    if (parsed && Array.isArray(parsed.ids)) {
      const { ids, ...rest } = parsed;
      return JSON.stringify({ selected: ids, ...rest });
    }
  } catch {
    // not JSON: sent as it is
  }
  return body;
}

/** `{ rows, updateExisting }` (the import dialog's body) → `{ rows, update_existing }`. */
function importBody(body: BodyInit | null | undefined): BodyInit | null | undefined {
  if (typeof body !== "string") return body;
  try {
    const { updateExisting, ...rest } = JSON.parse(body) as { updateExisting?: unknown };
    return JSON.stringify({ ...rest, update_existing: updateExisting === true });
  } catch {
    return body;
  }
}

/** Rewrite one generated request into the salt form. */
export function rewriteSalt(req: WireRequest): WireRequest {
  const method = req.init.method ?? "GET";
  const u = new URL(req.url, window.location.origin);
  const match = u.pathname.match(PATH);
  if (!match) return req; // not a generated resource URL: leave it alone
  let [, collection, tail = ""] = match;
  let module = "";
  if (MODULES.has(collection)) {
    const rest = tail.match(/^\/([^/]+)(\/.*)?$/);
    if (!rest) return req;
    module = collection;
    collection = rest[1];
    tail = rest[2] ?? "";
  }
  const mapped = mapSaltTail(method, tail);
  const salt = resolveSaltCollection(module, collection);
  u.pathname = `/api/v1/${salt}${mapped.tail}`;
  u.search = translateSaltQuery(u.searchParams, METHOD_FILTERS.get(salt))
    .toString()
    .replace(/%5B/gi, "[")
    .replace(/%5D/gi, "]");
  const init: RequestInit = { ...req.init, method: mapped.method };
  if (mapped.selected) init.body = selectedBody(req.init.body);
  if (mapped.importBody) init.body = importBody(req.init.body);
  return { url: u.toString(), init };
}

interface SaltMeta {
  recordsTotal?: number;
  recordsFiltered?: number;
}

/**
 * The size of a list, from salt's two counts. `recordsFiltered` falls back to the table's whole count when a filter
 * matches nothing (`count() ?: total`), so a page that is the first and holds no rows is an empty list, and a short
 * page closes the count where the filtered number would be larger than the rows can be.
 */
export function saltTotal(meta: SaltMeta, rows: number, page: number, limit: number): number {
  const reported = meta.recordsFiltered ?? meta.recordsTotal ?? rows;
  const before = (page - 1) * limit;
  if (rows === 0 && page <= 1) return 0;
  if (rows < limit) return Math.min(reported, before + rows);
  return reported;
}

export const saltWire: WireAdapter = {
  name: "salt",
  credentials: "same-origin", // a bearer token, no cookies

  request: rewriteSalt,

  // Salt answers `{ app, status, code, message, errors, data, meta: { recordsTotal, recordsFiltered } }`; the
  // generated client reads `{ success, data, meta: { total, page, limit, total_pages } }`.
  async response(res, req) {
    const text = await res.text();
    const headers = new Headers(res.headers);
    headers.delete("content-length");
    const pass = () =>
      new Response(text || null, { status: res.status, statusText: res.statusText, headers });
    if (!text) return pass();
    let body: Record<string, unknown>;
    try {
      body = JSON.parse(text) as Record<string, unknown>;
    } catch {
      return pass();
    }
    if (!body || typeof body !== "object" || Array.isArray(body) || "success" in body)
      return pass();
    if (!("data" in body)) return pass();

    let envelope: Record<string, unknown> = { success: true, data: body.data };
    if (Array.isArray(body.data)) {
      const params = new URL(req.url, window.location.origin).searchParams;
      const page = Math.max(1, Number(params.get("page")) || 1);
      const limit = Math.min(Number(params.get("limit")) || 25, MAX_PAGE_SIZE);
      const total = saltTotal((body.meta as SaltMeta) ?? {}, body.data.length, page, limit);
      envelope = {
        success: true,
        data: body.data,
        meta: {
          total,
          page,
          limit,
          total_pages: Math.max(1, Math.ceil(total / limit)),
          count_mode: "exact",
        },
      };
    }
    headers.set("content-type", "application/json");
    return new Response(JSON.stringify(envelope), {
      status: res.status,
      statusText: res.statusText,
      headers,
    });
  },
};

/* ----------------------------------------------------------------------------------------------------------
 * Session: the Passport auth routes salt-laravel applications share (`AuthController`).
 * ------------------------------------------------------------------------------------------------------- */

/**
 * Where the service's auth routes are, relative to the API base. The defaults are the `AuthController` routes a
 * salt-laravel application serves under `/api/v1/user`. `refresh` is a route that trades the current bearer token for
 * a new one; without it a session ends when its token does.
 */
export interface SaltAuthPaths {
  login: string;
  profile: string;
  logout: string;
  refresh?: string;
  /** The route that emails a password-reset link to the address it is sent (`POST { email }`). */
  forgot?: string;
  /** The route that sets a new password from a reset link (`POST { token, email, password, password_confirmation }`). */
  reset?: string;
  /**
   * A route that answers the signed-in account with its roles' names, `{id}` standing for the account's id (e.g.
   * `api/v1/users/{id}?relationship[]=roles.role`). Some applications send the profile's roles as the pivot rows of
   * `model_has_roles` (a `role_id`, no name); with this named, the names are read from it when the profile gave none.
   */
  roles?: string;
}

const DEFAULT_AUTH_PATHS: SaltAuthPaths = {
  login: "api/v1/user/login",
  profile: "api/v1/user/profile",
  logout: "api/v1/user/logout",
  forgot: "api/v1/user/forgot",
  reset: "api/v1/user/reset-password",
};

const AUTH_PATHS: SaltAuthPaths = { ...DEFAULT_AUTH_PATHS };

/** Point the session at auth routes spelt otherwise, or name the route that trades a token (`refresh`). */
export function setSaltAuthPaths(paths: Partial<SaltAuthPaths>): void {
  Object.assign(AUTH_PATHS, paths);
}

/** Back to salt's usual routes, with no refresh route (a test seam). */
export function resetSaltAuthPaths(): void {
  for (const key of Object.keys(AUTH_PATHS)) delete AUTH_PATHS[key as keyof SaltAuthPaths];
  Object.assign(AUTH_PATHS, DEFAULT_AUTH_PATHS);
}

/**
 * Permissions a role holds on the client beyond the ones the service lists for it, by role name, spelt as salt spells
 * them (`products.read.*`). For a service whose guards let a role through by its name (an `admin` may change the
 * catalog without holding `products.update.*`), so the screens it lets that role use are shown to it. They are added
 * to the profile's own list and mapped with it; a profile that sends no list keeps none.
 */
const ROLE_GRANTS = new Map<string, readonly string[]>();

/** Name the permissions each role holds on the client beyond its listed ones (see `ROLE_GRANTS`). */
export function setSaltRoleGrants(grants: Readonly<Record<string, readonly string[]>>): void {
  ROLE_GRANTS.clear();
  for (const [role, permissions] of Object.entries(grants)) ROLE_GRANTS.set(role, permissions);
}

/** No role holds more than the service lists (a test seam). */
export function resetSaltRoleGrants(): void {
  ROLE_GRANTS.clear();
}

/** The generated action a salt ability stands for. Salt's `destroy` is the soft delete, its `delete` the hard one. */
const ABILITY_ACTION: Readonly<Record<string, string>> = {
  "*": "*",
  read: "read",
  create: "create",
  update: "update",
  destroy: "delete",
  delete: "purge",
  restore: "restore",
};

/** One generated entity name from a table (`product_variant_items` → `product_variant_item`): regular plurals only. */
export function entityOfTable(table: string): string {
  if (table === "*") return "*";
  const words = table
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .toLowerCase()
    .replace(/-/g, "_")
    .split("_");
  const last = words.pop() ?? "";
  const singular = /[^aeiou]ies$/.test(last)
    ? `${last.slice(0, -3)}y`
    : /(?:ss|x|z|ch|sh)es$/.test(last)
      ? last.slice(0, -2)
      : /[^s]s$/.test(last)
        ? last.slice(0, -1)
        : last;
  return [...words, singular].join("_");
}

/**
 * The permission set a salt caller holds, in the spelling the generated contracts gate on (`entity:action`) AND in
 * salt's own, so a screen of the product's own can ask `can("reports.read.sales")` too.
 *
 * A salt (spatie) permission is `<table>.<ability>.<scope>`, any part of which may be `*`; the generic controller
 * checks `<table>.<ability>.*`. `read`, `create`, `update` and `restore` keep their name, `destroy` (the soft
 * delete) is `delete` and `delete` (the hard delete) is `purge`; `*.*.*` is `*:*`. A permission whose scope is
 * narrower than `*` (`categories.read.index`) still opens the list's read: the engine has no finer read. Any other
 * ability (`trash`, `report`, `approve`) stays in its raw spelling only.
 */
export function mapSaltPermissions(raw: readonly string[]): string[] {
  const out = new Set<string>(raw);
  for (const permission of raw) {
    const [table, ability] = permission.split(".");
    if (!table || !ability) continue;
    const action = ABILITY_ACTION[ability];
    if (!action) continue;
    out.add(`${entityOfTable(table)}:${action}`);
  }
  return [...out];
}

interface SaltUser {
  id: string | number;
  name?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  username?: string | null;
  email: string;
  /**
   * Spatie roles, as models (`{ name }`), names, or the pivot rows of `model_has_roles` (`{ role_id }`, no name),
   * which some applications return; a row with no name gives no role.
   */
  roles?: (string | { name?: string; role?: { name?: string } })[];
}

type SaltRole = NonNullable<SaltUser["roles"]>[number];

/** The names of the roles a profile names; a pivot row with no name gives none. */
const roleNamesOf = (roles: readonly SaltRole[] | undefined): string[] =>
  (roles ?? [])
    .map((r) => (typeof r === "string" ? r : (r?.name ?? r?.role?.name ?? "")))
    .filter(Boolean);

/**
 * The names of the signed-in account's roles, read from the route `setSaltAuthPaths({ roles })` names. A service that
 * refuses it (403) or does not have it (404) gives none, as the profile did; any other failure (a 429, a 5xx, no
 * connection) is the session's to judge, so it is thrown.
 */
async function lookUpRoleNames(http: KyInstance, path: string, id: string): Promise<string[]> {
  try {
    const res = await http
      .get(path.replace("{id}", encodeURIComponent(id)))
      .json<{ data?: { roles?: SaltRole[] } }>();
    return roleNamesOf(res.data?.roles);
  } catch (err) {
    if (isHTTPError(err) && (err.response.status === 403 || err.response.status === 404)) return [];
    throw err;
  }
}

/**
 * Salt keeps a Passport personal access token: one bearer token, kept across reloads. Where the service names a
 * route that trades it for a new one (`setSaltAuthPaths({ refresh })`), a 401 trades it (`refresh: "token"`);
 * otherwise a 401 ends the session.
 *
 * `GET /auth/profile` answers the user (with its roles) in `data` and every permission the account holds, by name,
 * in `permissions` beside it. A service that sends no `permissions` key leaves the profile's list ABSENT (not empty).
 */
export const saltSession: SessionAdapter = {
  name: "salt",
  get refresh() {
    return AUTH_PATHS.refresh ? "token" : "none";
  },

  async exchange(http) {
    if (!AUTH_PATHS.refresh) throw new Error("no refresh route is named for this salt service");
    const res = await http
      .post(AUTH_PATHS.refresh)
      .json<{ data: { token: { access_token: string } | string } }>();
    const token = res.data.token;
    return typeof token === "string" ? token : token.access_token;
  },

  async login(http, email, password, remember) {
    const res = await http
      .post(AUTH_PATHS.login, { json: { email, password, remember_me: remember } })
      .json<{ data: { token: { access_token: string } | string } }>();
    const token = res.data.token;
    return typeof token === "string" ? token : token.access_token;
  },

  async profile(http): Promise<SessionProfile> {
    const res = await http
      .get(AUTH_PATHS.profile)
      .json<{ data: SaltUser; permissions?: string[] }>();
    const user = res.data;
    const full = [user.first_name, user.last_name].filter(Boolean).join(" ");
    let roles = roleNamesOf(user.roles);
    // Roles that came as pivot rows with no name are named by the route the product points at, if it named one.
    if (roles.length === 0 && (user.roles?.length ?? 0) > 0 && AUTH_PATHS.roles) {
      roles = await lookUpRoleNames(http, AUTH_PATHS.roles, String(user.id));
    }
    const listed = Array.isArray(res.permissions);
    const granted = roles.flatMap((role) => ROLE_GRANTS.get(role) ?? []);
    return {
      id: String(user.id),
      name: user.name || full || user.username || user.email,
      email: user.email,
      roles: roles.length > 0 || listed ? roles : ["member"],
      ...(listed
        ? { permissions: mapSaltPermissions([...(res.permissions as string[]), ...granted]) }
        : {}),
    };
  },

  async forgotPassword(http, email) {
    if (!AUTH_PATHS.forgot)
      throw new Error("no password-reset route is named for this salt service");
    await http.post(AUTH_PATHS.forgot, { json: { email } });
  },

  async resetPassword(http, body) {
    if (!AUTH_PATHS.reset)
      throw new Error("no password-reset route is named for this salt service");
    await http.post(AUTH_PATHS.reset, {
      json: {
        token: body.token,
        email: body.email,
        password: body.password,
        password_confirmation: body.passwordConfirmation,
      },
    });
  },

  async logout(http) {
    await http.delete(AUTH_PATHS.logout, { timeout: 5_000 });
  },
};
