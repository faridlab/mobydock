import { IconLayoutGrid } from "@tabler/icons-react";
import { Page } from "@/components/page/Page";
import { EmptyState } from "@/components/primitives";
import { useT } from "@/lib/i18n";
import { appOverview, useMenuConditions } from "@/menu";
import { useAppContext } from "@/shell/context";
import { OverviewFrame } from "./Overview";

/**
 * What opening an app shows: its overview ("Ringkasan"), when the product gave one (`setAppOverviews`). An app
 * without one, or one that lands on its first item, never shows this page: the router opens its first screen
 * instead (`landingItem`). The page is only drawn bare when the person may see none of the app's screens.
 */
export function AppHomePage() {
  const { app } = useAppContext();
  const t = useT();
  useMenuConditions();
  if (!app) return null;
  const overview = appOverview(app.id);
  if (overview) return <OverviewFrame title={app.name} overview={overview} />;
  return (
    <Page title={app.name}>
      <EmptyState icon={IconLayoutGrid} title={t("shell.overview.nothing")} />
    </Page>
  );
}
