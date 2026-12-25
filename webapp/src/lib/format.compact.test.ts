import { afterEach, describe, expect, it } from "vitest";
import { tabCount } from "@/components/datatable/ListTabs";
import { setLocale } from "@/lib/i18n/core";
import { formatCompactCount } from "./format";

afterEach(() => setLocale("en"));

describe("a count in a small badge", () => {
  it("is the number itself up to 999", () => {
    expect(formatCompactCount(0)).toBe("0");
    expect(formatCompactCount(99)).toBe("99");
    expect(formatCompactCount(999)).toBe("999");
  });

  it("is thousands with one decimal in English, cut rather than rounded up", () => {
    setLocale("en");
    expect(formatCompactCount(1000)).toBe("1k");
    expect(formatCompactCount(5840)).toBe("5.8k");
    expect(formatCompactCount(5899)).toBe("5.8k");
    expect(formatCompactCount(12_300)).toBe("12.3k");
    expect(formatCompactCount(2_400_000)).toBe("2.4M");
  });

  it("is written the Indonesian way in Indonesian", () => {
    setLocale("id");
    expect(formatCompactCount(5840)).toBe("5,8rb");
    expect(formatCompactCount(1000)).toBe("1rb");
    expect(formatCompactCount(2_400_000)).toBe("2,4jt");
  });
});

describe("a tab's count", () => {
  it("shows nothing for zero or unknown, the exact number up to 999, then the compact form", () => {
    setLocale("en");
    expect(tabCount(undefined)).toBeUndefined();
    expect(tabCount(0)).toBeUndefined();
    expect(tabCount(42)).toBe("42");
    expect(tabCount(100)).toBe("100");
    expect(tabCount(150)).toBe("150");
    expect(tabCount(5800)).toBe("5.8k");
    setLocale("id");
    expect(tabCount(5800)).toBe("5,8rb");
  });
});
