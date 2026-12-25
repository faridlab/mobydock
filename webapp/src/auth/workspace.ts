import type { KyInstance } from "ky";
import { create } from "zustand";
import { getLocale, type Locale } from "@/lib/i18n/core";
import { queryClient } from "@/lib/query/queryClient";
import { grantedPermissions } from "./actionPermissions";

/**
 * The current workspace: for a product whose every route is scoped by an organisation, a store or a workspace id
 * (`/v1/<scope>/:id/...`), and whose people may belong to several.
 *
 * Off until a product calls `setWorkspaces` once at startup. Then, once a person is signed in:
 *  - their workspaces are read from the product's adapter, and one is current;
 *  - the choice is remembered for the tab (sessionStorage) and for the device (localStorage), per account: a new
 *    tab opens on the device's last choice, and two tabs can stay in two workspaces;
 *  - the shell offers a switcher (the person's menu, or the sidebar's head), hidden when there is only one;
 *  - screens read it with `useCurrentWorkspace()`, and data code with `currentWorkspaceId()` or `workspacePath()`;
 *  - the workspace's own grants (its `permissions`, or its allowed `actions` through `setActionPermissions`) join
 *    the session's, so `can()`, menus and locks follow the role the person holds in the current workspace.
 *
 * Product-neutral: the skeleton calls it a workspace; the product names it in its own words (`label`).
 */

/** What the person holds in one workspace. Each part is optional; absent parts leave the session's grants alone. */
export interface WorkspaceGrants {
  /** The person's role here, by key, for display. */
  role?: string | null;
  /** Permissions held here, in the `entity:action` spelling. */
  permissions?: string[];
  /** The acts the service allows here by name; read through `setActionPermissions`. */
  actions?: string[];
}

/** One workspace the person belongs to. */
export interface Workspace extends WorkspaceGrants {
  id: string;
  name: string;
  /** A second line under the name in the switcher (a handle, a city, a plan). */
  description?: string;
  /** A square picture for the workspace. */
  icon?: string;
}

/** The seam to the product's service: which workspaces the person has, and what they hold in one. */
export interface WorkspaceAdapter {
  /** The signed-in person's workspaces, in the order the switcher shows them. */
  list(http: KyInstance): Promise<Workspace[]>;
  /**
   * The person's grants in one workspace, read each time it becomes current. Absent: what `list` said of it applies.
   * A service that answers the role and allowed actions per workspace (`GET /<scope>/:id/me`) answers here.
   */
  grants?(http: KyInstance, id: string): Promise<WorkspaceGrants>;
}

/** Words in each language, or one text for all. */
export type WorkspaceText = string | Partial<Record<Locale, string>>;

export interface WorkspaceOptions {
  adapter: WorkspaceAdapter;
  /** Where the switcher sits: the person's menu (default), the sidebar's head, or nowhere (the product draws one). */
  switcher?: "person" | "sidebar" | "none";
  /** The heading over the workspaces in the switcher ("Stores"); "Workspaces" by default. */
  label?: WorkspaceText;
  /** After a switch: open the home screen (default), or stay on the screen (one that reads the id again). */
  onSwitch?: "home" | "stay";
}

let options: WorkspaceOptions | null = null;

/** Turn the current-workspace context on (once, at startup), or off with `null`. */
export function setWorkspaces(next: WorkspaceOptions | null): void {
  options = next;
  if (!next) clearWorkspaces();
}

/** Whether the product turned the context on. */
export const workspacesOn = (): boolean => options !== null;

/** The options the product gave, or null. */
export const workspaceOptions = (): Readonly<WorkspaceOptions> | null => options;

/** The heading over the switcher's workspaces in the language in use, or undefined for the skeleton's own. */
export function workspaceLabel(language: Locale = getLocale()): string | undefined {
  const label = options?.label;
  if (label === undefined || typeof label === "string") return label;
  return label[language] ?? label.en ?? Object.values(label).find((v) => typeof v === "string");
}

export type WorkspaceStatus = "idle" | "loading" | "ready" | "empty" | "failed";

interface WorkspaceState {
  /** `idle` before a session, `loading` while the list or the current one's grants are read, `empty` when the
   *  person has none, `failed` when the service could not answer. */
  status: WorkspaceStatus;
  list: Workspace[];
  currentId: string | null;
  /** The current workspace's grants: the list's word, overlaid by `adapter.grants`. */
  grants: WorkspaceGrants | null;
  error: unknown;
}

const INITIAL: WorkspaceState = {
  status: "idle",
  list: [],
  currentId: null,
  grants: null,
  error: null,
};

export const useWorkspaceStore = create<WorkspaceState>(() => ({ ...INITIAL }));

/* ---------------------------------------------------------------------------------------------------------------
 * Remembering the choice: per tab first, then per device, per account.
 * ------------------------------------------------------------------------------------------------------------ */

const keyOf = (userId: string) => `bb.workspace.${userId}`;

function read(storage: () => Storage, key: string): string | null {
  try {
    return storage().getItem(key);
  } catch {
    return null;
  }
}

/** The workspace this tab, else this device, last chose for the account; null when none. */
export function rememberedWorkspace(userId: string): string | null {
  return (
    read(() => sessionStorage, keyOf(userId)) ?? read(() => localStorage, keyOf(userId)) ?? null
  );
}

/** Keep the choice for this tab and as the device's last. A blocked store only forgets it. */
export function rememberWorkspace(userId: string, id: string): void {
  for (const storage of [() => sessionStorage, () => localStorage]) {
    try {
      storage().setItem(keyOf(userId), id);
    } catch {
      // Not kept: the next visit starts on the first workspace.
    }
  }
}

/** The workspace to open: the remembered one while the person still belongs to it, else the first. Pure. */
export function pickWorkspace(
  list: readonly Workspace[],
  remembered: string | null,
): string | null {
  if (list.length === 0) return null;
  return list.some((w) => w.id === remembered) ? (remembered as string) : list[0].id;
}

/* ---------------------------------------------------------------------------------------------------------------
 * Loading and switching.
 * ------------------------------------------------------------------------------------------------------------ */

/** What the last load was called with, so a switch and a retry reach the same service for the same account. */
let session: { http: KyInstance; userId: string } | null = null;
/** Bumped by every load, switch and clear: an answer for an older one is dropped. */
let turn = 0;

const set = (next: Partial<WorkspaceState>) => useWorkspaceStore.setState(next);

/** Make `id` current: remember it and read its grants. */
async function enter(id: string, mine: number): Promise<void> {
  if (!session || !options) return;
  const { http, userId } = session;
  const list = useWorkspaceStore.getState().list;
  const listed = list.find((w) => w.id === id);
  const own: WorkspaceGrants = listed
    ? { role: listed.role, permissions: listed.permissions, actions: listed.actions }
    : {};
  rememberWorkspace(userId, id);
  if (!options.adapter.grants) {
    set({ status: "ready", currentId: id, grants: own, error: null });
    return;
  }
  set({ status: "loading", currentId: id });
  try {
    const fetched = await options.adapter.grants(http, id);
    if (mine !== turn) return;
    set({ status: "ready", grants: { ...own, ...fetched }, error: null });
  } catch (error) {
    if (mine !== turn) return;
    set({ status: "failed", grants: null, error });
  }
}

/** Read the signed-in person's workspaces and open one. Called by the session once it knows who is signed in. */
export async function loadWorkspaces(http: KyInstance, userId: string): Promise<void> {
  if (!options) return;
  session = { http, userId };
  const mine = ++turn;
  set({ status: "loading", error: null });
  let list: Workspace[];
  try {
    list = await options.adapter.list(http);
  } catch (error) {
    if (mine === turn) set({ status: "failed", error });
    return;
  }
  if (mine !== turn) return;
  const id = pickWorkspace(list, rememberedWorkspace(userId));
  if (id === null) {
    set({ status: "empty", list: [], currentId: null, grants: null });
    return;
  }
  set({ list });
  await enter(id, mine);
}

/**
 * Make another of the person's workspaces current. Every read is reset (cached rows belong to the old one) and its
 * grants are read before the shell shows it again.
 */
export async function switchWorkspace(id: string): Promise<void> {
  const state = useWorkspaceStore.getState();
  if (!session || !state.list.some((w) => w.id === id) || id === state.currentId) return;
  const mine = ++turn;
  set({ grants: null });
  await enter(id, mine);
  if (mine === turn) await queryClient.resetQueries();
}

/** Ask again after a failure: the list when it never came, else the current one's grants. */
export function retryWorkspaces(): Promise<void> {
  if (!session) return Promise.resolve();
  const { list, currentId } = useWorkspaceStore.getState();
  if (list.length === 0 || currentId === null) return loadWorkspaces(session.http, session.userId);
  return enter(currentId, ++turn);
}

/** Forget the workspaces when the session ends (the remembered choice stays on the device). */
export function clearWorkspaces(): void {
  turn++;
  session = null;
  set({ ...INITIAL });
}

/* ---------------------------------------------------------------------------------------------------------------
 * Reading it.
 * ------------------------------------------------------------------------------------------------------------ */

/** The current workspace's id, or null before one is open. For data code outside React (a repository, a wire). */
export const currentWorkspaceId = (): string | null => useWorkspaceStore.getState().currentId;

/**
 * A path with the current workspace's id in place of `:workspace`: `workspacePath("v1/stores/:workspace/reviews")`.
 * Throws when none is open, rather than sending a call to a path that names no workspace.
 */
export function workspacePath(template: string): string {
  const id = currentWorkspaceId();
  if (id === null) throw new Error("No workspace is open yet.");
  return template.replace(/:workspace(?=\/|$|\?)/g, encodeURIComponent(id));
}

/**
 * The permissions the current workspace grants (its `permissions` and its mapped `actions`), or undefined when it
 * says nothing (the session's grants then decide alone).
 */
export function workspacePermissions(grants: WorkspaceGrants | null): string[] | undefined {
  if (!grants) return undefined;
  return grantedPermissions(grants.permissions, grants.actions);
}

/** The session's grants joined with the workspace's: the workspace's list when the session sends none. */
export function joinPermissions(
  session: ReadonlySet<string> | undefined,
  workspace: readonly string[] | undefined,
): ReadonlySet<string> | undefined {
  if (workspace === undefined) return session;
  return new Set([...(session ?? []), ...workspace]);
}

export interface CurrentWorkspace {
  /** The open workspace, or null before one is (or when the context is off). */
  workspace: Workspace | null;
  id: string | null;
  workspaces: Workspace[];
  status: WorkspaceStatus;
  /** The person's role in it, when the service says. */
  role: string | null;
  switchTo: (id: string) => Promise<void>;
}

/** The current workspace, for a screen. Re-renders when it, the list or its grants change. */
export function useCurrentWorkspace(): CurrentWorkspace {
  const list = useWorkspaceStore((s) => s.list);
  const id = useWorkspaceStore((s) => s.currentId);
  const status = useWorkspaceStore((s) => s.status);
  const grants = useWorkspaceStore((s) => s.grants);
  const workspace = list.find((w) => w.id === id) ?? null;
  return {
    workspace,
    id,
    workspaces: list,
    status,
    role: grants?.role ?? workspace?.role ?? null,
    switchTo: switchWorkspace,
  };
}
