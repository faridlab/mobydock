import type { Permission } from "@/auth/rbac";
import type { AnyResourceDescriptor, RecordTab } from "./types";

/** A resource's own record tab with the value the tab bar keeps it under, apart from the fixed tabs and collections. */
export type OwnTab = RecordTab & { key: string };

/** The tab the bar keeps a resource's own tab under. */
export const ownTabKey = (id: string) => `own:${id}`;

/**
 * The tabs a resource draws itself (`recordTabs`) that the caller may see: each needs every permission it names,
 * and a tab that names none is for everyone who reaches the record. The service stays the authority; this only
 * keeps a tab out of sight that would answer a refusal.
 */
export function recordTabsFor(
  descriptor: Pick<AnyResourceDescriptor, "recordTabs">,
  can: (permission: Permission) => boolean,
): OwnTab[] {
  return (descriptor.recordTabs ?? [])
    .filter((tab) => {
      const need = tab.permission === undefined ? [] : [tab.permission].flat();
      return need.every((permission) => can(permission));
    })
    .map((tab) => ({ ...tab, key: ownTabKey(tab.id) }));
}
