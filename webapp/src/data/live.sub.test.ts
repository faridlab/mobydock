import { beforeAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { buildResources } from "@/crud/buildResources";
import { getResource, registerResources } from "@/crud/registry";
import type { AnyResourceDescriptor } from "@/crud/types";
import { generatedSources } from "@/test/fixtures";
import { planFields, toSeedRecord } from "./live";

/**
 * The line under a row's name when the resource wrote none comes from the code, number or slug the row carries; a
 * value that is only an id is never offered as that line.
 */
const parcelFields = z.object({
  id: z.string(),
  name: z.string(),
  number: z.string(),
  status: z.enum(["waiting", "packed"]),
});
const repo = { findAll: vi.fn(), findById: vi.fn(), count: vi.fn(), delete: vi.fn() };

beforeAll(() => {
  registerResources(
    buildResources(
      generatedSources(
        [{ module: "fixture_ship", entity: "Parcel", schema: parcelFields, repository: repo }],
        new Map<string, Record<string, unknown>>([["parcel", {}]]),
      ),
    ).resources,
  );
});

const sub = (code: string, d?: AnyResourceDescriptor) => {
  const descriptor = d ?? (getResource("parcel") as AnyResourceDescriptor);
  return toSeedRecord(
    { id: "p-1", name: "Parcel one", number: code, status: "waiting" },
    planFields(descriptor),
  ).sub;
};

describe("a row's derived subtitle", () => {
  it("is the code the row carries", () => {
    expect(sub("PX-1")).toBe("PX-1");
  });

  it("is not an id fragment, whole or cut to its first segment", () => {
    expect(sub("01a1c50a")).toBe("");
    expect(sub("01a1c50a…")).toBe("");
    expect(sub("3f2504e0-4f89-11d3-9a0c-0305e82c3301")).toBe("");
  });

  it("keeps a number that only looks like one, and a code with letters beyond hex", () => {
    expect(sub("12345678")).toBe("12345678");
    expect(sub("ABCDEFAB")).toBe("ABCDEFAB");
    expect(sub("SHIP0001")).toBe("SHIP0001");
  });

  it("leaves a subtitle the resource wrote itself alone", () => {
    const own = {
      ...(getResource("parcel") as AnyResourceDescriptor),
      identity: { subtitle: () => "01a1c50a" },
    } as AnyResourceDescriptor;
    expect(sub("PX-1", own)).toBe("01a1c50a");
  });
});
