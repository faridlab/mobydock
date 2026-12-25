import { Anchor } from "@mantine/core";
import { useAuth } from "@/auth/AuthProvider";
import { useT } from "@/lib/i18n";
import { AuthCard } from "./AuthCard";
import s from "./AuthCard.module.css";
import { TwoFactorPanel } from "./TwoFactorSection";

/**
 * What a signed-in person sees when the service refuses them until they switch two-factor sign-in on (their role
 * needs it): why, and the switch-on steps right here, so they need no other screen to get through. Once it is on
 * and the recovery codes are put away, the app opens again and reads its data afresh. Signing out is the other
 * way on.
 */
export function TwoFactorEnrollmentPage() {
  const t = useT();
  const { logout, twoFactorEnrolled } = useAuth();
  return (
    <AuthCard
      title={t("auth.twoFactor.enroll.title")}
      subtitle={t("auth.twoFactor.enroll.body")}
      footer={
        <Anchor
          component="button"
          type="button"
          onClick={() => void logout()}
          className={s.link}
          size="sm"
        >
          {t("auth.twoFactor.enroll.signOut")}
        </Anchor>
      }
    >
      <div data-two-factor-enrollment>
        <TwoFactorPanel onEnabled={twoFactorEnrolled} />
      </div>
    </AuthCard>
  );
}
