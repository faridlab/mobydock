import { Avatar, Menu, type PopoverProps, Text, Tooltip, UnstyledButton } from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";
import { modals } from "@mantine/modals";
import { IconHome, IconLayoutGrid, IconLock, IconLogout, IconUser } from "@tabler/icons-react";
import { Link, type ToOptions, useRouterState } from "@tanstack/react-router";
import { useAuth } from "@/auth/AuthProvider";
import { saveAccountLocale } from "@/auth/accountLocale";
import { InboxMenu } from "@/components/nav/InboxMenu";
import { useBrand } from "@/lib/brand";
import { useT } from "@/lib/i18n";
import { useTouch } from "@/lib/touch";
import { useAppearance, useResolvedScheme } from "@/lib/useResolvedScheme";
import {
  accountPath,
  appLocked,
  appOfKey,
  itemVisible,
  type MenuApp,
  menuApps,
  useMenuConditions,
} from "@/menu";
import { paths } from "@/paths";
import { appearanceEntry } from "@/shell/appearanceMenu";
import { parsePath } from "@/shell/context";
import { focusAccountPath } from "@/shell/focus";
import { languageEntry } from "@/shell/languageMenu";
import { appGroupName, productMark } from "@/shell/mark";
import {
  appearanceChoiceOn,
  languageChoiceOn,
  logoutConfirmOn,
  type ShellMenuEntry,
  userMenu,
  userMenuLookOf,
} from "@/shell/menus";
import { useWorkspaceName, useWorkspaceSwitchEntries } from "@/shell/workspaceSwitcher";
import { ShellMenuEntries } from "./ShellMenuEntries";
import s from "./shell.module.css";

/** The apps the signed-in person can open: an app with no readable screen is not offered. */
export function visibleApps(
  can: (p: string) => boolean,
  runs?: (module?: string) => boolean,
): MenuApp[] {
  return menuApps().filter((app) =>
    app.sections.some((sec) => sec.items.some((i) => itemVisible(i, can, runs))),
  );
}

/**
 * The apps in runs of one function, in menu order: a new run starts where the rail group changes, and the rail
 * draws a thin line between runs. Apps that name no group form runs of their own kind, as they come.
 */
export function railRuns(apps: MenuApp[]): MenuApp[][] {
  const runs: MenuApp[][] = [];
  for (const app of apps) {
    const last = runs[runs.length - 1];
    if (last && last[0].railGroup === app.railGroup) last.push(app);
    else runs.push([app]);
  }
  return runs;
}

/** Two letters for an avatar: the first of the first and last words of a name. */
export function initialsOf(name: string | undefined): string {
  const words = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  const first = words[0].charAt(0);
  const last = words.length > 1 ? words[words.length - 1].charAt(0) : "";
  return (first + last).toUpperCase();
}

/**
 * The icon rail: the product's tile, which leads home, one button per app, then at its foot the inbox, any
 * app the product placed there (settings, typically), and the person.
 *
 * Choosing an app here fills the sidebar beside it with that app's screens. The workspace itself is not on
 * the rail: its name and its one menu head the sidebar.
 */
/** Narrow enough that a panel opened beside the rail would run off the screen's right edge. */
export const NARROW_RAIL = "(max-width: 30em)";

/**
 * Where the inbox opens from its bell at the rail's foot: beside the rail on a wide screen, and
 * upward on a narrow one, where a panel beside the rail would leave the screen.
 */
export function inboxPosition(narrow: boolean | undefined): PopoverProps["position"] {
  return narrow ? "top-start" : "right-end";
}

export function Rail({ labelled = false }: { labelled?: boolean }) {
  const narrow = useMediaQuery(NARROW_RAIL);
  // Names appear on hover: where nothing hovers (a phone) or the names are written out beside the icons (the
  // drawer), a tooltip would only pop up under the finger that opened the drawer.
  const touch = useTouch();
  const tooltips = !touch && !labelled;
  const { can, runs } = useAuth();
  useMenuConditions();
  const t = useT();
  const pathname = useRouterState({ select: (st) => st.location.pathname });
  const activeId = parsePath(pathname).appId;
  const apps = visibleApps(can, runs);
  const railLink = (app: MenuApp) => (
    <RailLink
      key={app.id}
      to={paths.app(app.id)}
      label={app.name}
      active={app.id === activeId}
      locked={appLocked(app, can, runs)}
      icon={app.icon ?? IconLayoutGrid}
      labelled={labelled}
      tooltip={tooltips}
    />
  );

  return (
    <nav className={s.rail} data-labelled={labelled || undefined} aria-label={t("shell.apps")}>
      <ProductTile active={pathname === "/"} tooltip={tooltips} />
      <div className={s.sep} />
      <div className={s.railApps}>
        {railRuns(apps.filter((app) => app.rail !== "foot")).map((run, i) => {
          // Where the icons stand alone a thin line parts the runs; with names beside them the run's own
          // heading does it, as it does on the home screen's list.
          const heading = labelled && run[0].railGroup ? appGroupName(run[0].railGroup) : null;
          const headed = heading !== null && !(run.length === 1 && run[0].name === heading);
          return (
            <div key={run[0].id} className={s.railRun}>
              {i > 0 && !labelled ? <div className={s.sep} /> : null}
              {headed ? <div className={s.railHead}>{heading}</div> : null}
              {run.map(railLink)}
            </div>
          );
        })}
      </div>
      <div className={s.railFoot}>
        <InboxMenu position={inboxPosition(narrow)} />
        {apps.filter((app) => app.rail === "foot").map(railLink)}
        <UserMenu />
      </div>
    </nav>
  );
}

function RailLink({
  to,
  label,
  active,
  locked = false,
  icon: Icon,
  labelled = false,
  tooltip = true,
}: {
  to: string;
  label: string;
  active: boolean;
  /** Every screen of the app is locked for the caller: the app is listed, marked with a lock. */
  locked?: boolean;
  icon: NonNullable<MenuApp["icon"]>;
  /** The app's name beside its icon (the phone's drawer, where there is no hover for a tooltip). */
  labelled?: boolean;
  /** The name as a tooltip on hover; off where nothing hovers or the name is already beside the icon. */
  tooltip?: boolean;
}) {
  const t = useT();
  const link = (
    <Link
      to={to as ToOptions["to"]}
      className={labelled ? `${s.railBtn} ${s.railBtnNamed}` : s.railBtn}
      aria-label={locked ? t("shell.item.locked", { label }) : label}
      aria-current={active ? "page" : undefined}
      data-active={active || undefined}
      data-locked={locked || undefined}
    >
      <Icon size={20} />
      {labelled ? <span className={s.railName}>{label}</span> : null}
      {locked ? (
        <span className={s.railLock} aria-hidden>
          <IconLock size={9} stroke={2.2} />
        </span>
      ) : null}
    </Link>
  );
  if (labelled || !tooltip) return link;
  return (
    <Tooltip label={label} position="right" withArrow openDelay={300}>
      {link}
    </Tooltip>
  );
}

/**
 * The product's tile at the top of the rail: its logo (the dark look's own image when it gives one), or a house
 * without one. It always leads home, and is raised while the home screen is open.
 */
function ProductTile({ active, tooltip = true }: { active: boolean; tooltip?: boolean }) {
  const mark = productMark();
  const src = useResolvedScheme() === "dark" ? (mark.darkSrc ?? mark.src) : mark.src;
  const tile = (
    <Link
      to="/"
      className={s.badge}
      aria-label={mark.label}
      aria-current={active ? "page" : undefined}
    >
      {src ? <img src={src} alt="" className={s.badgeImg} /> : <IconHome size={20} />}
    </Link>
  );
  if (!tooltip) return tile;
  return (
    <Tooltip label={mark.label} position="right" withArrow openDelay={300}>
      {tile}
    </Tooltip>
  );
}

/**
 * The person: their avatar opens a menu that names them, then the product's entries (or, without any, their
 * own account screen), and ends with Log out.
 *
 * `placement` is where the button stands: at the rail's foot (`rail`, the avatar alone, the menu opening beside
 * it) or at the end of a header bar (`header`, the avatar with the person's name and the workspace under it, the
 * menu opening below). `bare` leaves out the product's entries, and the account screen unless the focused role may open it, for a shell that holds the
 * person to one screen: the menu keeps their language, their look and Log out.
 */
export function UserMenu({
  placement = "rail",
  bare = false,
}: {
  placement?: "rail" | "header";
  bare?: boolean;
}) {
  const { user, logout } = useAuth();
  const t = useT();
  const brandName = useBrand((st) => st.name);
  const brandSub = useBrand((st) => st.subtitle);
  // With a current workspace, the header names it rather than the product.
  const workspaceName = useWorkspaceName();
  useAppearance(); // the ticked look in the menu follows a pick
  const name = user?.name ?? t("shell.user.account");
  const productEntries = bare ? [] : userMenu();
  // The product's own screen for the person, else their record in a resource named `user`, else none.
  const userApp = appOfKey("user");
  const accountTo = bare
    ? focusAccountPath(user?.roles)
    : (accountPath() ??
      (user && userApp ? paths.record(userApp.id, "user", String(user.id)) : null));
  const own: ShellMenuEntry[] =
    productEntries.length > 0
      ? productEntries
      : accountTo
        ? [{ key: "my-account", label: t("shell.user.myAccount"), to: accountTo, icon: IconUser }]
        : [];
  // The language and the look are the person's own choices, so they sit with their entries, after the product's.
  const choices: ShellMenuEntry[] = [
    ...(languageChoiceOn()
      ? [languageEntry(t, user && user.locale !== undefined ? saveAccountLocale : undefined)]
      : []),
    ...(appearanceChoiceOn() ? [appearanceEntry(t)] : []),
  ];
  const mine: ShellMenuEntry[] =
    choices.length > 0 ? [...own, { key: "bb-choices-split", divider: true }, ...choices] : own;
  // The workspaces to switch between come first, where the product put the switcher here (`setWorkspaces`).
  const switcher = useWorkspaceSwitchEntries("person");
  const entries: ShellMenuEntry[] =
    switcher.length > 0 && mine.length > 0
      ? [...switcher, { key: "bb-workspace-split", divider: true }, ...mine]
      : [...switcher, ...mine];

  const header = placement === "header";
  const look = userMenuLookOf();
  const badge = user
    ? look.badge?.({ roles: user.roles, name: user.name, email: user.email })
    : undefined;
  // Under the person's name in a header bar: the workspace they are signed in to, and what kind it is.
  const workspace = [workspaceName ?? brandName, workspaceName ? undefined : brandSub]
    .filter(Boolean)
    .join(" · ");

  return (
    <Menu
      position={header ? "bottom-end" : "right-end"}
      width={240}
      shadow="md"
      offset={header ? 6 : 10}
    >
      <Menu.Target>
        {header ? (
          <UnstyledButton aria-label={name} className={s.personBtn}>
            <Avatar
              size={36}
              radius="xl"
              fz={12}
              fw={600}
              classNames={{ placeholder: s.personAvatar }}
            >
              {initialsOf(user?.name)}
            </Avatar>
            <span className={s.personText}>
              <span className={s.personName}>{name}</span>
              {workspace ? <span className={s.personSub}>{workspace}</span> : null}
            </span>
          </UnstyledButton>
        ) : (
          <UnstyledButton aria-label={name} title={name} className={s.railBtn}>
            <Avatar size={30} radius="xl" color="blue" variant="light" fz={11} fw={600}>
              {initialsOf(user?.name)}
            </Avatar>
          </UnstyledButton>
        )}
      </Menu.Target>
      <Menu.Dropdown>
        <div className={s.menuHead} data-badged={badge ? true : undefined}>
          {badge ? (
            <Avatar
              size={40}
              radius="xl"
              fz={13}
              fw={600}
              classNames={{ placeholder: s.personAvatar }}
              className={s.menuHeadAvatar}
            >
              {initialsOf(user?.name)}
            </Avatar>
          ) : (
            <Avatar size={32} radius="xl" color="blue" variant="light" fz={12} fw={600}>
              {initialsOf(user?.name)}
            </Avatar>
          )}
          <div style={{ minWidth: 0 }}>
            <Text fz={14} fw={600} truncate>
              {name}
            </Text>
            {user?.email ? (
              <Text fz={12} c="dimmed" truncate>
                {user.email}
              </Text>
            ) : null}
            {badge ? <span className={s.menuBadge}>{badge}</span> : null}
          </div>
        </div>
        <Menu.Divider />
        <ShellMenuEntries entries={entries} />
        {entries.length > 0 ? <Menu.Divider /> : null}
        <Menu.Item
          color={look.logout === "danger" ? "red" : undefined}
          leftSection={<IconLogout size={16} stroke={1.5} />}
          onClick={() =>
            logoutConfirmOn()
              ? modals.openConfirmModal({
                  title: t("shell.user.logoutConfirm.title"),
                  children: <Text size="sm">{t("shell.user.logoutConfirm.body")}</Text>,
                  labels: { confirm: t("shell.user.logout"), cancel: t("common.cancel") },
                  confirmProps: { color: "red" },
                  onConfirm: () => void logout(),
                })
              : logout()
          }
        >
          {t("shell.user.logout")}
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );
}
