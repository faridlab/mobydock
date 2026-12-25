import { Avatar, Menu, Text, UnstyledButton } from "@mantine/core";
import { Notifications } from "@mantine/notifications";
import { IconLogout, IconUser } from "@tabler/icons-react";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import type { KyInstance } from "ky";
import { useState } from "react";
import { loadWorkspaces, setWorkspaces, useCurrentWorkspace } from "@/auth/workspace";
import { ShellMenuEntries } from "@/components/shell/ShellMenuEntries";
import { ForgotPasswordPage } from "@/features/auth/ForgotPasswordPage";
import { setPasswordResetMode } from "@/features/auth/forgotPassword";
import { ResetPasswordPage } from "@/features/auth/ResetPasswordPage";
import { setBackbonePasswordReset } from "@/lib/api/adapters";
import { useT } from "@/lib/i18n";
import type { ShellMenuEntry } from "@/shell/menus";
import { useWorkspaceSwitchEntries } from "@/shell/workspaceSwitcher";

/**
 * The seller-frame parts on the skeleton's own words: the workspace switcher as the person's menu draws it, and the
 * emailed-code forgot and reset pages. Every name is invented; nothing here belongs to a product. Opened by
 * `frame.fixture.html` in the dev server; `vite build` does not include it.
 */

export type FrameView = "switcher" | "single" | "forgot" | "reset";

const WORKSPACES = [
  { id: "ws-north", name: "North branch", description: "Owner", role: "owner" },
  { id: "ws-harbour", name: "Harbour kiosk", description: "Supervisor", role: "supervisor" },
  { id: "ws-market", name: "Market stall", description: "Agent", role: "agent" },
];

/** Fill the workspace context as a signed-in person with `count` workspaces would see it. */
export async function seedFixtureWorkspaces(count: number): Promise<void> {
  setWorkspaces({
    adapter: { list: async () => WORKSPACES.slice(0, count) },
    label: { en: "Your branches", id: "Cabangmu" },
    onSwitch: "stay",
  });
  sessionStorage.removeItem("bb.workspace.fixture");
  await loadWorkspaces({} as KyInstance, "fixture");
}

/** The person's menu as the rail's avatar opens it, held open, with the switcher at its top. */
function PersonMenu() {
  const t = useT();
  const { workspace } = useCurrentWorkspace();
  const switcher = useWorkspaceSwitchEntries("person");
  const own: ShellMenuEntry[] = [
    { key: "account", label: t("shell.user.myAccount"), to: "/", icon: IconUser },
  ];
  const entries: ShellMenuEntry[] =
    switcher.length > 0 ? [...switcher, { key: "split", divider: true }, ...own] : own;
  const [opened, setOpened] = useState(true);
  return (
    <div style={{ padding: 24, minHeight: 520 }}>
      <Text size="sm" c="dimmed" mb={8} data-testid="open-workspace">
        {workspace?.name}
      </Text>
      <Menu opened={opened} onChange={setOpened} position="bottom-start" width={260} shadow="md">
        <Menu.Target>
          <UnstyledButton aria-label="Alex Morgan">
            <Avatar size={30} radius="xl" color="blue" variant="light" fz={11} fw={600}>
              AM
            </Avatar>
          </UnstyledButton>
        </Menu.Target>
        <Menu.Dropdown>
          <Text fz={14} fw={600} px={12} pt={8}>
            Alex Morgan
          </Text>
          <Text fz={12} c="dimmed" px={12} pb={8}>
            alex@example.test
          </Text>
          <Menu.Divider />
          <ShellMenuEntries entries={entries} />
          <Menu.Divider />
          <Menu.Item leftSection={<IconLogout size={16} stroke={1.5} />}>
            {t("shell.user.logout")}
          </Menu.Item>
        </Menu.Dropdown>
      </Menu>
    </div>
  );
}

function makeRouter(view: FrameView) {
  const root = createRootRoute();
  const home = createRoute({ getParentRoute: () => root, path: "/", component: PersonMenu });
  const forgot = createRoute({
    getParentRoute: () => root,
    path: "/forgot-password",
    component: ForgotPasswordPage,
  });
  const reset = createRoute({
    getParentRoute: () => root,
    path: "/reset-password",
    component: ResetPasswordPage,
    validateSearch: (search: Record<string, unknown>) => ({
      email: typeof search.email === "string" ? search.email : undefined,
      sent: search.sent === 1 || search.sent === "1" ? (1 as const) : undefined,
    }),
  });
  const login = createRoute({ getParentRoute: () => root, path: "/login", component: () => null });
  const start =
    view === "forgot"
      ? "/forgot-password"
      : view === "reset"
        ? "/reset-password?email=alex%40example.test&sent=1"
        : "/";
  return createRouter({
    routeTree: root.addChildren([home, forgot, reset, login]),
    history: createMemoryHistory({ initialEntries: [start] }),
  });
}

export function FrameFixture({ view }: { view: FrameView }) {
  // The reset pages in their emailed-code mode, over the stock flavour's sapiens calls (the fixture sends nothing).
  setBackbonePasswordReset(true);
  setPasswordResetMode("code");
  const [router] = useState(() => makeRouter(view));
  return (
    <>
      <Notifications />
      <RouterProvider router={router} />
    </>
  );
}
