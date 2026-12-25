import { create } from "zustand";
import { holdsPermission, type Permission, type Role, runsModule } from "./rbac";

/**
 * The session's grants, as the GENERIC engine reads them.
 *
 * `useAuth().can()` answers a component, but the engine's field/column/section
 * builders are plain functions deep under a render (buildColumns, buildSections,
 * planFields, editableFieldsOf) and cannot reach React context. This store
 * mirrors what the auth provider already holds — set on every profile change,
 * read by `callerHolds` — so those builders can ask the same question `can()`
 * answers without threading a predicate through every signature.
 *
 * Semantics mirror `can()` exactly (both ask `holdsPermission`): a profile that
 * arrived with NO permission list but with roles stays permissive, because a
 * service too old to send grants does not redact fields either; a list that is
 * present but empty grants nothing.
 *
 * It is UX, not security: the server remains the authority (it redacts the
 * value regardless of what this answers).
 */

export interface CallerGrants {
  roles: readonly Role[];
  /** Absent when the service sent no list (an older service): permissive for a role-holder. */
  permissions?: ReadonlySet<string>;
  /** The modules (contexts) the store runs; absent: nothing is filtered. */
  contexts?: readonly string[];
  /** What the service said about the workspace with the session, by name; absent: it said nothing. */
  facts?: Readonly<Record<string, unknown>>;
}

interface CallerGrantsState {
  /** The signed-in caller's grants, or null before/after a session. */
  grants: CallerGrants | null;
  setGrants: (grants: CallerGrants | null) => void;
}

export const useCallerGrants = create<CallerGrantsState>((set) => ({
  grants: null,
  setGrants: (grants) => set({ grants }),
}));

/**
 * Whether the session's caller holds `permission`, honoring the wildcard
 * spellings the framework's `grants::check_held` accepts: `*` / `*:*` (the
 * superuser grant), `resource:*` (every action on one resource) and
 * `*:action` (one action across resources), besides the exact string.
 */
export function callerHolds(permission: Permission): boolean {
  const { grants } = useCallerGrants.getState();
  if (!grants) return false;
  return holdsPermission(grants.roles, grants.permissions, permission);
}

/**
 * Whether the session's store runs `module`; the plain-function twin of `useAuth().runs`.
 * True when the session names no modules (or there is no session) or `module` is left out: nothing is
 * filtered by module unless the service said which modules the store runs.
 */
export function callerRuns(module?: string): boolean {
  return runsModule(useCallerGrants.getState().grants?.contexts, module);
}

/** Set the grants every `callerHolds` question answers from — test seam. */
export function setCallerGrants(grants: CallerGrants | null): void {
  useCallerGrants.getState().setGrants(grants);
}
