import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * `AUTH_BYPASS` switches the sign-in off, so anything but the exact string "true" must leave it on. The
 * production floor (`import.meta.env.DEV`) is compiled by `vite build` and cannot be exercised here.
 */
async function loadFlag() {
  vi.resetModules();
  return (await import("@/lib/config")).AUTH_BYPASS;
}

afterEach(() => vi.unstubAllEnvs());

describe("AUTH_BYPASS", () => {
  it('is on only for the exact string "true"', async () => {
    vi.stubEnv("VITE_AUTH_BYPASS", "true");
    expect(await loadFlag()).toBe(true);
  });

  it.each([undefined, "", "false", "1", "yes", "on", "TRUE"])("is off for %o", async (value) => {
    vi.stubEnv("VITE_AUTH_BYPASS", value as string);
    expect(await loadFlag()).toBe(false);
  });
});
