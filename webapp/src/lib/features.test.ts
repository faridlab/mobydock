import { afterEach, describe, expect, it } from "vitest";
import { backendLacks, setBackendFeatures } from "./features";

afterEach(() => setBackendFeatures(null));

describe("backendLacks", () => {
  it("is false for every feature until a reader is given", () => {
    expect(backendLacks("team")).toBe(false);
  });

  it("is true only where the reader says the feature is absent", () => {
    setBackendFeatures((feature) =>
      feature === "team" ? false : feature === "chat" ? true : undefined,
    );
    expect(backendLacks("team")).toBe(true);
    expect(backendLacks("chat")).toBe(false);
    expect(backendLacks("other")).toBe(false);
  });

  it("forgets the reader when it is set to null", () => {
    setBackendFeatures(() => false);
    setBackendFeatures(null);
    expect(backendLacks("team")).toBe(false);
  });
});
