import { Button, Group, Stack, Text, Title } from "@mantine/core";
import { IconCompass, IconPlugConnectedX } from "@tabler/icons-react";
import { Link } from "@tanstack/react-router";
import { unavailableModuleOf } from "@/auth/routeGuards";
import { openPalette } from "@/components/nav/GlobalSearch";
import { StateArt } from "@/components/stateArt";
import { useT } from "@/lib/i18n";
import classes from "./NotFoundPage.module.css";

/**
 * An address that leads nowhere: said calmly, in the same shape as an empty
 * list (a raised mark, a short title, what happened, one way on), rather than
 * as a giant error number. The way on is home, or the search, to find the page that was meant.
 */
export function NotFoundPage({ data }: { data?: unknown } = {}) {
  const t = useT();
  const module = unavailableModuleOf(data);
  if (module) return <ModuleUnavailablePage module={module} />;
  return (
    <Stack className={classes.root} align="center" gap={0}>
      <StateArt
        kind="notFound"
        place="page"
        fallback={
          <span className="bb-empty-mark" aria-hidden>
            <IconCompass size={18} stroke={1.6} />
          </span>
        }
      />
      <Title order={2} className={classes.title}>
        {t("shell.notFound.title")}
      </Title>
      <Text className={classes.description}>{t("shell.notFound.body")}</Text>
      <Group gap={8} justify="center">
        <Button component={Link} to="/">
          {t("shell.notFound.action")}
        </Button>
        <Button variant="default" onClick={() => openPalette()}>
          {t("shell.notFound.search")}
        </Button>
      </Group>
    </Stack>
  );
}

/**
 * A screen that exists but belongs to a module this workspace does not run: said as a hint (what is missing and who
 * can turn it on) in place of "page not found", so a person knows the address is right.
 */
export function ModuleUnavailablePage({ module }: { module: string }) {
  const t = useT();
  const name = module.charAt(0).toUpperCase() + module.slice(1);
  return (
    <Stack className={classes.root} align="center" gap={0} data-module-unavailable={module}>
      <StateArt
        kind="moduleUnavailable"
        place="page"
        fallback={
          <span className="bb-empty-mark" aria-hidden>
            <IconPlugConnectedX size={18} stroke={1.6} />
          </span>
        }
      />
      <Title order={2} className={classes.title}>
        {t("shell.moduleUnavailable.title", { name })}
      </Title>
      <Text className={classes.description}>{t("shell.moduleUnavailable.body", { name })}</Text>
      <Button component={Link} to="/">
        {t("shell.notFound.action")}
      </Button>
    </Stack>
  );
}
