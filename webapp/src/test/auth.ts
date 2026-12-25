import { createElement, Fragment, type ReactNode } from "react";
import { setCallerGrants } from "@/auth/callerGrants";

function Passthrough({ children }: { children: ReactNode }) {
  return createElement(Fragment, null, children);
}

/**
 * A signed-in caller for a test that is not about permissions, standing in for `@/auth/AuthProvider`:
 *
 * ```ts
 * vi.mock("@/auth/AuthProvider", async () => (await import("@/test/auth")).signedInAs());
 * ```
 *
 * The caller holds a role and no permission list, which reads as permitted everywhere (a service that sends no
 * grants), and the grants store the engine's plain functions read says the same. Pass `can` to deny some.
 */
export function signedInAs(can: (permission: string) => boolean = () => true) {
  setCallerGrants({ roles: ["admin"] });
  return {
    AuthProvider: Passthrough,
    useAuth: () => ({
      user: { id: "u-1", name: "Alex Morgan", email: "alex@example.test" },
      status: "authenticated",
      logout: () => {},
      login: async () => {},
      adopt: async () => {},
      can,
      runs: () => true,
      isAuthenticated: () => true,
    }),
  };
}
