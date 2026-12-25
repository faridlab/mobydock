import { describe, expect, it } from "vitest";
import {
  driverFor,
  fromApi,
  keysetDriver,
  offsetDriver,
  type PageResponse,
  type PagerDriver,
  rangeLabel,
} from "./paging";

/** Walk a driver forward n pages, feeding it a plausible response each time. */
function walk(d: PagerDriver, pages: number, res: (i: number) => PageResponse) {
  let s = d.initial(50);
  for (let i = 0; i < pages; i++) {
    s = d.absorb(s, res(i));
    if (i < pages - 1) s = d.next(s);
  }
  return s;
}
const full = (i: number): PageResponse => ({
  count: 50,
  total: 1_943_000,
  nextCursor: `c${i + 1}`,
  prevCursor: i > 0 ? `c${i - 1}` : null,
});

describe("the pager seam", () => {
  it("offers no way to jump to a page, under either driver", () => {
    // The whole reason the seam exists: an offset driver could, a keyset driver
    // could not, and a screen must not promise what the swap would withdraw.
    for (const d of [offsetDriver, keysetDriver]) {
      expect(Object.keys(d)).not.toContain("goToPage");
    }
  });

  it("hands back the driver the backend can actually serve", () => {
    expect(driverFor().kind).toBe("offset");
    expect(driverFor({ cursors: false }).kind).toBe("offset");
    expect(driverFor({ cursors: true }).kind).toBe("keyset");
  });

  describe("offset driver, which is what ships today", () => {
    it("asks for a 1-based page", () => {
      const s = offsetDriver.next(offsetDriver.initial(25));
      expect(offsetDriver.request(s)).toEqual({ page: 2, pageSize: 25 });
    });

    it("knows there is more from the total it is already given", () => {
      let s = offsetDriver.absorb(offsetDriver.initial(50), { count: 50, total: 120 });
      expect(offsetDriver.canNext(s)).toBe(true);
      s = offsetDriver.absorb(offsetDriver.next(offsetDriver.next(s)), { count: 20, total: 120 });
      expect(offsetDriver.canNext(s)).toBe(false);
    });

    it("falls back to the honest signal when no total came back", () => {
      const short = offsetDriver.absorb(offsetDriver.initial(50), { count: 12 });
      expect(offsetDriver.canNext(short)).toBe(false);
      const brim = offsetDriver.absorb(offsetDriver.initial(50), { count: 50 });
      expect(offsetDriver.canNext(brim)).toBe(true);
    });

    it("cannot go back from the first page", () => {
      expect(offsetDriver.canPrev(offsetDriver.initial(50))).toBe(false);
    });
  });

  describe("keyset driver, which is what #490 unlocks", () => {
    it("sends a cursor rather than an offset, and none on the first page", () => {
      const first = keysetDriver.initial(50);
      expect(keysetDriver.request(first)).toEqual({ pageSize: 50, after: undefined });
      const second = keysetDriver.next(keysetDriver.absorb(first, full(0)));
      expect(keysetDriver.request(second)).toEqual({ pageSize: 50, after: "c1" });
    });

    it("steps back by the cursor it kept, not by arithmetic", () => {
      const at3 = walk(keysetDriver, 3, full);
      expect(keysetDriver.request(at3).after).toBe("c2");
      const back = keysetDriver.prev(at3);
      expect(keysetDriver.request(back).after).toBe("c1");
      expect(back.index).toBe(1);
    });

    it("only claims a next page when the server handed one over", () => {
      const end = keysetDriver.absorb(keysetDriver.initial(50), { count: 50, nextCursor: null });
      expect(keysetDriver.canNext(end)).toBe(false);
    });

    it("costs the same at depth as at the start — the point of the whole exercise", () => {
      // The request for page 40 carries exactly what page 2 carried: a cursor and
      // a size. Nothing about it grows with depth.
      const deep = walk(keysetDriver, 40, full);
      const req = keysetDriver.request(deep);
      expect(Object.keys(req).sort()).toEqual(["after", "pageSize"]);
      expect(req.pageSize).toBe(50);
    });
  });

  describe("the range label", () => {
    it("counts rows, never pages", () => {
      const s = offsetDriver.absorb(offsetDriver.next(offsetDriver.initial(50)), {
        count: 50,
        total: 1200,
      });
      expect(rangeLabel(s)).toMatch(/Rows .*51.*100.* of .*1.200|1,200/);
      expect(rangeLabel(s)).not.toMatch(/page/i);
    });

    it("says a filtered total is approximate rather than pretending", () => {
      const s = offsetDriver.absorb(offsetDriver.initial(50), { count: 50, total: 320_487 });
      expect(rangeLabel(s, { approximate: true })).toContain("about");
    });

    it("drops the total when there is not one, instead of showing zero", () => {
      const s = keysetDriver.absorb(keysetDriver.initial(50), { count: 50, nextCursor: "c1" });
      expect(rangeLabel(s)).toBe("Rows 1–50");
    });

    it("says so plainly when nothing matched", () => {
      expect(rangeLabel(offsetDriver.absorb(offsetDriver.initial(50), { count: 0 }))).toBe(
        "No rows",
      );
    });
  });

  it("returns to the first page when the page size changes", () => {
    // Otherwise "show 200" from page 9 lands somewhere nobody asked for.
    for (const d of [offsetDriver, keysetDriver]) {
      const deep = walk(d, 5, full);
      const resized = d.setPageSize(deep, 200);
      expect(resized.index).toBe(0);
      expect(resized.pageSize).toBe(200);
      expect(d.canPrev(resized)).toBe(false);
    }
  });
});

describe("reading the API's pagination block", () => {
  it("treats a cursor walk's zero total as 'nobody counted', not 'no rows'", () => {
    // The defect this exists to prevent: `count_mode: "none"` ships `total: 0`,
    // and a naive mapping renders "Rows 1–50 of 0" on every cursor page.
    const r = fromApi(50, { count_mode: "none", total: 0, has_more: true, next_cursor: "c1" });
    expect(r.total).toBeUndefined();
    const s = keysetDriver.absorb(keysetDriver.initial(50), r);
    expect(rangeLabel(s)).toBe("Rows 1–50");
    expect(keysetDriver.canNext(s)).toBe(true);
  });

  it("keeps an exact total when the endpoint counted one", () => {
    const r = fromApi(50, { count_mode: "exact", total: 1200 });
    expect(r.total).toBe(1200);
    expect(r.estimated).toBe(false);
  });

  it("marks an estimate as one, so the label can say 'about'", () => {
    const r = fromApi(50, { count_mode: "estimate", total: 320_487 });
    expect(r.estimated).toBe(true);
    const s = offsetDriver.absorb(offsetDriver.initial(50), r);
    expect(rangeLabel(s)).toContain("about");
  });

  it("believes has_more over the presence of a cursor", () => {
    // A backwards page always carries next_cursor, whether or not one follows.
    const end = fromApi(50, { count_mode: "none", has_more: false, next_cursor: "c9" });
    expect(keysetDriver.canNext(keysetDriver.absorb(keysetDriver.initial(50), end))).toBe(false);
  });

  it("defaults to exact when the block predates cursors, so today's lists are unaffected", () => {
    const r = fromApi(25, { total: 80 });
    expect(r.total).toBe(80);
    expect(r.estimated).toBe(false);
  });
});
