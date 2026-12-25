import { HTTPError } from "ky";
import { afterEach, describe, expect, it } from "vitest";
import {
  entityOfTable,
  mapSaltPermissions,
  mapSaltTail,
  registerSaltCollections,
  resetSaltAuthPaths,
  resetSaltMethodFilters,
  resetSaltRoleGrants,
  resolveSaltCollection,
  rewriteSalt,
  saltSession,
  saltTotal,
  saltWire,
  setSaltAuthPaths,
  setSaltMethodFilters,
  setSaltModules,
  setSaltRoleGrants,
  translateSaltQuery,
} from "./salt";
import { UnsupportedOperation } from "./types";

const q = (s: string) => [...translateSaltQuery(new URLSearchParams(s))];
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const path = (url: string) => {
  const u = new URL(url);
  return decodeURIComponent(`${u.pathname}${u.search}`);
};

afterEach(() => {
  setSaltModules([]);
  resetSaltAuthPaths();
  resetSaltMethodFilters();
  resetSaltRoleGrants();
});

describe("salt query", () => {
  it("keeps page and search, and clamps the page size to the API's 100", () => {
    expect(q("page=3&limit=25&search=bor")).toEqual([
      ["page", "3"],
      ["limit", "25"],
      ["search", "bor"],
    ]);
    expect(q("limit=500")).toEqual([["limit", "100"]]);
  });

  it("spells the ordered and negated operators the way laravel-search-query does", () => {
    expect(q("price[gte]=10&price[lteq]=20&age[gt]=1&age[lt]=9&s[ne]=x&t[noteq]=y")).toEqual([
      ["price[gtEq]", "10"],
      ["price[ltEq]", "20"],
      ["age[gt]", "1"],
      ["age[lt]", "9"],
      ["s[notEq]", "x"],
      ["t[notEq]", "y"],
    ]);
  });

  it("sends a list operator's values as items, because one value is taken whole", () => {
    expect(q("s[in]=a,b&s[notin]=c&n[between]=1,3")).toEqual([
      ["s[in][]", "a"],
      ["s[in][]", "b"],
      ["s[notin][]", "c"],
      ["n[between][]", "1"],
      ["n[between][]", "3"],
    ]);
  });

  it("keeps a like pattern as written, and drops the wildcards salt adds itself", () => {
    expect(q("name[like]=%jo%&name[ilike]=%jo%&name[contain]=jo&d[isnull]=true")).toEqual([
      ["name[like]", "%jo%"],
      ["name[ilike]", "jo"],
      ["name[contain]", "jo"],
      ["d[isnull]", "1"],
    ]);
  });

  it("orders by every sort form as orderby[field]=dir", () => {
    expect(q("sort=-a,b")).toEqual([
      ["orderby[a]", "desc"],
      ["orderby[b]", "asc"],
    ]);
    expect(q("name[orderby]=desc")).toEqual([["orderby[name]", "desc"]]);
    expect(q("sort_by=name&sort_order=desc")).toEqual([["orderby[name]", "desc"]]);
  });

  it("eager-loads includes as relationships, and drops a projection salt would read as columns", () => {
    expect(q("include=category,brand&fields=id,choiceOrder,parent")).toEqual([
      ["relationship[]", "category"],
      ["relationship[]", "brand"],
    ]);
  });

  it("refuses a cursor and an operator salt does not have, rather than drop them", () => {
    expect(() => q("after=abc")).toThrow(UnsupportedOperation);
    expect(() => q("a[or]=1")).toThrow(UnsupportedOperation);
  });

  it("filters by a related record's column the way laravel-search-query reads it, by one value", () => {
    expect(q("showcases.showcase_id[eq]=s1&include=showcases")).toEqual([
      ["relationship[showcases][showcase_id]", "s1"],
      ["relationship[]", "showcases"],
    ]);
    // A nested relation keeps its path; a list of one is the value itself.
    expect(q("variant.image.type[in]=image")).toEqual([
      ["relationship[variant.image][type]", "image"],
    ]);
    // Salt matches a related column by equality, one value: anything else is refused, not dropped.
    expect(() => q("showcases.showcase_id[in]=s1,s2")).toThrow(UnsupportedOperation);
    expect(() => q("showcases.showcase_id[ne]=s1")).toThrow(UnsupportedOperation);
  });

  it("sends plain equality as it is", () => {
    expect(q("status=active")).toEqual([["status", "active"]]);
  });

  it("gives a field a model method filters the value as written, a list as one comma list", () => {
    const own = new Set(["state"]);
    const m = (s: string) => [...translateSaltQuery(new URLSearchParams(s), own)];
    expect(m("state[in]=new,packing&state[eq]=new&state=ready&kind[in]=a,b")).toEqual([
      ["state", "new,packing"],
      ["state", "new"],
      ["state", "ready"],
      ["kind[in][]", "a"],
      ["kind[in][]", "b"],
    ]);
    // Only the method knows what its value means, so an operator it cannot be told is refused, not dropped.
    expect(() => m("state[ne]=new")).toThrow(UnsupportedOperation);
    expect(() => m("state[notin]=new")).toThrow(UnsupportedOperation);
  });
});

describe("salt paths", () => {
  it("keeps the record routes, and names hard delete and a trashed record salt's way", () => {
    expect(mapSaltTail("GET", "")).toEqual({ method: "GET", tail: "" });
    expect(mapSaltTail("PATCH", "/7")).toEqual({ method: "PATCH", tail: "/7" });
    expect(mapSaltTail("GET", "/trash")).toEqual({ method: "GET", tail: "/trash" });
    expect(mapSaltTail("GET", "/trash/7")).toEqual({ method: "GET", tail: "/7/trashed" });
    expect(mapSaltTail("POST", "/7/restore")).toEqual({ method: "POST", tail: "/7/restore" });
    expect(mapSaltTail("DELETE", "/trash/7")).toEqual({ method: "DELETE", tail: "/7/delete" });
  });

  it("names a batch by `selected` or `all` in the id's place", () => {
    expect(mapSaltTail("POST", "/delete/bulk")).toMatchObject({
      method: "DELETE",
      tail: "/selected",
    });
    expect(mapSaltTail("POST", "/restore/bulk")).toMatchObject({
      method: "POST",
      tail: "/selected/restore",
    });
    expect(mapSaltTail("POST", "/restore/all")).toEqual({ method: "POST", tail: "/all/restore" });
    expect(mapSaltTail("DELETE", "/trash/bulk")).toMatchObject({ tail: "/selected/delete" });
    expect(mapSaltTail("DELETE", "/empty")).toEqual({ method: "DELETE", tail: "/all/delete" });
  });

  it("refuses what salt has no route for", () => {
    for (const [m, t] of [
      ["POST", "/bulk"],
      ["POST", "/upsert"],
      ["GET", "/count"],
      ["GET", "/trash/count"],
      ["GET", "/aggregate"],
      ["HEAD", "/7"],
      ["PUT", "/bulk"],
    ]) {
      expect(() => mapSaltTail(m, t), `${m} ${t}`).toThrow(UnsupportedOperation);
    }
  });

  it("calls a collection generated with no module where it is, and drops a module it was named", () => {
    const one = rewriteSalt({
      url: "http://api.test/api/v1/categories/5",
      init: { method: "GET" },
    });
    expect(path(one.url)).toBe("/api/v1/categories/5");
    setSaltModules(["catalog"]);
    const two = rewriteSalt({
      url: "http://api.test/api/v1/catalog/categories?status[in]=a,b&page=2",
      init: { method: "GET" },
    });
    expect(path(two.url)).toBe("/api/v1/categories?status[in][]=a&status[in][]=b&page=2");
  });

  it("names method filters per salt collection, after the module is dropped and the collection mapped", () => {
    setSaltModules(["shop"]);
    registerSaltCollections({ "shop/order-lines": "orderlines" });
    setSaltMethodFilters({ orders: ["state"], orderlines: ["state"] });
    const orders = rewriteSalt({
      url: "http://api.test/api/v1/shop/orders?state[in]=new,packing&kind[in]=a",
      init: { method: "GET" },
    });
    expect(path(orders.url)).toBe("/api/v1/orders?state=new,packing&kind[in][]=a");
    const lines = rewriteSalt({
      url: "http://api.test/api/v1/shop/order-lines?state[in]=new,packing",
      init: { method: "GET" },
    });
    expect(path(lines.url)).toBe("/api/v1/orderlines?state=new,packing");
    // Another collection's field of the same name is an ordinary column.
    const other = rewriteSalt({
      url: "http://api.test/api/v1/shop/parcels?state[in]=new,packing",
      init: { method: "GET" },
    });
    expect(path(other.url)).toBe("/api/v1/parcels?state[in][]=new&state[in][]=packing");
  });

  it("sends a batch's ids as `selected`", () => {
    const out = rewriteSalt({
      url: "http://api.test/api/v1/categories/delete/bulk",
      init: { method: "POST", body: JSON.stringify({ ids: ["a", "b"] }) },
    });
    expect(out.init.method).toBe("DELETE");
    expect(path(out.url)).toBe("/api/v1/categories/selected");
    expect(JSON.parse(String(out.init.body))).toEqual({ selected: ["a", "b"] });
  });

  it("sends a bulk edit and its preview to `selected`, keeping the patch", () => {
    const edit = rewriteSalt({
      url: "http://api.test/api/v1/categories/bulk",
      init: {
        method: "PATCH",
        body: JSON.stringify({ ids: ["a", "b"], patch: { status: "inactive" } }),
      },
    });
    expect(edit.init.method).toBe("PATCH");
    expect(path(edit.url)).toBe("/api/v1/categories/selected/patch");
    expect(JSON.parse(String(edit.init.body))).toEqual({
      selected: ["a", "b"],
      patch: { status: "inactive" },
    });

    const preview = rewriteSalt({
      url: "http://api.test/api/v1/categories/bulk/preview",
      init: { method: "POST", body: JSON.stringify({ ids: ["a"], patch: { order: 2 } }) },
    });
    expect(preview.init.method).toBe("POST");
    expect(path(preview.url)).toBe("/api/v1/categories/selected/preview");
    expect(JSON.parse(String(preview.init.body))).toEqual({ selected: ["a"], patch: { order: 2 } });
  });

  it("sends an import's template, check and apply to the service's import routes", () => {
    expect(mapSaltTail("GET", "/import/template")).toEqual({
      method: "GET",
      tail: "/import/template",
    });
    const check = rewriteSalt({
      url: "http://api.test/api/v1/categories/import/check",
      init: {
        method: "POST",
        body: JSON.stringify({ rows: [{ Nama: "Bor" }], updateExisting: true }),
      },
    });
    expect(path(check.url)).toBe("/api/v1/categories/import/check");
    expect(JSON.parse(String(check.init.body))).toEqual({
      rows: [{ Nama: "Bor" }],
      update_existing: true,
    });
    expect(mapSaltTail("POST", "/import/apply")).toMatchObject({ tail: "/import/apply" });
  });

  it("finds a collection spelt otherwise through the map", () => {
    registerSaltCollections({ "variant-units": "variantunits" });
    expect(resolveSaltCollection("", "variant-units")).toBe("variantunits");
    expect(resolveSaltCollection("", "brands")).toBe("brands");
    expect(resolveSaltCollection("x", "y", { "x/y": "z" })).toBe("z");
  });

  it("leaves a URL that is not a resource alone", () => {
    const req = { url: "http://api.test/health", init: {} };
    expect(rewriteSalt(req)).toBe(req);
  });
});

describe("salt responses", () => {
  const list = { url: "http://api.test/api/v1/categories?page=2&limit=10", init: {} };

  it("turns salt's envelope into the one the generated client reads", async () => {
    const res = await saltWire.response(
      json({
        status: "OK",
        code: 200,
        errors: [],
        data: Array.from({ length: 10 }, (_, i) => ({ id: String(i) })),
        meta: { recordsTotal: 40, recordsFiltered: 24 },
      }),
      list,
    );
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.meta).toEqual({
      total: 24,
      page: 2,
      limit: 10,
      total_pages: 3,
      count_mode: "exact",
    });
  });

  it("wraps one record", async () => {
    const res = await saltWire.response(json({ status: "OK", data: { id: "1" }, meta: null }), {
      url: "http://api.test/api/v1/categories/1",
      init: {},
    });
    expect(await res.json()).toEqual({ success: true, data: { id: "1" } });
  });

  it("does not believe the whole table's count when a filter matched nothing", () => {
    // salt answers `count() ?: total`, so an empty filtered list reports the table's size
    expect(saltTotal({ recordsTotal: 40, recordsFiltered: 40 }, 0, 1, 25)).toBe(0);
    // a short page closes the count
    expect(saltTotal({ recordsTotal: 40, recordsFiltered: 40 }, 3, 1, 25)).toBe(3);
    expect(saltTotal({ recordsTotal: 40, recordsFiltered: 40 }, 25, 1, 25)).toBe(40);
  });

  it("passes a body it does not recognise through", async () => {
    const res = await saltWire.response(new Response("plain"), list);
    expect(await res.text()).toBe("plain");
  });
});

describe("salt permissions", () => {
  it("adds the generated spelling beside salt's own, with salt's two deletes told apart", () => {
    const set = mapSaltPermissions([
      "categories.read.*",
      "categories.destroy.*",
      "categories.delete.*",
      "product_variant_items.update.id",
      "reports.read.sales",
      "affiliate_withdrawals.approve.*",
    ]);
    expect(set).toEqual(
      expect.arrayContaining([
        "categories.read.*",
        "category:read",
        "category:delete",
        "category:purge",
        "product_variant_item:update",
        "report:read",
        "affiliate_withdrawals.approve.*",
      ]),
    );
    expect(set).not.toContain("affiliate_withdrawal:approve");
  });

  it("reads the wildcards: everything, one table, one ability", () => {
    expect(mapSaltPermissions(["*.*.*"])).toContain("*:*");
    expect(mapSaltPermissions(["brands.*.*"])).toContain("brand:*");
    expect(mapSaltPermissions(["*.read.*"])).toContain("*:read");
  });

  it("makes a table's name one entity", () => {
    expect(entityOfTable("categories")).toBe("category");
    expect(entityOfTable("addresses")).toBe("address");
    expect(entityOfTable("notificationTemplates")).toBe("notification_template");
    expect(entityOfTable("sysparams")).toBe("sysparam");
  });
});

describe("salt session", () => {
  it("has no refresh until the service names a route that trades the token", async () => {
    expect(saltSession.refresh).toBe("none");
    setSaltAuthPaths({ refresh: "api/v1/auth/refresh" });
    expect(saltSession.refresh).toBe("token");
    let called = "";
    const http = {
      post: (url: string) => {
        called = url;
        return { json: async () => ({ data: { token: { access_token: "eyJ.next" } } }) };
      },
    };
    // biome-ignore lint/suspicious/noExplicitAny: a stand-in for the ky instance
    expect(await saltSession.exchange?.(http as any, "eyJ.old")).toBe("eyJ.next");
    expect(called).toBe("api/v1/auth/refresh");
  });

  it("signs in and reads Passport's access token", async () => {
    let sent: { url: string; json: Record<string, unknown> } | undefined;
    const http = {
      post: (url: string, opts: { json: Record<string, unknown> }) => {
        sent = { url, json: opts.json };
        return {
          json: async () => ({
            data: { user: { id: 1 }, roles: ["admin"], token: { access_token: "eyJ.tok" } },
          }),
        };
      },
    };
    // biome-ignore lint/suspicious/noExplicitAny: a stand-in for the ky instance
    expect(await saltSession.login(http as any, "a@b.c", "pw", true)).toBe("eyJ.tok");
    expect(sent).toEqual({
      url: "api/v1/user/login",
      json: { email: "a@b.c", password: "pw", remember_me: true },
    });
  });

  it("reads the profile's roles and permissions, mapped to the generated spelling", async () => {
    const http = {
      get: (url: string) => ({
        json: async () => ({
          data: { id: 7, name: "Admin", email: "a@b.c", roles: [{ name: "superadmin" }] },
          permissions: ["*.*.*"],
          url,
        }),
      }),
    };
    // biome-ignore lint/suspicious/noExplicitAny: a stand-in for the ky instance
    const profile = await saltSession.profile(http as any);
    expect(profile).toMatchObject({
      id: "7",
      name: "Admin",
      email: "a@b.c",
      roles: ["superadmin"],
    });
    expect(profile.permissions).toEqual(expect.arrayContaining(["*.*.*", "*:*"]));
  });

  it("reads no role from a pivot row with no name, and lets the permission list answer", async () => {
    const http = {
      get: () => ({
        json: async () => ({
          data: {
            id: "u",
            email: "a@b.c",
            first_name: "Ana",
            last_name: "Putri",
            roles: [{ role_id: 1 }],
          },
          permissions: ["*.*.*"],
        }),
      }),
    };
    // biome-ignore lint/suspicious/noExplicitAny: a stand-in for the ky instance
    const profile = await saltSession.profile(http as any);
    expect(profile.name).toBe("Ana Putri");
    expect(profile.roles).toEqual([]);
    expect(profile.permissions).toContain("*:*");
  });

  it("names pivot-row roles from the route the product names, with the account's id in it", async () => {
    setSaltAuthPaths({ roles: "api/v1/users/{id}?relationship[]=roles.role" });
    const asked: string[] = [];
    const http = {
      get: (url: string) => {
        asked.push(url);
        return {
          json: async () =>
            url === "api/v1/user/profile"
              ? {
                  data: { id: "u 1", email: "a@b.c", roles: [{ role_id: 5 }] },
                  permissions: ["dashboard.read.*"],
                }
              : { data: { id: "u 1", roles: [{ role_id: 5, role: { name: "manager" } }] } },
        };
      },
    };
    // biome-ignore lint/suspicious/noExplicitAny: a stand-in for the ky instance
    const profile = await saltSession.profile(http as any);
    expect(asked).toEqual(["api/v1/user/profile", "api/v1/users/u%201?relationship[]=roles.role"]);
    expect(profile.roles).toEqual(["manager"]);
  });

  it("asks for no role names when the profile already named its roles, or named no route", async () => {
    const asked: string[] = [];
    const http = {
      get: (url: string) => {
        asked.push(url);
        return {
          json: async () => ({
            data: { id: 1, email: "a@b.c", roles: [{ role_id: 5 }] },
            permissions: [],
          }),
        };
      },
    };
    // biome-ignore lint/suspicious/noExplicitAny: a stand-in for the ky instance
    expect((await saltSession.profile(http as any)).roles).toEqual([]);
    expect(asked).toEqual(["api/v1/user/profile"]);
  });

  it("reads no role names from a lookup the service refuses, and lets any other failure through", async () => {
    setSaltAuthPaths({ roles: "api/v1/users/{id}" });
    const refusing = (status: number) => ({
      get: (url: string) => ({
        json: async () => {
          if (url === "api/v1/user/profile") {
            return { data: { id: 1, email: "a@b.c", roles: [{ role_id: 5 }] }, permissions: [] };
          }
          const request = new Request(`http://x/${url}`);
          throw new HTTPError(new Response("{}", { status }), request, {} as never);
        },
      }),
    });
    // biome-ignore lint/suspicious/noExplicitAny: a stand-in for the ky instance
    expect((await saltSession.profile(refusing(403) as any)).roles).toEqual([]);
    // biome-ignore lint/suspicious/noExplicitAny: a stand-in for the ky instance
    await expect(saltSession.profile(refusing(429) as any)).rejects.toBeInstanceOf(HTTPError);
  });

  it("adds the grants a role holds by name to the listed ones, mapped the same way", async () => {
    setSaltRoleGrants({
      admin: ["products.read.*", "products.update.*"],
      manager: ["carts.read.*"],
    });
    const http = {
      get: () => ({
        json: async () => ({
          data: { id: 1, email: "a@b.c", roles: [{ name: "admin" }] },
          permissions: ["reports.read.*"],
        }),
      }),
    };
    // biome-ignore lint/suspicious/noExplicitAny: a stand-in for the ky instance
    const profile = await saltSession.profile(http as any);
    expect(profile.permissions).toEqual(
      expect.arrayContaining(["reports.read.*", "product:read", "product:update"]),
    );
    expect(profile.permissions).not.toContain("cart:read");
  });

  it("widens no profile that sends no permission list", async () => {
    setSaltRoleGrants({ admin: ["products.read.*"] });
    const http = {
      get: () => ({
        json: async () => ({ data: { id: 1, email: "a@b.c", roles: [{ name: "admin" }] } }),
      }),
    };
    // biome-ignore lint/suspicious/noExplicitAny: a stand-in for the ky instance
    const profile = await saltSession.profile(http as any);
    expect("permissions" in profile).toBe(false);
  });

  it("asks for a password-reset link at the forgot route, with the address alone", async () => {
    let sent: { url: string; json: unknown } | undefined;
    const http = {
      post: (url: string, opts: { json: unknown }) => {
        sent = { url, json: opts.json };
        return Promise.resolve(new Response("{}"));
      },
    };
    // biome-ignore lint/suspicious/noExplicitAny: a stand-in for the ky instance
    await saltSession.forgotPassword?.(http as any, "a@b.c");
    expect(sent).toEqual({ url: "api/v1/user/forgot", json: { email: "a@b.c" } });
  });

  it("sets a new password at the reset route, in salt's field names", async () => {
    let sent: unknown = null;
    const http = {
      post: (url: string, opts: { json: unknown }) => {
        sent = { url, json: opts.json };
        return Promise.resolve();
      },
    };
    // biome-ignore lint/suspicious/noExplicitAny: a minimal http double
    await saltSession.resetPassword?.(http as any, {
      token: "t",
      email: "a@b.c",
      password: "Baru12345",
      passwordConfirmation: "Baru12345",
    });
    expect(sent).toEqual({
      url: "api/v1/user/reset-password",
      json: {
        token: "t",
        email: "a@b.c",
        password: "Baru12345",
        password_confirmation: "Baru12345",
      },
    });
  });

  it("leaves the permission list ABSENT when the service sends none", async () => {
    const http = {
      get: () => ({ json: async () => ({ data: { id: 1, first_name: "Ana", email: "a@b.c" } }) }),
    };
    // biome-ignore lint/suspicious/noExplicitAny: a stand-in for the ky instance
    const profile = await saltSession.profile(http as any);
    expect(profile).toEqual({ id: "1", name: "Ana", email: "a@b.c", roles: ["member"] });
    expect("permissions" in profile).toBe(false);
  });

  it("signs out with DELETE, at the paths a product may move", async () => {
    let called = "";
    setSaltAuthPaths({ logout: "api/v2/session" });
    const http = {
      delete: (url: string) => {
        called = url;
        return Promise.resolve();
      },
    };
    // biome-ignore lint/suspicious/noExplicitAny: a stand-in for the ky instance
    await saltSession.logout(http as any);
    expect(called).toBe("api/v2/session");
  });
});
