import { describe, expect, it } from "vitest";
import { planFields } from "@/data/live";
import { gadgetFields, generatedSources } from "@/test/fixtures";
import { buildResources } from "./buildResources";
import { identityFields, pictureOf } from "./identity";

const gadget = (config: Record<string, unknown>) =>
  buildResources(
    generatedSources(
      [{ module: "fixture_shop", entity: "Gadget", schema: gadgetFields, repository: {} }],
      new Map([["gadget", config]]),
    ),
  ).resources[0];

describe("the fields a record's own name reads", () => {
  it("finds what the title and subtitle read by calling them on an empty record", () => {
    expect(
      identityFields({
        title: (r) => String(r.name ?? ""),
        subtitle: (r) => [r.sku, (r.maker as { name?: string } | undefined)?.name].join(" · "),
      }).sort(),
    ).toEqual(["maker", "name", "sku"]);
  });

  it("takes the fields a resource names outright over the guess", () => {
    expect(identityFields({ title: (r) => String(r.name), fields: ["sku"] })).toEqual(["sku"]);
  });

  it("does not show again as a column what the title or subtitle already says", () => {
    const listSchema = gadgetFields.pick({
      sku: true,
      price_amount: true,
      maker: true,
      stock: true,
    });
    const plain = planFields(gadget({ listSchema }));
    expect(plain.cells).toContain("sku");
    const named = planFields(
      gadget({
        listSchema,
        identity: {
          title: (r: Record<string, unknown>) => String(r.name),
          subtitle: (r: Record<string, unknown>) => `${r.sku} · ${r.maker}`,
        },
      }),
    );
    expect(named.cells).not.toContain("sku");
    expect(named.cells).not.toContain("maker");
    expect(named.cells).toEqual(["price_amount", "stock"]);
  });
});

describe("what a record is pictured by", () => {
  it("is a photo tile with the address, or with none for a record without a photo", () => {
    const identity = { image: (r: Record<string, unknown>) => (r.photo_url as string) ?? null };
    expect(pictureOf(identity, { photo_url: "/a.webp" })).toEqual({
      kind: "image",
      src: "/a.webp",
      shape: "square",
    });
    expect(pictureOf(identity, {})).toEqual({ kind: "image", src: null, shape: "square" });
    expect(pictureOf({ ...identity, imageShape: "wide" }, {})?.kind).toBe("image");
  });

  it("is an avatar for a person, and nothing for a resource that names no picture", () => {
    expect(pictureOf({ avatar: true }, {})).toEqual({ kind: "avatar", src: null });
    expect(pictureOf({ title: () => "x" }, {})).toBeUndefined();
  });
});
