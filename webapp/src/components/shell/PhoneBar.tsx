import { ActionIcon } from "@mantine/core";
import { IconLayoutSidebar } from "@tabler/icons-react";
import { useRouterState } from "@tanstack/react-router";
import { GlobalSearch } from "@/components/nav/GlobalSearch";
import { InboxMenu } from "@/components/nav/InboxMenu";
import { useBrand } from "@/lib/brand";
import { useT } from "@/lib/i18n";
import { findApp } from "@/menu";
import { parsePath } from "@/shell/context";
import { homeEntry } from "@/shell/mark";
import { WorkspaceMark } from "./AppSidebar";
import s from "./shell.module.css";

/**
 * The bar over the screen on a phone, where the rail and the sidebar are folded into a drawer: the button that
 * opens it, the workspace's mark and name with where the person is under it (the open app, or the home entry),
 * the search, which otherwise lives in the drawer, and the inbox bell, so what is unread is in sight without opening it.
 */
export function PhoneBar({ onOpen }: { onOpen: () => void }) {
  const name = useBrand((st) => st.name);
  const t = useT();
  const pathname = useRouterState({ select: (st) => st.location.pathname });
  const app = findApp(parsePath(pathname).appId);
  const where = app ? app.name : pathname === "/" ? homeEntry().label : null;
  return (
    <div className={s.phoneBar}>
      <ActionIcon
        variant="subtle"
        color="gray"
        size={36}
        radius={8}
        aria-label={t("shell.phone.openSidebar")}
        onClick={onOpen}
      >
        <IconLayoutSidebar size={18} stroke={1.5} />
      </ActionIcon>
      <span className={s.phoneTitle}>
        <WorkspaceMark />
        <span className={s.titleText}>
          <span className={s.sideTitle}>{name}</span>
          {where ? <span className={s.sideSub}>{where}</span> : null}
        </span>
      </span>
      <GlobalSearch variant="icon" withPalette={false} />
      <InboxMenu position="bottom-end" />
    </div>
  );
}
