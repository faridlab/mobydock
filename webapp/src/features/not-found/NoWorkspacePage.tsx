import { Button, Group, Stack, Text, Title } from "@mantine/core";
import { IconBuildingStore } from "@tabler/icons-react";
import { useAuth } from "@/auth/AuthProvider";
import { retryWorkspaces, useWorkspaceStore } from "@/auth/workspace";
import { LoadError } from "@/components/LoadError";
import { RoutePending } from "@/components/page/RoutePending";
import { StateArt } from "@/components/stateArt";
import { useT } from "@/lib/i18n";
import classes from "./NotFoundPage.module.css";

/**
 * What the shell shows in place of its frame while the current workspace is not open (`setWorkspaces`): a loader
 * while the person's workspaces and the open one's grants are read; a calm page when they belong to none; the load's
 * failure with Try again and Sign out when the service could not answer. Every screen needs the open workspace, so
 * none is drawn before it.
 */
export function NoWorkspacePage() {
  const t = useT();
  const { logout } = useAuth();
  const status = useWorkspaceStore((st) => st.status);
  const error = useWorkspaceStore((st) => st.error);

  if (status === "failed") {
    return (
      <Stack className={`bb-root ${classes.root}`} align="center" gap={16}>
        <LoadError
          error={error}
          what={t("shell.workspace.loadWhat")}
          onRetry={() => void retryWorkspaces()}
          style={{ maxWidth: 480, width: "100%" }}
        />
        <Button variant="default" onClick={() => void logout()}>
          {t("shell.noMember.signOut")}
        </Button>
      </Stack>
    );
  }

  if (status === "empty") {
    return (
      <Stack className={`bb-root ${classes.root}`} align="center" gap={0} role="alert">
        <StateArt
          kind="noMembership"
          place="page"
          fallback={
            <span className="bb-empty-mark" aria-hidden>
              <IconBuildingStore size={18} stroke={1.6} />
            </span>
          }
        />
        <Title order={2} className={classes.title}>
          {t("shell.workspace.noneTitle")}
        </Title>
        <Text className={classes.description}>{t("shell.workspace.noneBody")}</Text>
        <Group gap={8} justify="center">
          <Button onClick={() => void logout()}>{t("shell.noMember.signOut")}</Button>
        </Group>
      </Stack>
    );
  }

  return <RoutePending />;
}
