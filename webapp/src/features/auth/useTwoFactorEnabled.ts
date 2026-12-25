import { useEffect, useState } from "react";
import { session } from "@/lib/api/adapters";
import { api } from "@/lib/api/client";

/**
 * Whether the signed-in account has two-factor sign-in on: `null` while the answer is on its way, and for a
 * backend that offers no two-factor sign-in or whose answer could not be read. A caller that must not guess
 * treats `null` as "ask the person to try again" or "keep the step hidden", by what a missed step costs it.
 */
export function useTwoFactorEnabled(): boolean | null {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  useEffect(() => {
    const adapter = session.twoFactor;
    if (!adapter) return;
    let live = true;
    adapter
      .status(api)
      .then((status) => live && setEnabled(status.enabled))
      .catch(() => live && setEnabled(null));
    return () => {
      live = false;
    };
  }, []);
  return enabled;
}
