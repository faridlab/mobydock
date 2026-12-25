import { Button, Group, Stack, Text, Title } from "@mantine/core";
import { IconUserOff } from "@tabler/icons-react";
import { useAuth } from "@/auth/AuthProvider";
import { StateArt } from "@/components/stateArt";
import { useT } from "@/lib/i18n";
import { switchWorkspaceTarget } from "@/shell/noMembership";
import classes from "./NotFoundPage.module.css";

/**
 * What a signed-in person sees when their session no longer belongs to the workspace: the service knows the
 * account but gives it no role here (it was removed from the team while the page was open). Every screen would
 * answer "nothing to see here", which reads as a broken link; this says what happened and gives the two ways on:
 * switch to another workspace (where the product names one, `setSwitchWorkspaceTarget`) or sign out.
 */
export function NoMembershipPage() {
  const t = useT();
  const { logout } = useAuth();
  const switchTo = switchWorkspaceTarget();
  return (
    <Stack className={`bb-root ${classes.root}`} align="center" gap={0} role="alert">
      <StateArt
        kind="noMembership"
        place="page"
        fallback={
          <span className="bb-empty-mark" aria-hidden>
            <IconUserOff size={18} stroke={1.6} />
          </span>
        }
      />
      <Title order={2} className={classes.title}>
        {t("shell.noMember.title")}
      </Title>
      <Text className={classes.description}>{t("shell.noMember.body")}</Text>
      <Group gap={8} justify="center">
        {switchTo ? (
          <Button component="a" href={switchTo}>
            {t("shell.noMember.switch")}
          </Button>
        ) : null}
        <Button variant={switchTo ? "default" : "filled"} onClick={() => void logout()}>
          {t("shell.noMember.signOut")}
        </Button>
      </Group>
    </Stack>
  );
}
