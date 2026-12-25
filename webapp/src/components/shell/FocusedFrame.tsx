import { Button } from "@mantine/core";
import { IconArrowLeft } from "@tabler/icons-react";
import { Link, Outlet, type ToOptions, useRouterState } from "@tanstack/react-router";
import { useAuth } from "@/auth/AuthProvider";
import { useBrand } from "@/lib/brand";
import { useT } from "@/lib/i18n";
import { focusFor, isFocusedPath } from "@/shell/focus";
import { WorkspaceMark } from "./AppSidebar";
import s from "./focusedFrame.module.css";
import { UserMenu } from "./Rail";

/**
 * The frame of a role held to one screen (`setFocusedRoles`): a slim bar with the workspace's mark and name and the
 * person's menu (their language, their look, and Log out), and the screen under it. No sidebar, no rail, no tab
 * bar, no search and no record panel: nothing that leads elsewhere but the person's own account, where the role
 * may open it. There the content is inset like a page of the whole shell, under a button back to the screen.
 */
export function FocusedFrame() {
  const name = useBrand((st) => st.name);
  const { user } = useAuth();
  const t = useT();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  // Off its screen the person is on their account screen: the only other one the role may open.
  const focus = focusFor(user?.roles);
  const away = focus && !isFocusedPath(focus, pathname) ? focus.path : null;
  return (
    <div className={`bb-root ${s.frame}`} data-layout="focused">
      <header className={s.bar}>
        <span className={s.title}>
          <WorkspaceMark />
          <span className={s.name}>{name}</span>
        </span>
        <UserMenu placement="header" bare />
      </header>
      <main className={s.main} data-away={away ? true : undefined}>
        {away ? (
          <Button
            component={Link}
            to={away as ToOptions["to"]}
            variant="subtle"
            mb="sm"
            leftSection={<IconArrowLeft size={16} />}
          >
            {t("common.back")}
          </Button>
        ) : null}
        <Outlet />
      </main>
    </div>
  );
}
