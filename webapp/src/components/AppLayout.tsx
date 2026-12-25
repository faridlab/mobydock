import { Drawer } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { Outlet, useRouterState } from "@tanstack/react-router";
import { type ComponentType, lazy, Suspense, useEffect } from "react";
import { useAuth } from "@/auth/AuthProvider";
import { useWorkspaceStore, workspacesOn } from "@/auth/workspace";
import { SearchPalette } from "@/components/nav/GlobalSearch";
import { RoutePending } from "@/components/page/RoutePending";
import { AppSidebar } from "@/components/shell/AppSidebar";
import { FocusedFrame } from "@/components/shell/FocusedFrame";
import { PhoneBar } from "@/components/shell/PhoneBar";
import { Rail, UserMenu } from "@/components/shell/Rail";
import { PanelToggle, RecordPanel } from "@/components/shell/RecordPanel";
import { SidebarHeaderShell } from "@/components/shell/SidebarHeaderLayout";
import s from "@/components/shell/shell.module.css";
import { TabBar } from "@/components/shell/TabBar";
import { TwoFactorGraceNotice } from "@/features/auth/TwoFactorGraceNotice";
import { NoMembershipPage } from "@/features/not-found/NoMembershipPage";
import { NoWorkspacePage } from "@/features/not-found/NoWorkspacePage";
import { useT } from "@/lib/i18n";
import { shellBanner } from "@/shell/banner";
import { focusFor } from "@/shell/focus";
import { type LayoutPreset, layoutPreset } from "@/shell/layout";
import { useFoldPanelOnPhoneNavigation } from "@/shell/useRecordPanel";

// The way to switch two-factor sign-in on is a chunk of its own: only a person the service refuses until it is on
// ever sees it, and the settings frame and save bar it is built from are not part of the start page.
const TwoFactorEnrollmentPage = lazy(() =>
  import("@/features/auth/TwoFactorEnrollmentPage").then((m) => ({
    default: m.TwoFactorEnrollmentPage,
  })),
);

/** The phone drawer's width: the screen's, less a 24px gutter, and no more than 360px. */
export const DRAWER_SIZE = "min(calc(100vw - 24px), 360px)";

/**
 * The shell, in the frame the product chose with `setLayout` (`@/shell/layout`), or the bare frame of a role held
 * to one screen (`setFocusedRoles`, `FocusedFrame`). The default frame is described here; the `sidebar-header` preset is `SidebarHeaderShell`.
 *
 * The default: an icon rail of apps on the ground, then one card that holds the chosen app's sidebar and the
 * screen. There is no header: the search sits in the sidebar's header, and the inbox and the person at the
 * foot of the rail.
 *
 * On a phone the card takes the whole screen under a bar that names the workspace and where the person is, and
 * the rail and the sidebar open together as a drawer from the bar's button, closing again once a screen is chosen.
 * A product that names its main screens (`setTabBar`) also gets a bottom tab bar on a phone held upright, whose
 * "More" opens the same drawer.
 */
export function AppLayout() {
  const { user, twoFactorRequired } = useAuth();
  const workspace = useWorkspaceStore((st) => st.status);
  // Signed in, but with no role in this workspace any more: no screen of the shell would open for them.
  if (user?.member === false) return <NoMembershipPage />;
  // The service refuses the person until two-factor sign-in is on: the way to switch it on, in place of the app.
  if (twoFactorRequired) {
    return (
      <Suspense fallback={<RoutePending />}>
        <TwoFactorEnrollmentPage />
      </Suspense>
    );
  }
  // A product that scopes every screen by a current workspace (`setWorkspaces`) draws none before one is open.
  if (workspacesOn() && workspace !== "ready") return <NoWorkspacePage />;
  // A role held to one screen (`setFocusedRoles`) gets no navigation at all, whichever preset the product chose.
  const Frame = focusFor(user?.roles) ? FocusedFrame : frameOf(layoutPreset());
  // While a required two-factor switch-on is in its grace, a note over whichever frame is drawn.
  return (
    <>
      <Frame />
      <TwoFactorGraceNotice />
    </>
  );
}

/** The frame a layout preset draws (`setLayout`); the icon rail and its card are the default. */
export function frameOf(preset: LayoutPreset): ComponentType {
  if (preset === "sidebar-header") return SidebarHeaderShell;
  return preset === "rail-full" ? FullMenuShell : Shell;
}

/** The `rail-full` frame: the rail's frame with a sidebar that lists every app and screen at once. */
function FullMenuShell() {
  return <Shell all />;
}

function Shell({ all = false }: { all?: boolean }) {
  const [drawerOpen, drawer] = useDisclosure(false);
  const t = useT();
  const pathname = useRouterState({ select: (st) => st.location.pathname });
  const Banner = shellBanner();
  // On the home screen the sidebar lists the apps itself, so a rail beside it in the drawer has nothing to add.
  const oneColumn = all || pathname === "/";

  // A screen chosen in the drawer is where the person wanted to go: put the drawer away.
  // biome-ignore lint/correctness/useExhaustiveDependencies: closes on every navigation, keyed on the path
  useEffect(() => {
    drawer.close();
  }, [pathname]);
  // On a phone a record left open in the panel would cover the next screen: it folds away on every change of screen.
  useFoldPanelOnPhoneNavigation(pathname);

  return (
    <div className={`bb-root ${s.frame}`}>
      <Rail />
      <div className={s.card}>
        <AppSidebar resizable all={all} />
        <PhoneBar onOpen={drawer.open} />
        <main className={s.main}>
          {Banner ? <Banner /> : null}
          <Outlet />
        </main>
        {/* Under the screen, not over it: a page never loses its foot behind the bar. */}
        <TabBar onMore={drawer.open} />
        <PanelToggle />
      </div>
      <RecordPanel />

      {/* One palette for the page: the sidebar's search button and Mod+K both open it. */}
      <SearchPalette />

      <Drawer
        opened={drawerOpen}
        onClose={drawer.close}
        // The viewport's width less a gutter that shows the screen behind, up to a comfortable 360px: the rail and
        // the sidebar share it (`drawerBody`), so a phone's 375px is never overrun.
        size={DRAWER_SIZE}
        padding={0}
        withCloseButton={false}
        hiddenFrom="sm"
        aria-label={t("shell.navigation")}
        styles={{
          body: { height: "100%", padding: 0 },
          content: { borderRadius: "0 12px 12px 0" },
        }}
      >
        {oneColumn ? (
          // The sidebar lists everything here (every screen in the full list, the apps on the home screen), so
          // the drawer is the sidebar alone, scrolling, with the person's menu at its foot.
          <div className={s.drawerBody} data-full>
            <AppSidebar all={all} />
            <div className={s.drawerFoot}>
              <UserMenu placement="header" />
            </div>
          </div>
        ) : (
          <div className={s.drawerBody}>
            {/* The rail wears its names here, so it is the one list of apps and the sidebar does not repeat it. */}
            <Rail labelled />
            <AppSidebar homeApps={false} />
          </div>
        )}
      </Drawer>
    </div>
  );
}
