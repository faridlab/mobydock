import { afterEach, describe, expect, it } from "vitest";
import { resetI18n, setLocale } from "@/lib/i18n";
import { valueLabel } from "@/lib/valueLabel";
import { toneOfState } from "../desk/ToneChip";
import { resetStatusTones, setStatusTones, TONE_COLOR, TONE_VARS, teachTone, toneOf } from "./tone";

describe("a status's tone", () => {
  it("follows the state through the words a value is shown in", () => {
    // A submitted record reads "Waiting for approval"; it is still the submitted state.
    expect(toneOf(valueLabel("submitted"))).toBe("info");
    expect(toneOf(valueLabel("pending_approval"))).toBe("warn");
    expect(toneOf(valueLabel("refused"))).toBe("bad");
    expect(toneOf(valueLabel("approved"))).toBe("good");
  });

  it("reads a word the same whatever its case", () => {
    expect(toneOf("In Progress")).toBe(toneOf("In progress"));
    expect(toneOf("POSTED")).toBe("info");
  });

  it("gives a raw value and its label the same tone", () => {
    expect(toneOf("delivered")).toBe("good");
    expect(toneOf("Delivered")).toBe("good");
    expect(toneOf("picked_up")).toBe("good");
    expect(toneOf("expired")).toBe("bad");
    expect(toneOf("ready_to_ship")).toBe("neutral");
  });
});

describe("the purple and orange tones", () => {
  afterEach(() => resetStatusTones());

  it("are never read off a word: only a product gives them to its states", () => {
    for (const word of ["ready", "ready to ship", "in transit", "delivering", "purple", "orange"]) {
      expect(["purple", "orange"]).not.toContain(toneOf(word));
    }
  });

  it("paint a state a product gives them, for one resource or for all", () => {
    setStatusTones({ ready: "purple", delivering: "orange" }, "shipment");
    expect(toneOf("ready", "shipment")).toBe("purple");
    expect(toneOf("Delivering", "shipment")).toBe("orange");
    expect(toneOf("ready")).not.toBe("purple");
    setStatusTones({ handed_over: "purple" });
    expect(toneOf("handed_over")).toBe("purple");
  });

  it("draw from their own tokens, and give a control Mantine's nearest hue", () => {
    expect(TONE_VARS.purple).toEqual({ bg: "var(--bb-purple-wash)", fg: "var(--bb-purple)" });
    expect(TONE_VARS.orange).toEqual({ bg: "var(--bb-orange-wash)", fg: "var(--bb-orange)" });
    expect(TONE_COLOR.purple).toBe("violet");
    expect(TONE_COLOR.orange).toBe("orange");
  });
});

describe("a tone follows the stored value, in any language", () => {
  afterEach(() => {
    resetStatusTones();
    resetI18n();
  });

  it("reads a stored value of several words like the words it is shown in", () => {
    expect(toneOf("out_of_stock")).toBe(toneOf("Out of stock"));
    expect(toneOf("out_of_stock")).toBe("bad");
    expect(toneOf("on_leave")).toBe("warn");
    expect(toneOf("in-stock")).toBe("good");
    expect(toneOf("pending_approval")).toBe("warn");
  });

  it("gives a tone a product set for a value to the words of that value too", () => {
    setStatusTones({ handed_over: "purple" });
    expect(toneOf("handed_over")).toBe("purple");
    expect(toneOf("Handed over")).toBe("purple");
  });

  it("keeps the tone of a state a resource words in another language", () => {
    teachTone("Dibatalkan", "cancelled");
    expect(toneOf("Dibatalkan")).toBe("bad");
    expect(toneOf("cancelled")).toBe("bad");
  });

  it("keeps the tone of the engine's own state word in every language", () => {
    expect(toneOf("Active")).toBe("good");
    setLocale("id");
    expect(toneOf("Aktif")).toBe("good");
  });

  it("is the one tone a desk draws a state in", () => {
    expect(toneOfState("approved")).toBe("good");
    expect(toneOfState("in_progress")).toBe("accent");
    expect(toneOfState("on hold")).toBe("warn");
    expect(toneOfState("rejected")).toBe("crit");
    expect(toneOfState("ready_to_ship")).toBe("neutral");
    expect(toneOfState(null)).toBe("neutral");
    // A tone the product set shows on the desk too, and for one resource only where it says so.
    setStatusTones({ ready_to_ship: "warn" });
    expect(toneOfState("ready_to_ship")).toBe("warn");
    setStatusTones({ queued_up: "good" }, "shipment");
    expect(toneOfState("queued_up", "shipment")).toBe("good");
    expect(toneOfState("queued_up")).toBe("neutral");
  });

  it("keeps the desk's own tone for the states it always drew apart from the lists", () => {
    expect(toneOf("posted")).toBe("info");
    expect(toneOfState("posted")).toBe("good");
    expect(toneOfState("pending")).toBe("accent");
    expect(toneOfState("Scheduled")).toBe("accent");
    expect(toneOfState("overdue")).toBe("warn");
    expect(toneOfState("draft")).toBe("neutral");
    expect(toneOfState("closed")).toBe("neutral");
    expect(toneOfState("low")).toBe("neutral");
    // A tone the product set still wins over the desk's own.
    setStatusTones({ overdue: "bad" });
    expect(toneOfState("overdue")).toBe("crit");
  });
});
