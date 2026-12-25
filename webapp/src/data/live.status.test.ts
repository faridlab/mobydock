import { afterEach, describe, expect, it } from "vitest";
import { toneOf } from "@/components/theme/tone";
import { buildResources } from "@/crud/buildResources";
import { resetI18n, setLocale } from "@/lib/i18n";
import { generatedSources, teamFields } from "@/test/fixtures";
import { planFields, toSeedRecord } from "./live";

afterEach(() => resetI18n());

/** A resource with no state of its own shows the engine's "active", in the language in use, in the tone of active. */
const team = (config: Record<string, unknown> = {}) =>
  buildResources(
    generatedSources(
      [{ module: "fixture_org", entity: "Team", schema: teamFields, repository: {} }],
      new Map([["team", config]]),
    ),
  ).resources[0];

describe("the state of a record whose resource has none", () => {
  it("reads in the language in use and keeps the tone of active", () => {
    const row = { id: "t-1", name: "Crew" };
    const plan = planFields(team());
    expect(toSeedRecord(row, plan).status).toBe("Active");
    expect(toneOf(toSeedRecord(row, plan).status)).toBe("good");
    setLocale("id");
    expect(toSeedRecord(row, plan).status).toBe("Aktif");
    expect(toneOf(toSeedRecord(row, plan).status)).toBe("good");
  });

  it("shows none when the resource says it has no status", () => {
    const plan = planFields(team({ identity: { status: false } }));
    expect(toSeedRecord({ id: "t-1", name: "Crew" }, plan).status).toBe("");
  });
});
