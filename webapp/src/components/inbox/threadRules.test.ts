import { describe, expect, it } from "vitest";
import {
  type DeliveryLine,
  dayDividerLabels,
  dayDividers,
  deliveryLines,
  GROUP_WINDOW_MS,
  type GroupPosition,
  type GroupTime,
  groupPositions,
  nextDelivery,
  type SenderKey,
  startsRun,
} from "./threadRules";
import vectors from "./threadRules.vectors.json";

describe("the shared test vectors (threadRules.vectors.json)", () => {
  for (const c of vectors.groupPositions.cases) {
    it(`groupPositions: ${c.name}`, () => {
      // The vector's times are minutes; the rule reads milliseconds.
      const minutes = "minutes" in c ? (c.minutes as Array<number | null>) : [];
      const times: GroupTime[] = minutes.map((m) => (m === null ? null : m * 60_000));
      expect(groupPositions(c.senders as SenderKey[], times)).toEqual(c.expected);
    });
  }

  for (const c of vectors.deliveryLines.cases) {
    it(`deliveryLines: ${c.name}`, () => {
      expect(deliveryLines(c.lines as DeliveryLine[], c.readUpTo)).toEqual(c.expected);
    });
  }

  // A kit turns the vector's day offsets into its own times and day names; here a time is "t<days ago>" and
  // its day is named "day <days ago>", so only whether a divider stands before an item is compared.
  for (const c of vectors.dayBreaks.cases) {
    it(`day dividers: ${c.name}`, () => {
      const times = c.daysAgo.map((n) => (n === null ? null : `t${n}`));
      const found = dayDividers(times, (at) => `day ${at.slice(1)}`).map((d) => d !== null);
      expect(found).toEqual(c.breaks);
    });
  }
});

describe("groupPositions beyond the shared vectors", () => {
  it("reads sender ids as well as booleans", () => {
    expect(groupPositions(["ana", "ana", "budi", "ana"])).toEqual([
      "first",
      "last",
      "single",
      "single",
    ]);
  });

  it("ends a run at an item that is not a bubble (null) and does not group across it", () => {
    expect(groupPositions([true, true, null, true, true])).toEqual([
      "first",
      "last",
      "single",
      "first",
      "last",
    ]);
    expect(groupPositions([null, null])).toEqual(["single", "single"]);
  });
});

describe("the five-minute window beyond the shared vectors", () => {
  const min = (n: number) => n * 60_000;

  it("is five minutes", () => {
    expect(GROUP_WINDOW_MS).toBe(min(5));
  });

  it("ends a run at an item that is not a bubble, however close in time", () => {
    expect(groupPositions(["ayu", "ayu", null, "ayu", "ayu"], [0, 1, 2, 3, 4].map(min))).toEqual([
      "first",
      "last",
      "single",
      "first",
      "last",
    ]);
  });

  it("splits at a pause measured to the next bubble even when a different sender sits between", () => {
    expect(groupPositions(["ayu", "dimas", "ayu"], [0, 1, 2].map(min))).toEqual([
      "single",
      "single",
      "single",
    ]);
  });

  it("takes a time that is not a number as not known", () => {
    expect(groupPositions(["ayu", "ayu", "ayu"], [0, Number.NaN, min(40)])).toEqual([
      "first",
      "mid",
      "last",
    ]);
  });

  it("reads the same without times as before: the sender alone decides", () => {
    expect(groupPositions([true, true, true])).toEqual(["first", "mid", "last"]);
  });

  it("opens a run on its first and single bubbles only", () => {
    const positions: GroupPosition[] = ["single", "first", "mid", "last"];
    expect(positions.map(startsRun)).toEqual([true, true, false, false]);
  });
});

describe("dayDividerLabels", () => {
  it("names the day where it changes, and ignores empty names", () => {
    expect(dayDividerLabels(["Yesterday", "Yesterday", "", "Today", "Today"])).toEqual([
      "Yesterday",
      null,
      null,
      "Today",
      null,
    ]);
  });
});

describe("dayDividers", () => {
  it("gives no divider to a missing time and asks the label function only for real ones", () => {
    const asked: string[] = [];
    const out = dayDividers(["a", null, undefined, "b", "b2"], (at) => {
      asked.push(at);
      return at.startsWith("b") ? "B" : "A";
    });
    expect(out).toEqual(["A", null, null, "B", null]);
    expect(asked).toEqual(["a", "b", "b2"]);
  });

  it("treats a time the label function cannot read as having none", () => {
    expect(dayDividers(["x", "bad", "x"], (at) => (at === "bad" ? "" : "D"))).toEqual([
      "D",
      null,
      null,
    ]);
  });
});

describe("nextDelivery", () => {
  it("walks the happy path: sending, sent, read", () => {
    let state = nextDelivery("sending", "ack");
    expect(state).toBe("sent");
    state = nextDelivery(state, "read");
    expect(state).toBe("read");
  });

  it("fails a post that is not answered and sends it again on retry", () => {
    expect(nextDelivery("sending", "fail")).toBe("failed");
    expect(nextDelivery("failed", "retry")).toBe("sending");
    expect(nextDelivery(nextDelivery("failed", "retry"), "ack")).toBe("sent");
  });

  it("never moves a settled state backwards or sideways", () => {
    expect(nextDelivery("read", "ack")).toBe("read");
    expect(nextDelivery("read", "fail")).toBe("read");
    expect(nextDelivery("read", "retry")).toBe("read");
    expect(nextDelivery("sent", "fail")).toBe("sent");
    expect(nextDelivery("sent", "retry")).toBe("sent");
    expect(nextDelivery("sent", "ack")).toBe("sent");
  });

  it("does not read a message that is not stored", () => {
    expect(nextDelivery("sending", "read")).toBe("sending");
    expect(nextDelivery("failed", "read")).toBe("failed");
    expect(nextDelivery("failed", "ack")).toBe("failed");
    expect(nextDelivery("failed", "fail")).toBe("failed");
  });
});
