import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** `@/resources` and `@/shellSetup` are mocked so a case counts how often each chunk is asked for and can make one fail. */
const chunk = vi.hoisted(() => ({
  loads: 0,
  setupLoads: 0,
  failNext: false,
  failSetupNext: false,
}));

const stored = vi.hoisted(() => ({ user: null as unknown }));
vi.mock("@/auth/tokenStore", () => ({ tokenStore: { getCachedUser: () => stored.user } }));

async function fresh() {
  vi.resetModules();
  chunk.loads = 0;
  chunk.setupLoads = 0;
  vi.doMock("@/resources", () => {
    chunk.loads += 1;
    if (chunk.failNext) {
      chunk.failNext = false;
      throw new Error("chunk failed to load");
    }
    return { loaded: true };
  });
  vi.doMock("@/shellSetup", () => {
    chunk.setupLoads += 1;
    if (chunk.failSetupNext) {
      chunk.failSetupNext = false;
      throw new Error("setup chunk failed to load");
    }
    return { loaded: true };
  });
  return import("./loadResources");
}

beforeEach(() => {
  stored.user = null;
  chunk.failNext = false;
  chunk.failSetupNext = false;
});
afterEach(() => {
  vi.useRealTimers();
});

describe("loadResources", () => {
  it("fetches the registry and the shell setup once however often it is asked", async () => {
    const { loadResources } = await fresh();
    await Promise.all([loadResources(), loadResources()]);
    await loadResources();
    expect(chunk.loads).toBe(1);
    expect(chunk.setupLoads).toBe(1);
  });

  it("tries the shell setup again after it failed, and keeps the registry it already has", async () => {
    const { loadResources } = await fresh();
    chunk.failSetupNext = true;
    await expect(loadResources()).rejects.toThrow();
    await expect(loadResources()).resolves.toBeDefined();
    expect(chunk.setupLoads).toBe(2);
  });

  it("tries again after a fetch that failed", async () => {
    const { loadResources } = await fresh();
    chunk.failNext = true;
    await expect(loadResources()).rejects.toThrow();
    await expect(loadResources()).resolves.toBeDefined();
  });
});

describe("loadShellSetup", () => {
  it("fetches only the shell setup, once, and loadResources shares that fetch", async () => {
    const { loadShellSetup, loadResources } = await fresh();
    await Promise.all([loadShellSetup(), loadShellSetup()]);
    expect(chunk.loads).toBe(0);
    expect(chunk.setupLoads).toBe(1);
    await loadResources();
    expect(chunk.loads).toBe(1);
    expect(chunk.setupLoads).toBe(1);
  });

  it("tries again after a fetch that failed", async () => {
    const { loadShellSetup } = await fresh();
    chunk.failSetupNext = true;
    await expect(loadShellSetup()).rejects.toThrow();
    await expect(loadShellSetup()).resolves.toBeDefined();
  });
});

describe("warmResources", () => {
  it("starts at once for a returning session", async () => {
    const { warmResources } = await fresh();
    stored.user = { id: "u1" };
    warmResources();
    await vi.waitFor(() => expect(chunk.loads).toBe(1));
  });

  it("waits for idle time when nobody is signed in, so the sign-in page's first paint is not held up", async () => {
    vi.useFakeTimers();
    const { warmResources } = await fresh();
    warmResources();
    expect(chunk.loads).toBe(0);
    await vi.advanceTimersByTimeAsync(2000);
    expect(chunk.loads).toBe(1);
  });
});
