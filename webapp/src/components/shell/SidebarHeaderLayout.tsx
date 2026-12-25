import { ActionIcon, Drawer } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { IconHome, IconLayoutGrid, IconMenu2 } from "@tabler/icons-react";
import { Link, Outlet, type ToOptions, useRouterState } from "@tanstack/react-router";
import { useEffect } from "react";
import { useAuth } from "@/auth/AuthProvider";
import { GlobalSearch, SearchPalette } from "@/components/nav/GlobalSearch";
import { InboxMenu } from "@/components/nav/InboxMenu";
import { useMenuLabel } from "@/crud/labels";
import { useT } from "@/lib/i18n";
import { useResolvedScheme } from "@/lib/useResolvedScheme";
import { itemVisible, type MenuApp, type MenuItem, useMenuConditions } from "@/menu";
import { paths } from "@/paths";
import { shellBanner } from "@/shell/banner";
import { parsePath } from "@/shell/context";
import { type CountHook, countHookOf, countLabel } from "@/shell/counts";
import { homeEntry, productMark } from "@/shell/mark";
import { useFoldPanelOnPhoneNavigation } from "@/shell/useRecordPanel";
import { UserMenu, visibleApps } from "./Rail";
import { PanelToggle, RecordPanel } from "./RecordPanel";
import x from "./sidebarHeader.module.css";
import { TabBar } from "./TabBar";

/** The labelled sidebar's width: the frame keeps it fixed, so the screen beside it never shifts. */
export const NAV_WIDTH = 240;

/** An app's screens the caller may open, section by section; a section left empty is dropped. */
export function navSections(
  app: MenuApp,
  can: (p: string) => boolean,
  runs?: (module?: string) => boolean,
): { label: string; items: MenuItem[] }[] {
  return app.sections
    .map((sec) => ({ label: sec.label, items: sec.items.filter((i) => itemVisible(i, can, runs)) }))
    .filter((sec) => sec.items.length > 0);
}

/**
 * Where an app's row leads: straight to its screen when it has only one, else to the app, which opens its
 * overview or its first screen (`landingItem`).
 */
export function appTarget(app: MenuApp, items: MenuItem[]): string {
  return items.length === 1 ? paths.item(app.id, items[0]) : paths.app(app.id);
}

const isUnder = (pathname: string, to: string) => pathname === to || pathname.startsWith(`${to}/`);

/** A live number on a row: a quiet pill, the selection's colour on the open app; nothing when it is zero. */
function NavCount({ useCount, on }: { useCount: CountHook; on: boolean }) {
  const n = useCount();
  if (!n) return null;
  return (
    <span className={x.count} data-on={on || undefined}>
      {countLabel(n)}
    </span>
  );
}

/** The product's wide logo at the head of the sidebar, leading home; its square mark and name without one. */
function ProductWordmark() {
  const mark = productMark();
  const dark = useResolvedScheme() === "dark";
  const wide = dark ? (mark.darkWordmark ?? mark.wordmark) : mark.wordmark;
  const square = dark ? (mark.darkSrc ?? mark.src) : mark.src;
  return (
    <Link to="/" className={x.brand} aria-label={mark.label}>
      {wide ? (
        <img src={wide} alt="" className={x.wordmark} />
      ) : (
        <>
          {square ? <img src={square} alt="" className={x.brandMark} /> : <IconHome size={22} />}
          <span className={x.brandLabel}>{mark.label}</span>
        </>
      )}
    </Link>
  );
}

/** One screen under the open app: a dot, its name, its count. */
function SubRow({ appId, item, active }: { appId: string; item: MenuItem; active: boolean }) {
  const label = useMenuLabel(item);
  const useCount = countHookOf(item.key);
  return (
    <Link
      to={paths.item(appId, item) as ToOptions["to"]}
      className={x.sub}
      data-active={active || undefined}
      aria-current={active ? "page" : undefined}
    >
      <span className={x.dot} aria-hidden />
      <span className={x.subLabel}>{label}</span>
      {useCount ? <NavCount useCount={useCount} on={false} /> : null}
    </Link>
  );
}

/**
 * One app: its icon, its name and its count (`setMenuCounts` under the app's id). The open app is marked, and
 * when it has more than one screen they are listed under it, in its sections' order; a section is headed by its
 * name only where the app has several.
 */
function AppRow({
  app,
  pathname,
  activeAppId,
  can,
  runs,
}: {
  app: MenuApp;
  pathname: string;
  activeAppId: string;
  can: (p: string) => boolean;
  runs?: (module?: string) => boolean;
}) {
  const sections = navSections(app, can, runs);
  const items = sections.flatMap((sec) => sec.items);
  const active = app.id === activeAppId;
  const open = active && items.length > 1;
  const Icon = app.icon ?? IconLayoutGrid;
  const useCount = countHookOf(app.id);
  const headed = sections.length > 1;
  return (
    <div className={x.app}>
      <Link
        to={appTarget(app, items) as ToOptions["to"]}
        className={x.row}
        data-active={active || undefined}
        aria-current={active && items.length <= 1 ? "page" : undefined}
        aria-expanded={items.length > 1 ? open : undefined}
      >
        <span className={x.rowIcon}>
          <Icon size={20} />
        </span>
        <span className={x.rowLabel}>{app.name}</span>
        {useCount ? <NavCount useCount={useCount} on={active} /> : null}
      </Link>
      {open ? (
        <div className={x.subs}>
          {sections.map((sec) => (
            <div key={sec.label} className={x.subGroup}>
              {headed && sec.label !== app.name ? (
                <div className={x.subHead}>{sec.label}</div>
              ) : null}
              {sec.items.map((item) => (
                <SubRow
                  key={item.key}
                  appId={app.id}
                  item={item}
                  active={isUnder(pathname, paths.item(app.id, item))}
                />
              ))}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/**
 * The labelled sidebar of the `sidebar-header` layout: the product's logo, the way home, then every app the
 * caller may open by name, the open one with its screens under it. Apps placed at the rail's foot
 * (`rail: "foot"`, typically settings or a system app) sit at the sidebar's foot.
 */
export function NavSidebar() {
  const { can, runs } = useAuth();
  useMenuConditions();
  const t = useT();
  const pathname = useRouterState({ select: (st) => st.location.pathname });
  const activeAppId = parsePath(pathname).appId;
  const apps = visibleApps(can, runs);
  const row = (app: MenuApp) => (
    <AppRow
      key={app.id}
      app={app}
      pathname={pathname}
      activeAppId={activeAppId}
      can={can}
      runs={runs}
    />
  );
  const home = pathname === "/";
  const foot = apps.filter((app) => app.rail === "foot");
  return (
    <nav className={x.nav} aria-label={t("shell.navigation")}>
      <ProductWordmark />
      <div className={x.navBody}>
        <Link
          to="/"
          className={x.row}
          data-active={home || undefined}
          aria-current={home ? "page" : undefined}
        >
          <span className={x.rowIcon}>
            <IconHome size={20} />
          </span>
          <span className={x.rowLabel}>{homeEntry().label}</span>
        </Link>
        {apps.filter((app) => app.rail !== "foot").map(row)}
        {/* In the same scroll as the apps above, pushed to the bottom while there is room: an open foot app's
            screens then scroll with the rest instead of pushing the apps above out of view. */}
        {foot.length > 0 ? <div className={x.navFoot}>{foot.map(row)}</div> : null}
      </div>
    </nav>
  );
}

/**
 * The bar over the screen: the search box on the left (on a phone, after the button that opens the menu), the
 * inbox and the person on the right.
 */
export function HeaderBar({ onOpenNav }: { onOpenNav?: () => void }) {
  const t = useT();
  return (
    <header className={x.header}>
      <div className={x.headerStart}>
        {onOpenNav ? (
          <ActionIcon
            className={x.navButton}
            variant="subtle"
            color="gray"
            size={36}
            radius={8}
            aria-label={t("shell.phone.openSidebar")}
            onClick={onOpenNav}
          >
            <IconMenu2 size={18} stroke={1.5} />
          </ActionIcon>
        ) : null}
        <div className={x.search}>
          <GlobalSearch fill />
        </div>
      </div>
      <div className={x.headerEnd}>
        <InboxMenu position="bottom-end" />
        <UserMenu placement="header" />
      </div>
    </header>
  );
}

/**
 * The `sidebar-header` frame: the labelled sidebar on the left, then a column with the header bar over the
 * screen, and the record panel beside it. On a phone the sidebar folds into a drawer opened from the header bar.
 */
export function SidebarHeaderShell() {
  const [drawerOpen, drawer] = useDisclosure(false);
  const t = useT();
  const pathname = useRouterState({ select: (st) => st.location.pathname });

  // A screen chosen in the drawer is where the person wanted to go: put the drawer away.
  // biome-ignore lint/correctness/useExhaustiveDependencies: closes on every navigation, keyed on the path
  useEffect(() => {
    drawer.close();
  }, [pathname]);
  useFoldPanelOnPhoneNavigation(pathname);
  const Banner = shellBanner();

  return (
    <div className={`bb-root ${x.frame}`} data-layout="sidebar-header">
      <div className={x.side}>
        <NavSidebar />
      </div>
      <div className={x.column}>
        <HeaderBar onOpenNav={drawer.open} />
        <main className={x.main}>
          {Banner ? <Banner /> : null}
          <Outlet />
        </main>
        <TabBar onMore={drawer.open} />
        <PanelToggle />
      </div>
      <RecordPanel />
      <SearchPalette />

      <Drawer
        opened={drawerOpen}
        onClose={drawer.close}
        size={NAV_WIDTH + 24}
        padding={0}
        withCloseButton={false}
        hiddenFrom="sm"
        aria-label={t("shell.navigation")}
        styles={{ body: { height: "100%", padding: 0 } }}
      >
        <NavSidebar />
      </Drawer>
    </div>
  );
}
