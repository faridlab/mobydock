import ky from "ky";
import { beforeAll, describe, expect, it } from "vitest";
import { mapSaltPermissions, saltSession, saltWire, setSaltAuthPaths } from "./salt";

/**
 * The salt adapter against a RUNNING salt-laravel service. Skipped unless these are set:
 *
 *   SALT_LIVE_URL=http://127.0.0.1:8000 SALT_LIVE_EMAIL=… SALT_LIVE_PASSWORD=… \
 *   SALT_LIVE_COLLECTION=categories pnpm test salt.live
 *
 * `SALT_LIVE_REFRESH=api/v1/auth/refresh` also trades the token once, where the service has such a route.
 *
 * `salt.server.test.ts` proves the adapter against a fake service written from salt's source; this proves it against
 * the real one. It reads only (a sign-in, the profile, list and record calls; the trade revokes the old token), and
 * compares counts rather than hard-coding them.
 */
// The app's tsconfig carries no Node types; the test runner provides `process`.
declare const process: { env: Record<string, string | undefined> };

const url = process.env.SALT_LIVE_URL;
const email = process.env.SALT_LIVE_EMAIL ?? "";
const password = process.env.SALT_LIVE_PASSWORD ?? "";
const collection = process.env.SALT_LIVE_COLLECTION ?? "categories";
const refresh = process.env.SALT_LIVE_REFRESH;

describe.skipIf(!url)("salt adapter against a live service", () => {
  let token = "";
  // biome-ignore lint/suspicious/noExplicitAny: ky's instance type is not needed here
  let http: any;
  const bearer = (t: string) =>
    ky.create({
      prefix: url,
      headers: { Accept: "application/json", Authorization: `Bearer ${t}` },
    });

  beforeAll(async () => {
    const anonymous = ky.create({ prefix: url, headers: { Accept: "application/json" } });
    // salt has no second step: its sign-in always answers a token.
    token = (await saltSession.login(anonymous, email, password, false)) as string;
    http = bearer(token);
  });

  /** One generated-style call (`/api/v1/<collection>?…`) through the adapter, as the engine makes it. */
  async function call(path: string, method = "GET") {
    const req = saltWire.request({ url: `${url}${path}`, init: { method } });
    const res = await fetch(req.url, {
      method: req.init.method,
      headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
    });
    expect(res.ok, `${method} ${req.url} answered ${res.status}`).toBe(true);
    return (await saltWire.response(res, req)).json();
  }

  it("signs in and reads who the person is, with their roles and permissions", async () => {
    const profile = await saltSession.profile(http);
    expect(profile.email).toBe(email);
    // A service may send its roles as pivot rows with no name; the permission list is the answer then.
    expect(Array.isArray(profile.roles)).toBe(true);
    expect(profile.permissions?.length).toBeGreaterThan(0);
  });

  it("reads a page of the collection with the count the client expects", async () => {
    const page = await call(`/api/v1/${collection}?page=1&limit=5`);
    expect(page.success).toBe(true);
    expect(page.data.length).toBeLessThanOrEqual(5);
    expect(page.meta.total).toBeGreaterThanOrEqual(page.data.length);
    expect(page.meta.total_pages).toBe(Math.max(1, Math.ceil(page.meta.total / 5)));
  });

  it("orders, searches and filters as laravel-search-query does", async () => {
    const sorted = await call(`/api/v1/${collection}?limit=5&sort=-id`);
    const ids = sorted.data.map((r: { id: string }) => String(r.id));
    expect(ids).toEqual([...ids].sort().reverse());

    const first = sorted.data[0] as { id: string };
    const one = await call(`/api/v1/${collection}?id[in]=${first.id}`);
    expect(one.data.map((r: { id: string }) => String(r.id))).toEqual([String(first.id)]);

    const none = await call(`/api/v1/${collection}?search=zz-no-such-thing-zz`);
    expect(none.data).toEqual([]);
    expect(none.meta.total).toBe(0);
  });

  it("reads one record and the trash", async () => {
    const list = await call(`/api/v1/${collection}?limit=1`);
    const record = await call(`/api/v1/${collection}/${list.data[0].id}`);
    expect(record).toMatchObject({ success: true, data: { id: list.data[0].id } });
    const trash = await call(`/api/v1/${collection}/trash?limit=1`);
    expect(trash.success).toBe(true);
  });

  it("maps the person's permissions to the generated spelling", async () => {
    const res = await http.get("api/v1/user/profile").json();
    const mapped = mapSaltPermissions(res.permissions ?? []);
    expect(mapped.length).toBeGreaterThanOrEqual((res.permissions ?? []).length);
  });

  it.skipIf(!refresh)("trades the token for a new one", async () => {
    setSaltAuthPaths({ refresh });
    const next = await saltSession.exchange?.(bearer(token), token);
    expect(typeof next).toBe("string");
    expect(next).not.toBe(token);
    token = next as string;
    http = bearer(token);
    expect((await saltSession.profile(http)).email).toBe(email);
  });
});
