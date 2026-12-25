import { Anchor, Card, SimpleGrid, Stack, Text, Title } from "@mantine/core";
import { Link, type ToOptions } from "@tanstack/react-router";
import { useAuth } from "@/auth/AuthProvider";
import { menuLabel } from "@/crud/labels";
import { useLocale, useT } from "@/lib/i18n";
import { itemVisible, type MenuApp, menuApps, useMenuConditions } from "@/menu";
import { paths } from "@/paths";

const PREVIEW = 5;

/** The items of an app the caller may read, flattened across its sections. */
function readableItems(
  app: MenuApp,
  can: (p: string) => boolean,
  runs?: (module?: string) => boolean,
) {
  return app.sections.flatMap((s) => s.items).filter((i) => itemVisible(i, can, runs));
}

/** The home screen: one card per app with its first few screens, each linking onward. */
export function AppsHomePage() {
  const { can, runs } = useAuth();
  useMenuConditions();
  const t = useT();
  const locale = useLocale();
  const apps = menuApps()
    .map((app) => ({ app, items: readableItems(app, can, runs) }))
    .filter((a) => a.items.length > 0);

  return (
    <Stack gap="lg">
      <Title order={2}>{t("shell.home.dashboard")}</Title>
      {apps.length === 0 ? (
        <Text c="dimmed">{t("shell.home.empty")}</Text>
      ) : (
        <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }}>
          {apps.map(({ app, items }) => (
            <Card key={app.id} withBorder padding="md">
              <Stack gap="xs">
                <Anchor component={Link} to={paths.app(app.id) as ToOptions["to"]} fw={600}>
                  {app.name}
                </Anchor>
                {app.blurb ? (
                  <Text size="sm" c="dimmed">
                    {app.blurb}
                  </Text>
                ) : null}
                <Stack gap={4}>
                  {items.slice(0, PREVIEW).map((i) => (
                    <Anchor
                      key={i.key}
                      component={Link}
                      to={paths.item(app.id, i) as ToOptions["to"]}
                      size="sm"
                    >
                      {menuLabel(i, locale)}
                    </Anchor>
                  ))}
                  {items.length > PREVIEW ? (
                    <Text size="xs" c="dimmed">
                      {t("shell.home.more", { count: items.length - PREVIEW })}
                    </Text>
                  ) : null}
                </Stack>
              </Stack>
            </Card>
          ))}
        </SimpleGrid>
      )}
    </Stack>
  );
}
