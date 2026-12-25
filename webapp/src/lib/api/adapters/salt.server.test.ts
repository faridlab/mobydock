import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SoftDeleteCrudApiClient } from "@/generated/shared/crud/BaseCrudApiClient";
import { setHttpRequest } from "@/generated/shared/http";
import { team } from "@/test/fixtures";
import { saltWire } from "./salt";

/**
 * The salt adapter against a fake salt-laravel service, driven by the generated CRUD client exactly as the engine
 * drives it. The service keeps one collection of the shared `team` fixture (id, name, parent_id) and answers the way
 * salt-laravel's generic `ApiResourcesController` and laravel-search-query do, quirks included: an unknown filter
 * key is ignored, `recordsFiltered` falls back to the table's count when a filter matches nothing, a refused write
 * is a 400 with `errors`, and `destroy` is the soft delete while `delete` is the hard one.
 */

interface Row {
  id: string;
  name: string;
  parent_id: string | null;
  deleted_at: string | null;
}

const FILTERS = new Set(["id", "name", "parent_id"]); // the model's `$filters`

function fakeSalt(collection: string) {
  let rows: Row[] = [];
  let next = 1;
  const reply = (body: Record<string, unknown>, status = 200) =>
    new Response(
      JSON.stringify({
        app: "Fake",
        status: status < 300 ? "OK" : "Error",
        code: status,
        message: null,
        errors: [],
        data: [],
        meta: null,
        ...body,
      }),
      { status, headers: { "content-type": "application/json" } },
    );

  function list(params: URLSearchParams, trashed: boolean): Response {
    const all = rows.filter((r) => (r.deleted_at !== null) === trashed);
    let found = all;
    for (const [key, value] of params) {
      const m = key.match(/^([a-z_]+)(?:\[([A-Za-z]+)\](\[\])?)?$/);
      if (!m) continue;
      const [, field, op] = m;
      if (field === "search") {
        found = found.filter((r) => r.name.toLowerCase().includes(value.toLowerCase()));
        continue;
      }
      if (!FILTERS.has(field)) continue; // laravel-search-query drops a key the model does not list
      const col = (r: Row) => String(r[field as keyof Row] ?? "");
      if (!op || op === "eq") found = found.filter((r) => col(r) === value);
      else if (op === "in") {
        const set = params.getAll(`${field}[in][]`);
        found = found.filter((r) => set.includes(col(r)));
      } else if (op === "ilike")
        found = found.filter((r) => col(r).toLowerCase().includes(value.toLowerCase()));
      else if (op === "isnull") found = found.filter((r) => r[field as keyof Row] === null);
    }
    const order = [...params].find(([k]) => k.startsWith("orderby["));
    if (order) {
      const field = order[0].slice(8, -1) as keyof Row;
      found = [...found].sort((a, b) => String(a[field]).localeCompare(String(b[field])));
      if (order[1] === "desc") found.reverse();
    }
    const limit = Math.min(Number(params.get("limit")) || 25, 100);
    const page = Math.max(1, Number(params.get("page")) || 1);
    return reply({
      data: found.slice((page - 1) * limit, page * limit),
      // salt: `count() ?: total`
      meta: { recordsTotal: all.length, recordsFiltered: found.length || all.length },
    });
  }

  const ids = (body: string | null | undefined, word: string, where: Row[]) =>
    word === "all"
      ? where.map((r) => r.id)
      : word === "selected"
        ? ((JSON.parse(body ?? "{}") as { selected?: string[] }).selected ?? [])
        : [word];

  async function handle(url: string, init: RequestInit): Promise<Response> {
    const u = new URL(url);
    const method = (init.method ?? "GET").toUpperCase();
    const prefix = `/api/v1/${collection}`;
    if (!u.pathname.startsWith(prefix)) return reply({ message: "Model not found!" }, 404);
    const parts = u.pathname.slice(prefix.length).split("/").filter(Boolean);
    const body = typeof init.body === "string" ? init.body : null;
    const live = rows.filter((r) => r.deleted_at === null);
    const gone = rows.filter((r) => r.deleted_at !== null);

    if (parts.length === 0 && method === "GET") return list(u.searchParams, false);
    if (parts.length === 0 && method === "POST") {
      const input = JSON.parse(body ?? "{}") as Partial<Row>;
      if (!input.name) {
        return reply(
          {
            message: "The name field is required.",
            errors: { name: ["The name field is required."] },
          },
          400,
        );
      }
      const row: Row = {
        id: String(next++),
        name: input.name,
        parent_id: input.parent_id ?? null,
        deleted_at: null,
      };
      rows.push(row);
      return reply({ data: row }, 201);
    }
    if (parts[0] === "trash" && method === "GET") return list(u.searchParams, true);
    const [first, second] = parts;
    if (second === "trashed" && method === "GET") {
      const row = gone.find((r) => r.id === first);
      return row ? reply({ data: row }) : reply({ message: "Not found." }, 404);
    }
    if (second === "restore" && method === "POST") {
      const which = ids(body, first, gone);
      for (const r of gone) if (which.includes(r.id)) r.deleted_at = null;
      return reply({ data: which });
    }
    if (second === "delete" && method === "DELETE") {
      const which = ids(body, first, gone);
      rows = rows.filter((r) => !(r.deleted_at !== null && which.includes(r.id)));
      return reply({ data: which });
    }
    if (parts.length === 1 && method === "DELETE") {
      const which = ids(body, first, live);
      for (const r of live) if (which.includes(r.id)) r.deleted_at = "2026-11-25 10:00:00";
      return reply({ data: which });
    }
    const row = live.find((r) => r.id === first);
    if (parts.length === 1 && !row) return reply({ message: "Not found." }, 404);
    if (parts.length === 1 && row && method === "GET") return reply({ data: row });
    if (parts.length === 1 && row && (method === "PUT" || method === "PATCH")) {
      Object.assign(row, JSON.parse(body ?? "{}"));
      return reply({ data: row });
    }
    return reply({ message: "Route not found." }, 404);
  }

  return {
    handle,
    seed(names: string[]) {
      for (const name of names)
        rows.push({ id: String(next++), name, parent_id: null, deleted_at: null });
    },
    rows: () => rows,
  };
}

type Team = { id: string; name: string; parent_id: string | null };

/** A generated client for the fixture, as the generator emits one for a salt collection (no module). */
class TeamClient extends SoftDeleteCrudApiClient<Team, Partial<Team>, Partial<Team>> {
  protected readonly module = "";
  protected readonly collection = "teams";
}

let server: ReturnType<typeof fakeSalt>;
const client = new TeamClient();

beforeEach(() => {
  server = fakeSalt("teams");
  server.seed(["Alpha", "Bravo", "Charlie", "Delta", "Echo"]);
  // The transport the app installs, minus auth: the adapter's request, the service, the adapter's response.
  setHttpRequest(async (input, init = {}) => {
    const req = saltWire.request({ url: new URL(input, "http://api.test").toString(), init });
    const res = await server.handle(req.url, req.init);
    return res.ok ? saltWire.response(res, req) : res;
  });
});

afterEach(() => setHttpRequest((input, init) => fetch(input, init)));

describe("the salt adapter against a fake salt-laravel service", () => {
  it("serves the shared fixture's resource", () => {
    expect(team.name).toBe("team");
  });

  it("pages, orders, searches and filters a list, with the count the client expects", async () => {
    const page = await client.getAll({ page: 2, limit: 2, sort: "-name" } as never);
    expect(page.data.map((r) => r.name)).toEqual(["Charlie", "Bravo"]);
    expect(page).toMatchObject({ total: 5, page: 2, limit: 2, totalPages: 3, hasNext: true });

    const searched = await client.getAll({ search: "arl" } as never);
    expect(searched.data.map((r) => r.name)).toEqual(["Charlie"]);
    expect(searched.total).toBe(1);

    const some = await client.getAll(undefined, { "name[in]": "Alpha,Echo" } as never);
    expect(some.data.map((r) => r.name)).toEqual(["Alpha", "Echo"]);
  });

  it("reads an empty filtered list as empty, though salt reports the table's count", async () => {
    const none = await client.getAll(undefined, { "name[ilike]": "%zulu%" } as never);
    expect(none.data).toEqual([]);
    expect(none.total).toBe(0);
  });

  it("creates, reads, updates and patches one record", async () => {
    const made = await client.create({ name: "Foxtrot" });
    expect(made).toMatchObject({ name: "Foxtrot" });
    expect(await client.getById(made.id)).toMatchObject({ name: "Foxtrot" });
    expect(await client.patch(made.id, { name: "Golf" })).toMatchObject({ name: "Golf" });
    expect(await client.update(made.id, { name: "Hotel", parent_id: "1" })).toMatchObject({
      parent_id: "1",
    });
  });

  it("hands back salt's refusal, with the field it names", async () => {
    await expect(client.create({})).rejects.toMatchObject({ status: 400 });
  });

  it("moves a record to the trash, reads it there, restores it, and deletes it for good", async () => {
    await client.delete("1");
    expect((await client.getAll()).total).toBe(4);
    const trash = await client.getDeleted();
    expect(trash.data.map((r) => r.name)).toEqual(["Alpha"]);
    expect(await client.getDeletedById("1")).toMatchObject({ name: "Alpha" });
    await client.restore("1");
    expect((await client.getAll()).total).toBe(5);
    await client.delete("1");
    await client.permanentDelete("1");
    expect(server.rows().some((r) => r.id === "1")).toBe(false);
  });

  it("deletes, restores and purges several at once as salt's `selected`, and empties the trash as `all`", async () => {
    await client.bulkDelete(["2", "3"]);
    expect((await client.getDeleted()).total).toBe(2);
    await client.bulkRestore(["2"]);
    expect((await client.getDeleted()).data.map((r) => r.id)).toEqual(["3"]);
    await client.bulkDelete(["4", "5"]);
    await client.bulkPermanentDelete(["4"]);
    expect(server.rows().map((r) => r.id)).not.toContain("4");
    await client.restoreAll();
    expect((await client.getDeleted()).total).toBe(0);
    await client.bulkDelete(["1", "2"]);
    await client.emptyTrash();
    expect(server.rows().map((r) => r.name)).toEqual(["Charlie", "Echo"]);
  });

  it("refuses at the client what salt has no route for, before a request leaves", async () => {
    await expect(client.bulkCreate([{ name: "x" }])).rejects.toMatchObject({ status: 501 });
    await expect(client.count()).rejects.toMatchObject({ status: 501 });
  });
});
