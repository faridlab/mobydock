import type { ReactNode } from "react";
import { useAuth } from "@/auth/AuthProvider";
import type { Permission } from "@/auth/rbac";

/**
 * Like <Can>, but `permission` is optional: when omitted, the children are
 * always rendered (a resource without permission config is not gated). Used by
 * the generic CRUD engine because per-resource permissions are optional.
 */
export function Gate({
  permission,
  children,
  fallback = null,
}: {
  permission?: Permission;
  children: ReactNode;
  fallback?: ReactNode;
}) {
  const { can } = useAuth();
  if (!permission) return <>{children}</>;
  return <>{can(permission) ? children : fallback}</>;
}
