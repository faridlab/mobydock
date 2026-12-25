import { Affix, Alert } from "@mantine/core";
import { IconShieldLock } from "@tabler/icons-react";
import { useState } from "react";
import { useAuth } from "@/auth/AuthProvider";
import { tokenStore } from "@/auth/tokenStore";
import { session } from "@/lib/api/adapters";
import { formatDate } from "@/lib/format";
import { useT } from "@/lib/i18n";

/** True while the grace's end is still ahead: a session that outlives the date gets no reminder that reads as a promise. */
function graceRuns(dueAt: string, now: number = Date.now()): boolean {
  const due = Date.parse(dueAt);
  return !Number.isNaN(due) && due > now;
}

/**
 * A calm note while the service's grace for a required two-factor switch-on runs (it said so at sign-in): from which
 * date signing in needs a code, and how the person gets ready. Drawn over every frame, hidden for the session once
 * dismissed, and gone with the session. Draws nothing outside a grace (none, ended, or two-factor switched on).
 *
 * Once per sign-in: closing it is kept for the tab (a route change, a frame swap or a reload mounts it again) and
 * is forgotten when the person signs out or in again, or when the grace date changes.
 *
 * It takes clicks only on its card. Its fixed box is as wide as the card (it is pinned to the right edge only) and
 * lets clicks through, so a row or a menu item beside or under the box's corner still answers.
 */
export function TwoFactorGraceNotice() {
  const t = useT();
  const { twoFactorDueAt } = useAuth();
  const [hidden, setHidden] = useState<string | null>(() => tokenStore.getTwoFactorDueHidden());
  if (!twoFactorDueAt || hidden === twoFactorDueAt || !graceRuns(twoFactorDueAt)) return null;
  return (
    <Affix
      position={{ bottom: "calc(16px + var(--bb-tab-bar, 0px))", right: 16 }}
      zIndex={300}
      style={{ pointerEvents: "none" }}
    >
      <Alert
        data-two-factor-grace
        role="status"
        variant="light"
        color="yellow"
        icon={<IconShieldLock size={20} aria-hidden />}
        title={t("auth.twoFactor.grace.title", { date: formatDate(twoFactorDueAt) })}
        withCloseButton
        closeButtonLabel={t("auth.twoFactor.grace.dismiss")}
        onClose={() => {
          tokenStore.setTwoFactorDueHidden(twoFactorDueAt);
          setHidden(twoFactorDueAt);
        }}
        style={{
          width: "min(520px, calc(100vw - 32px))",
          pointerEvents: "auto",
          boxShadow: "var(--mantine-shadow-md)",
        }}
      >
        {t(session.twoFactor ? "auth.twoFactor.grace.bodySettings" : "auth.twoFactor.grace.body")}
      </Alert>
    </Affix>
  );
}
