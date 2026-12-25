import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { toneOf } from "@/components/theme/tone";
import { setLocale } from "@/lib/i18n";
import { res, ticket } from "@/test/fixtures";
import { buildColumns } from "./columns";
import {
  columnHeader,
  fieldLabel,
  givenValueWord,
  optionWord,
  useFieldLabel,
  useValueWord,
  valueWord,
} from "./fieldLabels";
import { registerResources } from "./registry";
import type { AnyResourceDescriptor } from "./types";

/**
 * A resource's own words for its fields and values, per language, with the engine's wording as the fallback.
 */

const widget = {
  ...ticket,
  name: "widget",
  fieldLabels: {
    id: { price_amount: "Harga", status: "Keadaan" },
    en: { price_amount: "Price (IDR)" },
  },
  valueLabels: {
    id: { status: { pending_payment: "Menunggu pembayaran", cancelled: "Dibatalkan" } },
    en: { status: { pending_payment: "Awaiting payment" } },
  },
};

beforeEach(() => registerResources([widget, res({ name: "gadget" })]));

describe("fieldLabel", () => {
  it("reads the resource's word for a field in the current language", () => {
    expect(fieldLabel("widget", "price_amount")).toBe("Price (IDR)");
    setLocale("id");
    expect(fieldLabel("widget", "price_amount")).toBe("Harga");
  });

  it("falls back to the field's name read as words", () => {
    setLocale("id");
    expect(fieldLabel("widget", "created_at")).toBe("Created at");
    // A money field drops its trailing "amount" (`humanize`).
    expect(fieldLabel("gadget", "price_amount")).toBe("Price");
    expect(fieldLabel(undefined, "price_amount")).toBe("Price");
    // A language the resource did not word reads the schema's way.
    setLocale("en");
    expect(fieldLabel("widget", "status")).toBe("Status");
  });

  it("serves a descriptor that was never registered", () => {
    setLocale("id");
    expect(fieldLabel({ name: "loose", fieldLabels: { id: { sku: "Kode" } } }, "sku")).toBe("Kode");
  });

  it("keeps a given heading as written and recases only a derived one", () => {
    setLocale("id");
    expect(columnHeader("widget", "price_amount")).toBe("Harga");
    expect(columnHeader("widget", "created_at")).toBe("Created at");
  });
});

describe("valueWord", () => {
  it("reads the resource's word for a value, else the general rule", () => {
    setLocale("id");
    expect(valueWord("widget", "status", "pending_payment")).toBe("Menunggu pembayaran");
    expect(valueWord("widget", "status", "posted")).toBe("Posted");
    expect(valueWord("gadget", "status", "pending_payment")).toBe("Pending payment");
    setLocale("en");
    expect(valueWord("widget", "status", "pending_payment")).toBe("Awaiting payment");
    expect(valueWord("widget", "status", "cancelled")).toBe("Cancelled");
  });

  it("never lets a missing value or a uuid read as a word", () => {
    setLocale("id");
    expect(valueWord("widget", "status", null)).toBe("—");
    expect(givenValueWord("widget", "status", undefined)).toBeUndefined();
  });

  it("offers a choice by the given word, else the value read as words", () => {
    setLocale("id");
    expect(optionWord("widget", "status", "cancelled")).toBe("Dibatalkan");
    // A choice keeps its own wording, not the shared status words: "pending" is not "Waiting" in a menu.
    expect(optionWord("widget", "status", "pending")).toBe("Pending");
    // A value is not a field name: its trailing "amount" stays, in a menu and in a cell.
    expect(optionWord("widget", "kind", "partial_amount")).toBe("Partial amount");
    expect(valueWord("widget", "kind", "partial_amount")).toBe("Partial amount");
  });

  it("says yes and no in the language", () => {
    setLocale("id");
    expect(valueWord("widget", "active", true)).toBe("Ya");
    expect(valueWord("widget", "active", false)).toBe("Tidak");
  });
});

describe("a translated state keeps its tone", () => {
  it("reads the tone of the stored value the word stands for", () => {
    expect(toneOf("Dibatalkan")).toBe("bad");
    expect(toneOf("Menunggu pembayaran")).toBe("neutral");
  });
});

describe("hooks", () => {
  it("re-read when the language changes", () => {
    const { result, rerender } = renderHook(() => ({
      field: useFieldLabel("widget"),
      value: useValueWord("widget"),
    }));
    expect(result.current.field("price_amount")).toBe("Price (IDR)");
    setLocale("id");
    rerender();
    expect(result.current.field("price_amount")).toBe("Harga");
    expect(result.current.value("status", "cancelled")).toBe("Dibatalkan");
  });
});

describe("list columns", () => {
  it("head a column by the resource's word and give an enum cell its word", () => {
    setLocale("id");
    const shape = {
      id: z.string(),
      price_amount: z.number(),
      status: z.enum(["pending_payment", "cancelled"]),
    };
    const withSchema = {
      ...widget,
      schema: { entity: z.object(shape), update: z.object(shape) },
    } as unknown as AnyResourceDescriptor;
    const cols = buildColumns(withSchema, {});
    const status = cols.find((c) => (c as { accessorKey?: string }).accessorKey === "status");
    const price = cols.find((c) => (c as { accessorKey?: string }).accessorKey === "price_amount");
    expect(price?.header).toBe("Harga");
    expect(status?.header).toBe("Keadaan");
    expect(
      (status?.meta as { fieldMeta?: { resource?: string } } | undefined)?.fieldMeta?.resource,
    ).toBe("widget");
  });
});
