import { describe, expect, it } from "vitest";
import { linkHref } from "./linkHref";

describe("linkHref", () => {
  it("takes a web page or an email address", () => {
    expect(linkHref("https://example.com/a?b=1")).toBe("https://example.com/a?b=1");
    expect(linkHref("  http://example.com  ")).toBe("http://example.com");
    expect(linkHref("mailto:sales@example.com")).toBe("mailto:sales@example.com");
    expect(linkHref("mailto:sales@example.com?subject=Hi")).toBe(
      "mailto:sales@example.com?subject=Hi",
    );
  });

  it("reads an address typed without a scheme as https, and a bare email as mailto", () => {
    expect(linkHref("example.com/page")).toBe("https://example.com/page");
    expect(linkHref("sales@example.com")).toBe("mailto:sales@example.com");
  });

  it("refuses anything a link could run or open besides a page or an email", () => {
    for (const bad of [
      "javascript:alert(1)",
      "JAVASCRIPT:alert(1)",
      "data:text/html,<b>x</b>",
      "file:///etc/passwd",
      "ftp://example.com",
      "tel:+62123",
      "vbscript:x",
    ])
      expect(linkHref(bad), bad).toBeNull();
  });

  it("refuses what is not an address", () => {
    for (const bad of [
      "",
      "   ",
      "two words",
      "https://",
      "https://nodot",
      "mailto:",
      "mailto:nobody",
    ])
      expect(linkHref(bad), bad).toBeNull();
  });
});
