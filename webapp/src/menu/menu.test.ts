import { afterEach, describe, expect, it, vi } from "vitest";

const registered = vi.hoisted(() => ({ count: 0 }));
/** The screens the mocked `sales` group carries; none unless a test sets some. */
const salesScreens = vi.hoisted<{
  list: {
    key: string;
    label: string;
    to: string;
    permission?: string;
    module?: string;
    when?: () => boolean;
  }[];
}>(() => ({ list: [] }));
/** What the mocked `sales` group's second subgroup carries beyond its resource; nothing unless a test sets it. */
const setupBucket = vi.hoisted<{
  screens?: { key: string; label: string; to: string }[];
  order?: string[];
  landing?: "first-item";
}>(() => ({}));
const icons = vi.hoisted(() => ({ SalesIcon: () => null, OtherIcon: () => null }));
/** The conditions the mocked groups list resources under (`{ key, label, when }`); none unless a test sets one. */
const resourceWhen = vi.hoisted<Record<string, () => boolean>>(() => ({}));
/** The read permission each mocked resource asks for. */
const readPermission = vi.hoisted<Record<string, string>>(() => ({
  invoice: "billing.invoices.read",
}));
/** The module each mocked resource was generated in; none unless a test sets one. */
const moduleOf = vi.hoisted<Record<string, string>>(() => ({}));
vi.mock("@/crud/registry", () => ({
  allResources: () => new Array(registered.count),
  getResource: (key: string) =>
    key in readPermission || key in moduleOf
      ? { permissions: { read: readPermission[key] }, module: moduleOf[key] }
      : undefined,
}));

vi.mock("@/crud/groups", () => ({
  groupedResources: () => [
    {
      group: {
        key: "sales",
        label: "Sales",
        icon: icons.SalesIcon,
        get screens() {
          return salesScreens.list;
        },
        get landing() {
          return setupBucket.landing;
        },
      },
      items: [],
    },
    { group: { key: "other", label: "Other", icon: icons.OtherIcon }, items: [] },
  ],
  subgroupedResources: (key?: string) =>
    key === "sales"
      ? [
          { label: "Documents", items: [{ name: "invoice" }, { name: "order" }] },
          {
            label: "Setup",
            items: [{ name: "price-list" }],
            screens: setupBucket.screens,
            order: setupBucket.order,
          },
        ]
      : [{ label: "Other", items: [{ name: "note" }] }],
  navLabel: (d: { name: string }) => `Label of ${d.name}`,
  navSingular: () => undefined,
  navWhen: (d: { name: string }) => resourceWhen[d.name],
}));

import {
  accountPath,
  appOfKey,
  findApp,
  findItem,
  isUnmounted,
  itemsOf,
  itemVisible,
  landingItem,
  menuApps,
  menuCategories,
  refreshMenuConditions,
  resetAppOverviews,
  resetMenu,
  setAccountPath,
  setAppOverviews,
  setMenu,
  unmountedReason,
} from "./index";

afterEach(() => {
  resetMenu();
  registered.count = 0;
  salesScreens.list = [];
});

const product = {
  apps: [
    {
      id: "billing",
      name: "Billing",
      category: "finance",
      sections: [
        { label: "Documents", items: [{ key: "invoice", label: "Invoices" }] },
        { label: "Setup", kind: "setup" as const, items: [{ key: "tax", label: "Taxes" }] },
      ],
    },
    {
      id: "sales",
      name: "Sales",
      sections: [
        {
          label: "Work",
          items: [
            { key: "order", label: "Orders" },
            { key: "invoice", label: "Invoices (sales view)" },
          ],
        },
      ],
    },
  ],
  categories: [{ id: "finance", name: "Finance" }],
  unmounted: { "salary-slip": "no list route on the service" },
};

describe("a product-supplied menu", () => {
  it("answers the lookups the engine makes", () => {
    setMenu(product);
    expect(menuApps().map((a) => a.id)).toEqual(["billing", "sales"]);
    expect(menuCategories()).toEqual([{ id: "finance", name: "Finance" }]);
    expect(findApp("sales")?.name).toBe("Sales");
    expect(itemsOf("billing").map((i) => i.key)).toEqual(["invoice", "tax"]);
    expect(findItem("billing", "tax")?.label).toBe("Taxes");
    expect(findItem("billing", "order")).toBeUndefined();
    expect(findApp("nope")).toBeUndefined();
    expect(itemsOf("nope")).toEqual([]);
  });

  it("puts a resource that two apps list under the first one", () => {
    setMenu(product);
    expect(appOfKey("invoice")?.id).toBe("billing");
    expect(appOfKey("order")?.id).toBe("sales");
    expect(appOfKey("ghost")).toBeUndefined();
  });

  it("reports unmounted resources with their reason", () => {
    setMenu(product);
    expect(isUnmounted("salary-slip")).toBe(true);
    expect(unmountedReason("salary-slip")).toBe("no list route on the service");
    expect(isUnmounted("invoice")).toBe(false);
  });

  it("replaces an earlier menu", () => {
    setMenu(product);
    setMenu({ apps: [{ id: "x", name: "X", sections: [{ label: "S", items: [] }] }] });
    expect(menuApps().map((a) => a.id)).toEqual(["x"]);
    expect(appOfKey("invoice")).toBeUndefined();
  });

  it("has no categories and nothing unmounted unless the product says so", () => {
    setMenu({ apps: [] });
    expect(menuCategories()).toEqual([]);
    expect(isUnmounted("anything")).toBe(false);
  });
});

describe("the derived default", () => {
  it("gives each app the icon of its group, for the rail", () => {
    registered.count = 1;
    const byId = Object.fromEntries(menuApps().map((app) => [app.id, app.icon]));
    expect(byId).toEqual({ sales: icons.SalesIcon, other: icons.OtherIcon });
  });

  it("makes one app per non-empty group, its sub-groups as sections", () => {
    expect(menuApps().map((a) => a.id)).toEqual(["sales", "other"]);
    const sales = findApp("sales");
    expect(sales?.sections.map((s) => s.label)).toEqual(["Documents", "Setup"]);
    expect(findItem("sales", "price-list")?.label).toBe("Label of price-list");
    expect(appOfKey("note")?.id).toBe("other");
  });

  it("has no categories and nothing unmounted", () => {
    expect(menuCategories()).toEqual([]);
    expect(isUnmounted("invoice")).toBe(false);
  });

  it("is derived again when resources are registered after it was first read", () => {
    const before = menuApps();
    expect(menuApps()).toBe(before); // stable while nothing changes
    registered.count = 3;
    expect(menuApps()).not.toBe(before);
  });
});

describe("an item that is a screen of the product's own", () => {
  const can = (granted: string[]) => (permission: string) => granted.includes(permission);

  it("is seen by its own permission, and by everyone when it names none", () => {
    const settings = {
      key: "store-settings",
      label: "Store",
      to: "/settings/store",
      permission: "shop.settings.manage",
    };

    expect(itemVisible(settings, can([]))).toBe(false);
    expect(itemVisible(settings, can(["shop.settings.manage"]))).toBe(true);
    expect(itemVisible({ key: "plan", label: "Plan", to: "/settings/plan" }, can([]))).toBe(true);
  });

  it("is not judged by a resource of the same key", () => {
    // `invoice` is a resource that needs billing.invoices.read; a screen item with that key is a screen.
    expect(
      itemVisible({ key: "invoice", label: "Invoice desk", to: "/billing/desk" }, can([])),
    ).toBe(true);
  });

  it("leaves a resource item to its resource's read permission", () => {
    expect(itemVisible({ key: "invoice", label: "Invoices" }, can([]))).toBe(false);
    expect(itemVisible({ key: "invoice", label: "Invoices" }, can(["billing.invoices.read"]))).toBe(
      true,
    );
    expect(itemVisible({ key: "unlisted", label: "Unlisted" }, can([]))).toBe(true);
  });

  it("hides a resource without its read permission and shows it with", () => {
    readPermission["price-list"] = "price_list:read";
    try {
      const item = { key: "price-list", label: "Price lists" };
      expect(itemVisible(item, can([]))).toBe(false);
      expect(itemVisible(item, can(["invoice:read"]))).toBe(false);
      expect(itemVisible(item, can(["price_list:read"]))).toBe(true);
    } finally {
      delete readPermission["price-list"];
    }
  });

  it("can be listed in a supplied menu beside resources", () => {
    setMenu({
      apps: [
        {
          id: "settings",
          name: "Settings",
          sections: [
            {
              label: "Store",
              items: [
                { key: "warehouse", label: "Warehouses" },
                { key: "store-settings", label: "Store", to: "/settings/store" },
              ],
            },
          ],
        },
      ],
    });

    expect(itemsOf("settings").map((i) => i.key)).toEqual(["warehouse", "store-settings"]);
    expect(findItem("settings", "store-settings")?.to).toBe("/settings/store");
  });
});

describe("screens in the derived default", () => {
  it("lists a group's screens with its first section, after its resources, carrying their path", () => {
    salesScreens.list = [
      { key: "sales-desk", label: "Desk", to: "/sales/desk", permission: "sales.desk" },
    ];
    registered.count = 3;

    const sales = menuApps().find((a) => a.id === "sales");

    expect(sales?.sections[0].items.map((i) => i.key)).toEqual(["invoice", "order", "sales-desk"]);
    expect(sales?.sections[0].items[2]).toMatchObject({
      to: "/sales/desk",
      permission: "sales.desk",
    });
    expect(sales?.sections[1].items.map((i) => i.key)).toEqual(["price-list"]);
  });

  it("carries a screen's module as well as its permission, so the shell can hide it", () => {
    salesScreens.list = [
      {
        key: "sales-desk",
        label: "Desk",
        to: "/sales/desk",
        permission: "sales.desk",
        module: "payments",
      },
    ];
    registered.count = 3;

    const item = menuApps()
      .find((a) => a.id === "sales")
      ?.sections[0].items.find((i) => i.key === "sales-desk");

    expect(item?.module).toBe("payments");
    expect(
      item &&
        itemVisible(
          item,
          () => true,
          (m) => m !== "payments",
        ),
    ).toBe(false);
    expect(
      item &&
        itemVisible(
          item,
          () => false,
          () => true,
        ),
    ).toBe(false);
    expect(
      item &&
        itemVisible(
          item,
          () => true,
          () => true,
        ),
    ).toBe(true);
  });

  it("does not read a screen's condition for a caller who may not open it", () => {
    const when = vi.fn(() => true);
    const item = {
      key: "plan",
      label: "Plan",
      to: "/settings/plan",
      permission: "plan.view",
      when,
    };
    expect(
      itemVisible(
        item,
        () => false,
        () => true,
      ),
    ).toBe(false);
    expect(
      itemVisible(
        item,
        () => true,
        () => false,
      ),
    ).toBe(false);
    expect(when).not.toHaveBeenCalled();
    expect(
      itemVisible(
        item,
        () => true,
        () => true,
      ),
    ).toBe(true);
    expect(when).toHaveBeenCalledTimes(1);
  });

  it("changes nothing for a group that has none", () => {
    registered.count = 3;

    expect(
      menuApps()
        .find((a) => a.id === "sales")
        ?.sections[0].items.map((i) => i.key),
    ).toEqual(["invoice", "order"]);
  });
});

describe("a screen with a runtime condition", () => {
  const all = () => true;

  it("is hidden while its condition fails, whatever the permissions", () => {
    let on = false;
    const plan = { key: "plan", label: "Plan", to: "/settings/plan", when: () => on };

    expect(itemVisible(plan, all)).toBe(false);
    on = true;
    expect(itemVisible(plan, all)).toBe(true);
    // The permission still applies once the condition holds.
    expect(itemVisible({ ...plan, permission: "plans.read" }, () => false)).toBe(false);
  });

  it("keeps its condition in the derived default, read each time rather than once", () => {
    let on = false;
    salesScreens.list = [{ key: "sales-desk", label: "Desk", to: "/sales/desk", when: () => on }];
    registered.count = 3;
    const desk = findItem("sales", "sales-desk");

    expect(desk && itemVisible(desk, all)).toBe(false);
    on = true;
    expect(desk && itemVisible(desk, all)).toBe(true);
  });
});

describe("the modules a store runs", () => {
  const all = () => true;
  const runs = (modules: string[]) => (module?: string) => !module || modules.includes(module);

  afterEach(() => {
    delete moduleOf.invoice;
  });

  it("drops a resource whose module the store does not run, and keeps one it does", () => {
    moduleOf.invoice = "billing";
    const item = { key: "invoice", label: "Invoices" };
    expect(itemVisible(item, all, runs(["commerce"]))).toBe(false);
    expect(itemVisible(item, all, runs(["billing", "commerce"]))).toBe(true);
  });

  it("filters nothing when no module answer is given (the session names no contexts)", () => {
    moduleOf.invoice = "billing";
    expect(itemVisible({ key: "invoice", label: "Invoices" }, all)).toBe(true);
  });

  it("filters a screen of the product's own by its declared module, and keeps one that names none", () => {
    const desk = { key: "desk", label: "Desk", to: "/billing/desk", module: "billing" };
    expect(itemVisible(desk, all, runs(["commerce"]))).toBe(false);
    expect(itemVisible(desk, all, runs(["billing"]))).toBe(true);
    expect(itemVisible({ ...desk, module: undefined }, all, runs(["commerce"]))).toBe(true);
  });

  it("still asks the permission of an item whose module the store runs", () => {
    moduleOf.invoice = "billing";
    const item = { key: "invoice", label: "Invoices" };
    expect(itemVisible(item, () => false, runs(["billing"]))).toBe(false);
  });

  it("lands on the first item both permitted and run", () => {
    moduleOf.invoice = "billing";
    setMenu(product);
    expect(landingItem("sales", all, runs(["sales"]))?.key).toBe("order");
    expect(landingItem("billing", all, runs(["commerce"]))?.key).toBe("tax");
  });
});

describe("a resource listed under a condition", () => {
  afterEach(() => {
    delete resourceWhen["price-list"];
  });

  it("keeps the condition of its menu rule in the derived default, read each time the menu is drawn", () => {
    let on = false;
    resourceWhen["price-list"] = () => on;
    registered.count = 4;
    const all = () => true;
    const priceList = findItem("sales", "price-list");

    expect(priceList && itemVisible(priceList, all)).toBe(false);
    on = true;
    expect(priceList && itemVisible(priceList, all)).toBe(true);
    // A resource with no condition is always listed.
    const invoice = findItem("sales", "invoice");
    expect(invoice?.when).toBeUndefined();
  });
});

describe("a subgroup's screens in the derived default", () => {
  afterEach(() => {
    setupBucket.screens = undefined;
    setupBucket.order = undefined;
    setupBucket.landing = undefined;
  });

  it("lists them under the subgroup, after its resources", () => {
    setupBucket.screens = [{ key: "price-rules", label: "Rules", to: "/sales/rules" }];
    registered.count = 3;

    const setup = menuApps().find((a) => a.id === "sales")?.sections[1];
    expect(setup?.label).toBe("Setup");
    expect(setup?.items.map((i) => i.key)).toEqual(["price-list", "price-rules"]);
  });

  it("puts a screen the subgroup's names declare in that place, before a resource named after it", () => {
    setupBucket.screens = [{ key: "price-rules", label: "Rules", to: "/sales/rules" }];
    setupBucket.order = ["price-rules", "price-list"];
    registered.count = 3;

    expect(
      menuApps()
        .find((a) => a.id === "sales")
        ?.sections[1].items.map((i) => i.key),
    ).toEqual(["price-rules", "price-list"]);
  });

  it("builds the derived menu again when the conditions are refreshed, so an order read from a run-time fact follows it", () => {
    setupBucket.screens = [{ key: "price-rules", label: "Rules", to: "/sales/rules" }];
    setupBucket.order = ["price-list", "price-rules"];
    registered.count = 3;
    const keys = () =>
      menuApps()
        .find((a) => a.id === "sales")
        ?.sections[1].items.map((i) => i.key);

    expect(keys()).toEqual(["price-list", "price-rules"]);

    // The order changed with a fact the product learned; nothing is rebuilt until it says the facts changed.
    setupBucket.order = ["price-rules", "price-list"];
    expect(keys()).toEqual(["price-list", "price-rules"]);

    refreshMenuConditions();
    expect(keys()).toEqual(["price-rules", "price-list"]);
  });

  it("lands an app on the first item the caller may see, and an overview app on nothing", () => {
    setMenu({
      apps: [
        {
          id: "setup",
          name: "Setup",
          landing: "first-item",
          sections: [
            {
              label: "Store",
              items: [
                { key: "hidden", label: "Hidden", to: "/setup/hidden", when: () => false },
                { key: "invoice", label: "Invoices" },
                { key: "profile", label: "Profile", to: "/setup/profile" },
              ],
            },
          ],
        },
        {
          id: "shop",
          name: "Shop",
          sections: [{ label: "Shop", items: [{ key: "x", label: "X" }] }],
        },
      ],
    });
    // An overview shows for the app that has one, but never for one told to land on its first item.
    setAppOverviews({ shop: { needsYou: [] }, setup: { needsYou: [] } });
    // `invoice` needs billing.invoices.read: without it the profile screen is the first one seen.
    expect(landingItem("setup", () => false)?.key).toBe("profile");
    expect(landingItem("setup", () => true)?.key).toBe("invoice");
    expect(landingItem("shop", () => true)).toBeUndefined();
    expect(landingItem("nope", () => true)).toBeUndefined();
  });

  it("lands an app with no overview on its first item, so no page only repeats the sidebar", () => {
    setMenu({
      apps: [
        {
          id: "shop",
          name: "Shop",
          sections: [{ label: "Shop", items: [{ key: "x", label: "X", to: "/shop/x" }] }],
        },
      ],
    });
    resetAppOverviews();
    expect(landingItem("shop", () => true)?.key).toBe("x");
    setAppOverviews({ shop: { needsYou: [] } });
    expect(landingItem("shop", () => true)).toBeUndefined();
    resetAppOverviews();
  });

  it("carries the group's landing to its app", () => {
    setupBucket.landing = "first-item";
    registered.count = 3;

    expect(menuApps().find((a) => a.id === "sales")?.landing).toBe("first-item");
  });
});

describe("the signed-in person's own screen", () => {
  it("is none until the product names one", () => {
    expect(accountPath()).toBeNull();
  });

  it("is the path the product gave, until the menu is reset", () => {
    setAccountPath("/settings/account");
    expect(accountPath()).toBe("/settings/account");

    setAccountPath(null);
    expect(accountPath()).toBeNull();

    setAccountPath("/me");
    resetMenu();
    expect(accountPath()).toBeNull();
  });
});
