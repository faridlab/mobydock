import type { KyInstance } from "ky";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setActionPermissions } from "./actionPermissions";
import {
  clearWorkspaces,
  currentWorkspaceId,
  joinPermissions,
  loadWorkspaces,
  pickWorkspace,
  rememberedWorkspace,
  rememberWorkspace,
  retryWorkspaces,
  setWorkspaces,
  switchWorkspace,
  useWorkspaceStore,
  type Workspace,
  type WorkspaceAdapter,
  workspacePath,
  workspacePermissions,
} from "./workspace";

/**
 * The current workspace: read once a person is signed in, the remembered one opened while they still belong to it,
 * its grants read on every switch, and a stale answer never overwriting a newer choice.
 */
const http = {} as KyInstance;

const north: Workspace = { id: "ws-north", name: "North branch", role: "owner" };
const south: Workspace = { id: "ws-south", name: "South branch", role: "staff" };

function adapterOf(over: Partial<WorkspaceAdapter> = {}): WorkspaceAdapter {
  return { list: vi.fn().mockResolvedValue([north, south]), ...over };
}

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
});

afterEach(() => {
  setWorkspaces(null);
  setActionPermissions(null);
});

describe("choosing and remembering the workspace", () => {
  it("opens the remembered one while the person still belongs to it, else the first", () => {
    expect(pickWorkspace([north, south], "ws-south")).toBe("ws-south");
    expect(pickWorkspace([north, south], "ws-gone")).toBe("ws-north");
    expect(pickWorkspace([north, south], null)).toBe("ws-north");
    expect(pickWorkspace([], "ws-south")).toBeNull();
  });

  it("remembers per tab first, then per device, per account", () => {
    localStorage.setItem("bb.workspace.u1", "ws-north");
    expect(rememberedWorkspace("u1")).toBe("ws-north");
    sessionStorage.setItem("bb.workspace.u1", "ws-south");
    expect(rememberedWorkspace("u1")).toBe("ws-south");
    expect(rememberedWorkspace("u2")).toBeNull();
    rememberWorkspace("u2", "ws-north");
    expect(sessionStorage.getItem("bb.workspace.u2")).toBe("ws-north");
    expect(localStorage.getItem("bb.workspace.u2")).toBe("ws-north");
  });
});

describe("loading and switching", () => {
  it("does nothing while the product has not turned it on", async () => {
    await loadWorkspaces(http, "u1");
    expect(useWorkspaceStore.getState().status).toBe("idle");
  });

  it("opens the remembered workspace with the grants the list gives", async () => {
    sessionStorage.setItem("bb.workspace.u1", "ws-south");
    setWorkspaces({ adapter: adapterOf() });
    await loadWorkspaces(http, "u1");
    const st = useWorkspaceStore.getState();
    expect(st.status).toBe("ready");
    expect(currentWorkspaceId()).toBe("ws-south");
    expect(st.grants?.role).toBe("staff");
  });

  it("reads the grants of each workspace it opens, and resets every read on a switch", async () => {
    const grants = vi.fn(async (_http: KyInstance, id: string) =>
      id === "ws-north" ? { actions: ["refund_order"] } : { actions: [] },
    );
    setWorkspaces({ adapter: adapterOf({ grants }) });
    setActionPermissions({ refund_order: "order:refund" });
    await loadWorkspaces(http, "u1");
    expect(workspacePermissions(useWorkspaceStore.getState().grants)).toEqual(["order:refund"]);

    await switchWorkspace("ws-south");
    expect(grants).toHaveBeenLastCalledWith(http, "ws-south");
    expect(currentWorkspaceId()).toBe("ws-south");
    expect(workspacePermissions(useWorkspaceStore.getState().grants)).toEqual([]);
    expect(localStorage.getItem("bb.workspace.u1")).toBe("ws-south");
  });

  it("ignores a switch to a workspace the person does not have", async () => {
    setWorkspaces({ adapter: adapterOf() });
    await loadWorkspaces(http, "u1");
    await switchWorkspace("ws-elsewhere");
    expect(currentWorkspaceId()).toBe("ws-north");
  });

  it("says when the person has none", async () => {
    setWorkspaces({ adapter: adapterOf({ list: vi.fn().mockResolvedValue([]) }) });
    await loadWorkspaces(http, "u1");
    expect(useWorkspaceStore.getState().status).toBe("empty");
    expect(currentWorkspaceId()).toBeNull();
  });

  it("keeps a failure, and asks again on retry", async () => {
    const list = vi.fn().mockRejectedValueOnce(new Error("down")).mockResolvedValue([north]);
    setWorkspaces({ adapter: adapterOf({ list }) });
    await loadWorkspaces(http, "u1");
    expect(useWorkspaceStore.getState().status).toBe("failed");
    await retryWorkspaces();
    expect(useWorkspaceStore.getState().status).toBe("ready");
    expect(currentWorkspaceId()).toBe("ws-north");
  });

  it("drops an answer that arrives after the session ended", async () => {
    let answer: (list: Workspace[]) => void = () => {};
    const list = vi.fn(() => new Promise<Workspace[]>((resolve) => (answer = resolve)));
    setWorkspaces({ adapter: adapterOf({ list }) });
    const loading = loadWorkspaces(http, "u1");
    clearWorkspaces();
    answer([north]);
    await loading;
    expect(useWorkspaceStore.getState().status).toBe("idle");
    expect(currentWorkspaceId()).toBeNull();
  });
});

describe("reading the open workspace", () => {
  it("puts its id in a path, and refuses a path while none is open", async () => {
    expect(() => workspacePath("v1/scopes/:workspace/items")).toThrow();
    setWorkspaces({
      adapter: adapterOf({ list: vi.fn().mockResolvedValue([{ id: "a b", name: "A" }]) }),
    });
    await loadWorkspaces(http, "u1");
    expect(workspacePath("v1/scopes/:workspace/items")).toBe("v1/scopes/a%20b/items");
    expect(workspacePath("v1/scopes/:workspace")).toBe("v1/scopes/a%20b");
    expect(workspacePath("v1/scopes/:workspaces")).toBe("v1/scopes/:workspaces");
  });

  it("joins the workspace's grants to the session's, and leaves them alone when it says nothing", () => {
    const held = new Set(["product:read"]);
    expect(joinPermissions(held, undefined)).toBe(held);
    expect([...(joinPermissions(undefined, ["order:refund"]) ?? [])]).toEqual(["order:refund"]);
    expect([...(joinPermissions(held, ["order:refund"]) ?? [])]).toEqual([
      "product:read",
      "order:refund",
    ]);
    expect(workspacePermissions(null)).toBeUndefined();
    expect(workspacePermissions({ role: "staff" })).toBeUndefined();
  });
});
