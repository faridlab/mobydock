import { describe, expect, it } from "vitest";
import { z } from "zod";
import { buildResources } from "./buildResources";

const PATH = "/src/generated/backbone_shop/domain/entity/Product.schema.ts";
const schemaModule = {
  productSchema: z.object({ id: z.string(), name: z.string(), price: z.number() }),
};

const REPO = "/src/generated/backbone_shop/infrastructure/ProductRepositoryImpl.ts";

const build = (config?: Record<string, unknown>) =>
  buildResources({
    schemas: { [PATH]: schemaModule },
    repositories: { [REPO]: { getProductRepository: () => ({}) } },
    apiClients: {},
    allSchemaPaths: [PATH],
    configs: new Map(config ? [["product", config]] : []),
  }).resources[0];

describe("a resource config's escape hatches", () => {
  it("carries a hand-rendered column and a field's own input onto the descriptor", () => {
    const cell = () => null;
    const input = () => null;
    const d = build({
      columns: [{ field: "price", cell }],
      fields: [{ field: "name", input }],
    });
    expect(d?.columns?.[0]).toMatchObject({ field: "price", cell });
    expect(d?.fields?.[0]).toMatchObject({ field: "name", input });
  });

  it("carries the resource's own icon onto the descriptor", () => {
    const icon = () => null;
    expect(build({ icon })?.icon).toBe(icon);
    expect(build()?.icon).toBeUndefined();
  });

  it("carries a list's next-move look onto the descriptor, and leaves it unset by default", () => {
    expect(build({ nextMove: "lead" })?.nextMove).toBe("lead");
    expect(build()?.nextMove).toBeUndefined();
  });

  it("leaves both unset where the config says nothing", () => {
    const d = build();
    expect(d?.name).toBe("product");
    expect(d?.columns).toBeUndefined();
    expect(d?.fields).toBeUndefined();
  });
});

describe("an entity the product draws itself", () => {
  it("builds no resource for it, and does not report its config folder as matching nothing", () => {
    const built = buildResources({
      schemas: { [PATH]: schemaModule },
      repositories: { [REPO]: { getProductRepository: () => ({}) } },
      apiClients: {},
      allSchemaPaths: [PATH],
      configs: new Map([["product", { ownScreen: true }]]),
    });
    expect(built.resources).toEqual([]);
    expect(built.unusedConfigs).toEqual([]);
  });
});

describe("a resource config's list and record knobs", () => {
  it("carries bulk moves, the history switch, the create wording and the kept columns onto the descriptor", () => {
    const bulkActions = [{ id: "hold", label: "Hold", batch: { path: "api/v1/products/hold" } }];
    const d = build({
      bulkActions,
      history: false,
      createLabel: "Add a product",
      keepEmpty: ["price"],
    });
    expect(d?.bulkActions).toBe(bulkActions);
    expect(d?.history).toBe(false);
    expect(d?.createLabel).toBe("Add a product");
    expect(d?.keepEmpty).toEqual(["price"]);
  });

  it("leaves them unset where the config says nothing, so every default holds", () => {
    const d = build({});
    expect(d?.bulkActions).toBeUndefined();
    expect(d?.history).toBeUndefined();
    expect(d?.createLabel).toBeUndefined();
    expect(d?.keepEmpty).toBeUndefined();
  });
});

describe("a resource's default permissions", () => {
  it("reads the generated spelling: the entity in snake_case, an action each", () => {
    expect(build()?.permissions).toEqual({
      read: "product:read",
      create: "product:create",
      update: "product:update",
      delete: "product:delete",
      restore: "product:restore",
      purge: "product:purge",
    });
  });

  it("names a multi-word entity the way the generated permissions do", () => {
    const path = "/src/generated/shop/domain/entity/PreOrderBatch.schema.ts";
    const repo = "/src/generated/shop/infrastructure/PreOrderBatchRepositoryImpl.ts";
    const d = buildResources({
      schemas: { [path]: { preOrderBatchSchema: z.object({ id: z.string(), name: z.string() }) } },
      repositories: { [repo]: { getPreOrderBatchRepository: () => ({}) } },
      apiClients: {},
      allSchemaPaths: [path],
      configs: new Map(),
    }).resources[0];
    expect(d?.permissions?.read).toBe("pre_order_batch:read");
  });

  it("is replaced, not merged, by the resource config's own `permissions`", () => {
    expect(
      build({ permissions: { read: "catalog:view", write: "catalog:edit" } })?.permissions,
    ).toEqual({
      read: "catalog:view",
      write: "catalog:edit",
    });
  });
});

describe("fields a create form asks for beyond the entity's own (createExtras)", () => {
  it("are checked and kept by the create schema only", () => {
    const d = build({ createExtras: { upload_key: z.string().uuid().optional() } });
    const key = "0e71ffd3-b24c-49aa-a109-2d6a444f048d";
    const created = d?.schema.create.parse({ id: "p1", name: "Bor", price: 1, upload_key: key });
    expect(created).toMatchObject({ upload_key: key });
    expect(() =>
      d?.schema.create.parse({ id: "p1", name: "Bor", price: 1, upload_key: "x" }),
    ).toThrow();
    expect(
      d?.schema.update.parse({ id: "p1", name: "Bor", price: 1, upload_key: key }),
    ).not.toHaveProperty("upload_key");
    expect(
      d?.schema.entity?.parse({ id: "p1", name: "Bor", price: 1, upload_key: key }),
    ).not.toHaveProperty("upload_key");
  });
});
