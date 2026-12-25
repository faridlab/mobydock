import { ActionIcon, Avatar, Menu, UnstyledButton } from "@mantine/core";
import {
  IconChevronDown,
  IconDots,
  IconExternalLink,
  IconLayoutDashboard,
  IconLayoutGrid,
  IconLink,
  IconLock,
  IconPin,
  IconPinnedOff,
  IconSelector,
} from "@tabler/icons-react";
import { Link, type ToOptions, useRouter, useRouterState } from "@tanstack/react-router";
import { useCallback, useState } from "react";
import { useAuth } from "@/auth/AuthProvider";
import { useCurrentWorkspace } from "@/auth/workspace";
import { GlobalSearch } from "@/components/nav/GlobalSearch";
import { iconForResource } from "@/components/nav/resourceIcons";
import { useMenuLabel } from "@/crud/labels";
import { getResource } from "@/crud/registry";
import { initialOf, useBrand } from "@/lib/brand";
import { useT } from "@/lib/i18n";
import {
  appLocked,
  findApp,
  itemLocked,
  itemVisible,
  type MenuApp,
  type MenuItem,
  useMenuConditions,
} from "@/menu";
import { paths } from "@/paths";
import { parsePath } from "@/shell/context";
import { type CountHook, countHookOf, countLabel } from "@/shell/counts";
import { appGroupName, homeEntry } from "@/shell/mark";
import { titleMenu, visibleEntries } from "@/shell/menus";
import { usePins } from "@/shell/pins";
import { useWorkspaceName, useWorkspaceSwitchEntries } from "@/shell/workspaceSwitcher";
import { railRuns, visibleApps } from "./Rail";
import { ResizeHandle } from "./ResizeHandle";
import { ShellMenuEntries } from "./ShellMenuEntries";
import s from "./shell.module.css";

/** The sidebar's width: what it opens at, and the narrowest and widest a drag can make it. */
export const SIDEBAR_WIDTH = { initial: 288, min: 220, max: 420 } as const;

const WIDTH_KEY = "bb.sidebar.width";
const COLLAPSED_KEY = "bb.sidebar.collapsed";
/** The groups a person folded away in the full sidebar (`all`); every group starts open. */
const GROUPS_COLLAPSED_KEY = "bb.sidebar.groupsCollapsed";

/** Keep a width within the sidebar's bounds. */
export const clampWidth = (w: number): number =>
  Math.round(Math.min(SIDEBAR_WIDTH.max, Math.max(SIDEBAR_WIDTH.min, w)));

// The person's own layout lives in this browser only; a blocked store simply starts from the defaults.
function readWidth(): number {
  try {
    const n = Number(localStorage.getItem(WIDTH_KEY));
    return n > 0 ? clampWidth(n) : SIDEBAR_WIDTH.initial;
  } catch {
    return SIDEBAR_WIDTH.initial;
  }
}

function readCollapsed(storageKey = COLLAPSED_KEY): Set<string> {
  try {
    const raw = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
    return new Set(Array.isArray(raw) ? raw.map(String) : []);
  } catch {
    return new Set();
  }
}

function store(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Not kept: the layout still works for this visit.
  }
}

/** An app's items the caller may read, per section; empty sections are dropped. */
function visibleSections(
  app: MenuApp,
  can: (p: string) => boolean,
  runs?: (module?: string) => boolean,
) {
  return app.sections
    .map((sec) => ({ ...sec, items: sec.items.filter((item) => itemVisible(item, can, runs)) }))
    .filter((sec) => sec.items.length > 0);
}

/** The workspace's mark beside its name: its square icon when it has one, else its initial. */
export function WorkspaceMark() {
  const brandName = useBrand((st) => st.name);
  const brandIcon = useBrand((st) => st.icon);
  // The open workspace's own name and picture, when the product keeps a current workspace (`setWorkspaces`).
  const { workspace } = useCurrentWorkspace();
  const name = workspace?.name ?? brandName;
  const icon = workspace ? workspace.icon : brandIcon;
  return (
    <Avatar
      src={icon || undefined}
      alt=""
      size={28}
      radius={7}
      color="gray"
      variant="light"
      fz={13}
      fw={600}
    >
      {initialOf(name)}
    </Avatar>
  );
}

/**
 * The sidebar's title: the workspace's name, and the one menu that holds everything about it (its details,
 * shortcuts, the workspaces to switch to, then its settings and actions), opened from the name or the selector
 * icon beside the search. Plain text when the product gives it no entries.
 */
/** The workspace's name, and under it what kind of workspace it is when the product says. */
function TitleText() {
  const brandName = useBrand((st) => st.name);
  const brandSubtitle = useBrand((st) => st.subtitle);
  const { workspace } = useCurrentWorkspace();
  const name = workspace?.name ?? brandName;
  const subtitle = workspace ? workspace.description : brandSubtitle;
  return (
    <span className={s.titleText}>
      <span className={s.sideTitle}>{name}</span>
      {subtitle ? <span className={s.sideSub}>{subtitle}</span> : null}
    </span>
  );
}

function SwitcherTitle() {
  const brandName = useBrand((st) => st.name);
  const name = useWorkspaceName() ?? brandName;
  const t = useT();
  // The workspaces to switch between come first, where the product put the switcher here (`setWorkspaces`).
  const switcher = useWorkspaceSwitchEntries("sidebar");
  const entries = visibleEntries([
    ...switcher,
    { key: "bb-workspace-split", divider: true },
    ...titleMenu(),
  ]);
  if (entries.length === 0) {
    return (
      <span className={s.switcherPlain}>
        <WorkspaceMark />
        <TitleText />
      </span>
    );
  }
  return (
    <Menu position="bottom-start" width={272} shadow="md" offset={6}>
      <Menu.Target>
        <UnstyledButton
          className={s.switcher}
          aria-label={t("shell.sidebar.workspaceMenu", { name })}
        >
          <WorkspaceMark />
          <TitleText />
          <IconSelector size={16} stroke={1.5} className={s.switcherIcon} aria-hidden />
        </UnstyledButton>
      </Menu.Target>
      <Menu.Dropdown>
        <ShellMenuEntries entries={entries} />
      </Menu.Dropdown>
    </Menu>
  );
}

/** A row's live number, right-aligned; nothing when there is nothing to count. */
function RowCount({ useCount }: { useCount: CountHook }) {
  const n = useCount();
  if (!n) return null;
  return <span className={s.rowCount}>{countLabel(n)}</span>;
}

/**
 * A screen's row: its icon, its name and its live count; on hover (or keyboard focus) the count makes way for one
 * control, a menu with what a screen offers: pin or unpin it, open it in a new tab, copy its link.
 */
function ItemRow({ appId, item, active }: { appId: string; item: MenuItem; active: boolean }) {
  const Icon = item.icon ?? getResource(item.key)?.icon ?? iconForResource(item.key);
  const useCount = countHookOf(item.key);
  const router = useRouter();
  const pin = { appId, key: item.key };
  const pinned = usePins((st) => st.pins.some((p) => p.appId === appId && p.key === item.key));
  const toggle = usePins((st) => st.toggle);
  const to = paths.item(appId, item);
  const label = useMenuLabel(item);
  const t = useT();
  // A screen the caller may not open stays in the list, marked; opening it leads to the product's own refusal.
  const locked = itemLocked(item);
  // Through the history, so a hash-addressed app opens `/#/…` in the new tab, not a path its host cannot serve.
  // A per-resource path is not in the typed route union, so it is narrowed to the router's own `to` type.
  const href = () =>
    router.history.createHref(router.buildLocation({ to: to as ToOptions["to"] }).href);
  return (
    <div className={s.rowWrap}>
      <Link
        to={to as ToOptions["to"]}
        className={s.row}
        data-active={active || undefined}
        data-locked={locked || undefined}
        aria-current={active ? "page" : undefined}
        aria-label={locked ? t("shell.item.locked", { label }) : undefined}
      >
        <span className={s.rowIcon}>
          <Icon size={17} />
        </span>
        <span className={s.rowLabel}>{label}</span>
        {locked ? (
          <span className={s.rowLock} aria-hidden>
            <IconLock size={14} stroke={1.8} />
          </span>
        ) : useCount ? (
          <RowCount useCount={useCount} />
        ) : null}
      </Link>
      {locked ? null : (
        <span className={s.rowActions}>
          <Menu position="bottom-end" width={200} shadow="md" offset={4}>
            <Menu.Target>
              <ActionIcon
                variant="subtle"
                color="gray"
                size={24}
                radius={6}
                aria-label={t("shell.sidebar.more", { label })}
              >
                <IconDots size={15} />
              </ActionIcon>
            </Menu.Target>
            <Menu.Dropdown>
              <Menu.Item
                leftSection={
                  pinned ? (
                    <IconPinnedOff size={15} stroke={1.6} />
                  ) : (
                    <IconPin size={15} stroke={1.6} />
                  )
                }
                onClick={() => toggle(pin)}
              >
                {pinned ? t("shell.sidebar.unpinShort") : t("shell.sidebar.pinToTop")}
              </Menu.Item>
              <Menu.Item
                leftSection={<IconExternalLink size={15} stroke={1.6} />}
                onClick={() => window.open(href(), "_blank", "noopener")}
              >
                {t("shell.sidebar.openNewTab")}
              </Menu.Item>
              <Menu.Item
                leftSection={<IconLink size={15} stroke={1.6} />}
                onClick={() =>
                  void navigator.clipboard?.writeText(`${window.location.origin}${href()}`)
                }
              >
                {t("shell.sidebar.copyLink")}
              </Menu.Item>
            </Menu.Dropdown>
          </Menu>
        </span>
      )}
    </div>
  );
}

/** The screens pinned from any app, under the way home; a pin the menu no longer offers is left out. */
function PinnedRows({ isActive }: { isActive: (to: string) => boolean }) {
  const { can, runs } = useAuth();
  const pins = usePins((st) => st.pins);
  const t = useT();
  const rows = pins
    .map((p) => {
      const app = findApp(p.appId);
      const item = app?.sections.flatMap((sec) => sec.items).find((i) => i.key === p.key);
      return app && item && itemVisible(item, can, runs) ? { app, item } : null;
    })
    .filter((r): r is { app: MenuApp; item: MenuItem } => r !== null);
  if (rows.length === 0) return null;
  return (
    <section aria-label={t("shell.sidebar.pinned")} className={s.group}>
      <div className={s.secLabel}>{t("shell.sidebar.pinned")}</div>
      {rows.map(({ app, item }) => (
        <ItemRow
          key={`${app.id}:${item.key}`}
          appId={app.id}
          item={item}
          active={isActive(paths.item(app.id, item))}
        />
      ))}
    </section>
  );
}

/** The way home, at the top of every sidebar: the product names it (`setHomeEntry`). */
function HomeRow({ active }: { active: boolean }) {
  return (
    <Link
      to="/"
      className={s.row}
      data-active={active || undefined}
      aria-current={active ? "page" : undefined}
    >
      <span className={s.rowIcon}>
        <IconLayoutDashboard size={17} />
      </span>
      <span className={s.rowLabel}>{homeEntry().label}</span>
    </Link>
  );
}

/**
 * The home screen's sidebar: the apps in the rail's groups, each under its name (`setAppGroupNames`), and the
 * apps the rail keeps at its foot last. A group of one app named like its heading needs no heading.
 */
function HomeApps({
  can,
  runs,
}: {
  can: (p: string) => boolean;
  runs?: (module?: string) => boolean;
}) {
  const apps = visibleApps(can, runs);
  const groups = [
    ...railRuns(apps.filter((app) => app.rail !== "foot")),
    ...railRuns(apps.filter((app) => app.rail === "foot")),
  ];
  return (
    <>
      {groups.map((run) => {
        const heading = run[0].railGroup ? appGroupName(run[0].railGroup) : null;
        const headed = heading !== null && !(run.length === 1 && run[0].name === heading);
        return (
          <section key={run[0].id} aria-label={heading ?? run[0].name} className={s.group}>
            {headed ? <div className={s.secLabel}>{heading}</div> : null}
            {run.map((app) => {
              const Icon = app.icon ?? IconLayoutGrid;
              return (
                <Link key={app.id} to={paths.app(app.id) as ToOptions["to"]} className={s.row}>
                  <span className={s.rowIcon}>
                    <Icon size={17} />
                  </span>
                  <span className={s.rowLabel}>{app.name}</span>
                </Link>
              );
            })}
          </section>
        );
      })}
    </>
  );
}

/**
 * The full menu: every app the caller may list, one after the other, each under its own heading with its sections
 * and screens open at once. A person may fold a group away; the browser remembers which (`bb.sidebar.groupsCollapsed`),
 * and a group starts open. A screen the caller may not open is listed locked (`ItemRow`).
 */
function AllGroups({
  can,
  runs,
  isActive,
}: {
  can: (p: string) => boolean;
  runs?: (module?: string) => boolean;
  isActive: (to: string) => boolean;
}) {
  const t = useT();
  const apps = visibleApps(can, runs);
  const ordered = [
    ...apps.filter((app) => app.rail !== "foot"),
    ...apps.filter((app) => app.rail === "foot"),
  ];
  const [folded, setFolded] = useState(() => readCollapsed(GROUPS_COLLAPSED_KEY));
  const toggle = (id: string) =>
    setFolded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      store(GROUPS_COLLAPSED_KEY, JSON.stringify([...next]));
      return next;
    });
  return (
    <>
      {ordered.map((app) => {
        const sections = visibleSections(app, can, runs);
        const open = !folded.has(app.id);
        const Icon = app.icon ?? IconLayoutGrid;
        const locked = appLocked(app, can, runs);
        return (
          <section key={app.id} aria-label={app.name} className={s.fullGroup} data-app={app.id}>
            <h2 className={s.fullHeading}>
              <UnstyledButton
                className={s.fullHead}
                aria-expanded={open}
                aria-label={t(open ? "shell.sidebar.collapseGroup" : "shell.sidebar.expandGroup", {
                  name: app.name,
                })}
                onClick={() => toggle(app.id)}
              >
                <span className={s.fullHeadIcon}>
                  <Icon size={18} />
                </span>
                <span className={s.fullHeadName}>{app.name}</span>
                {locked ? (
                  <span className={s.rowLock} aria-hidden>
                    <IconLock size={14} stroke={1.8} />
                  </span>
                ) : null}
                <IconChevronDown
                  size={14}
                  stroke={1.75}
                  className={s.groupChevron}
                  data-closed={open ? undefined : ""}
                  aria-hidden
                />
              </UnstyledButton>
            </h2>
            {open
              ? sections.map((sec) => (
                  <div key={sec.label} className={s.fullSection}>
                    {sec.label !== app.name ? (
                      <div className={s.fullSectionLabel}>{sec.label}</div>
                    ) : null}
                    {sec.items.map((item) => (
                      <ItemRow
                        key={item.key}
                        appId={app.id}
                        item={item}
                        active={isActive(paths.item(app.id, item))}
                      />
                    ))}
                  </div>
                ))
              : null}
          </section>
        );
      })}
    </>
  );
}

/**
 * The sidebar beside the rail: the workspace's name and the search in its header, the way home, then the chosen
 * app's screens under the app's name, grouped by function in sections that fold away. On the home screen it
 * lists the apps instead, in their groups. In the shell's card its width follows the person's drag; in the phone's drawer it fills it.
 */
export function AppSidebar({
  resizable = false,
  homeApps = true,
  all = false,
}: {
  resizable?: boolean;
  /**
   * Every app the caller may list, its sections and screens open under its heading (`rail-full` layout), in place
   * of the chosen app's screens alone. Locked screens are listed and marked.
   */
  all?: boolean;
  /**
   * List the apps on the home screen. Left out where a rail beside the sidebar already names every app (the
   * phone's drawer), so each app is offered once, with its name.
   */
  homeApps?: boolean;
}) {
  const { can, runs } = useAuth();
  useMenuConditions();
  const t = useT();
  const pathname = useRouterState({ select: (st) => st.location.pathname });
  const activeApp = findApp(parsePath(pathname).appId);
  const isActive = (to: string) => pathname === to || pathname.startsWith(`${to}/`);
  // The chosen app's screens this caller may open: an app with none (a deep link into a part the role cannot
  // use) shows no name over nothing.
  const sections = activeApp ? visibleSections(activeApp, can, runs) : [];

  const [width, setWidth] = useState(readWidth);
  const onWidth = useCallback((w: number) => {
    setWidth(w);
    store(WIDTH_KEY, String(w));
  }, []);

  const [collapsed, setCollapsed] = useState(readCollapsed);
  const toggle = (key: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      store(COLLAPSED_KEY, JSON.stringify([...next]));
      return next;
    });

  return (
    <aside
      className={s.sidebar}
      aria-label={all ? t("shell.navigation") : activeApp ? activeApp.name : t("shell.apps")}
      style={resizable ? { width } : undefined}
    >
      <div className={s.sideHead}>
        <SwitcherTitle />
      </div>
      {/* Search as a box of its own under the name, where the eye starts: it opens the same palette. */}
      <div className={s.sideSearch}>
        <GlobalSearch variant="box" />
      </div>
      <div className={s.sideBody}>
        <HomeRow active={pathname === "/"} />
        <PinnedRows isActive={isActive} />
        {all ? <AllGroups can={can} runs={runs} isActive={isActive} /> : null}
        {!all && activeApp && sections.length > 0 ? (
          <div className={s.appLabel}>{activeApp.name}</div>
        ) : null}
        {all ? null : activeApp ? (
          sections.map((sec, _i, listed) => {
            const key = `${activeApp.id}:${sec.label}`;
            // One section needs no heading of its own, nor one that repeats the app's name above it; a
            // section without a heading cannot be folded away.
            const headed = listed.length > 1 && sec.label !== activeApp.name;
            const open = !headed || !collapsed.has(key);
            return (
              <section key={sec.label} aria-label={sec.label} className={s.group}>
                {headed ? (
                  <UnstyledButton
                    className={s.groupHead}
                    aria-expanded={open}
                    onClick={() => toggle(key)}
                  >
                    <IconChevronDown
                      size={14}
                      stroke={1.75}
                      className={s.groupChevron}
                      data-closed={open ? undefined : ""}
                      aria-hidden
                    />
                    {sec.label}
                  </UnstyledButton>
                ) : null}
                {open
                  ? sec.items.map((item) => (
                      <ItemRow
                        key={item.key}
                        appId={activeApp.id}
                        item={item}
                        active={isActive(paths.item(activeApp.id, item))}
                      />
                    ))
                  : null}
              </section>
            );
          })
        ) : homeApps ? (
          <HomeApps can={can} runs={runs} />
        ) : null}
      </div>
      {resizable ? (
        <ResizeHandle
          width={width}
          onWidth={onWidth}
          bounds={SIDEBAR_WIDTH}
          edge="right"
          label={t("shell.sidebar.resize")}
        />
      ) : null}
    </aside>
  );
}
