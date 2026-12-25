import { useAuth } from "@/auth/AuthProvider";
import { permissionFor, type ResourceAction } from "./permissions";
import type { AnyResourceDescriptor } from "./types";

/**
 * The caller's answers for components: `may(d, "create")` for an action (never a create for a resource that takes
 * none, `creates: false`, nor a delete or a delete for good for one that takes none, `deletes: false`, nor a
 * change for one that takes none, `edits: false`, whatever the caller holds), `readable(d)` for whether a resource
 * is worth asking the server about at all (read permission held and its module run), so a probe, a count or a
 * lookup is never sent for a resource the caller cannot read.
 */
export function useResourceAccess() {
  const { can, runs } = useAuth();
  const may = (
    d: Pick<AnyResourceDescriptor, "permissions" | "creates" | "deletes" | "edits"> | undefined,
    action: ResourceAction,
  ): boolean => {
    if (action === "create" && d?.creates === false) return false;
    if ((action === "delete" || action === "purge") && d?.deletes === false) return false;
    if (action === "update" && d?.edits === false) return false;
    const p = permissionFor(d, action);
    return !p || can(p);
  };
  const readable = (
    d: Pick<AnyResourceDescriptor, "permissions" | "module"> | undefined,
  ): boolean => Boolean(d) && may(d, "read") && runs(d?.module);
  return { may, readable };
}
