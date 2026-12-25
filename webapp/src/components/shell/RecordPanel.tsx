import { ActionIcon, Box, Drawer, Indicator, Text, Tooltip, UnstyledButton } from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";
import { IconLayoutSidebarRight, IconPlus, IconX } from "@tabler/icons-react";
import { useRouterState } from "@tanstack/react-router";
import { lazy, Suspense, useCallback, useEffect, useRef } from "react";
import { openPalette } from "@/components/nav/GlobalSearch";
import { iconForResource } from "@/components/nav/resourceIcons";
import { CardSkeleton } from "@/components/page/Skeletons";
import { resourceLabels } from "@/crud/labels";
import { getResource } from "@/crud/registry";
import { useT } from "@/lib/i18n";
import { FLOAT_GAP, floatingClearance, useFloatingBars } from "@/shell/floatingBars";
import { PANEL_BESIDE_QUERY, PANEL_WIDTH, type PanelTab, usePanel } from "@/shell/panel";
import { panelLook } from "@/shell/panelLook";
import { noteRecord } from "@/shell/recents";
import { ResizeHandle } from "./ResizeHandle";
import s from "./shell.module.css";

/**
 * A long name shortened in its middle: record names that share a start and differ at the end (order numbers,
 * dated references) stay told apart.
 */
export function middleShort(name: string, max = 22): string {
  if (name.length <= max) return name;
  const tail = Math.ceil((max - 1) * 0.55);
  return `${name.slice(0, max - 1 - tail)}…${name.slice(-tail)}`;
}

/** A tab's name: the record's own once read, else its kind and a short id. */
function tabLabel(tab: PanelTab): string {
  if (tab.title) return tab.title;
  return `${resourceLabels(tab.resource).singular} · ${tab.id.slice(0, 6)}`;
}

function TabStrip({ onFold }: { onFold: () => void }) {
  const tabs = usePanel((st) => st.tabs);
  const active = usePanel((st) => st.active);
  const activate = usePanel((st) => st.activate);
  const close = usePanel((st) => st.close);
  const t = useT();
  return (
    <div className={s.panelTabs}>
      <div className={s.panelTabList} role="tablist" aria-label={t("shell.panel.openRecords")}>
        {tabs.map((tab) => {
          const Icon = getResource(tab.resource)?.icon ?? iconForResource(tab.resource);
          const on = tab.key === active;
          return (
            <span key={tab.key} className={s.panelTab} data-active={on || undefined}>
              <UnstyledButton
                role="tab"
                aria-selected={on}
                className={s.panelTabMain}
                onClick={() => activate(tab.key)}
                title={tabLabel(tab)}
              >
                <Icon size={14} />
                <span className={s.panelTabLabel}>{middleShort(tabLabel(tab))}</span>
              </UnstyledButton>
              <ActionIcon
                variant="subtle"
                color="gray"
                size={20}
                radius={6}
                aria-label={t("shell.panel.closeTab", { label: tabLabel(tab) })}
                onClick={() => close(tab.key)}
              >
                <IconX size={12} />
              </ActionIcon>
            </span>
          );
        })}
      </div>
      <Tooltip label={t("shell.panel.openAnother")} openDelay={300}>
        <ActionIcon
          variant="subtle"
          color="gray"
          size={30}
          radius={8}
          aria-label={t("shell.panel.openAnotherRecord")}
          onClick={openPalette}
        >
          <IconPlus size={16} stroke={1.6} />
        </ActionIcon>
      </Tooltip>
      <Tooltip label={t("shell.panel.hide")} openDelay={300}>
        <ActionIcon
          variant="subtle"
          color="gray"
          size={30}
          radius={8}
          aria-label={t("shell.panel.hide")}
          onClick={onFold}
        >
          <IconLayoutSidebarRight size={17} stroke={1.6} />
        </ActionIcon>
      </Tooltip>
    </div>
  );
}

// The preview (the record's fields, its actions, its inputs) is fetched when a record is first opened in the panel: a
// person who never opens one never downloads it.
const RecordPreview = lazy(() =>
  import("@/components/RecordPreview").then((m) => ({ default: m.RecordPreview })),
);

/** The tab in view, read as the record preview, stepping through the list it was opened from. */
function ActiveRecord({ drawer = false }: { drawer?: boolean }) {
  const tab = usePanel((st) => st.tabs.find((t) => t.key === st.active));
  const siblings = usePanel((st) => (tab ? st.siblings[tab.resource] : undefined));
  const close = usePanel((st) => st.close);
  const replace = usePanel((st) => st.replace);
  const setTitle = usePanel((st) => st.setTitle);
  const t = useT();
  const key = tab?.key;
  const resource = tab?.resource;
  const recordId = tab?.id;
  const onTitle = useCallback(
    (title: string) => {
      if (!key) return;
      setTitle(key, title);
      if (resource && recordId) noteRecord(resource, recordId, title);
    },
    [key, resource, recordId, setTitle],
  );
  if (!tab) return null;
  const d = getResource(tab.resource);
  if (!d) {
    return (
      <Text fz={13} c="var(--bb-dim)" p={20}>
        {t("shell.panel.gone")}
      </Text>
    );
  }
  const at = siblings ? siblings.indexOf(tab.id) : -1;
  const step = (by: number) => {
    const next = at >= 0 ? siblings?.[at + by] : undefined;
    return next ? () => replace(tab.key, next) : undefined;
  };
  return (
    <Suspense
      fallback={
        <Box p={20}>
          <CardSkeleton />
        </Box>
      }
    >
      <RecordPreview
        key={tab.key}
        descriptor={d}
        id={tab.id}
        onClose={() => close(tab.key)}
        onNext={step(1)}
        onPrev={step(-1)}
        among={siblings}
        amongLabel={resourceLabels(d).plural}
        onTitle={onTitle}
        chrome={drawer ? "drawer" : "panel"}
      />
    </Suspense>
  );
}

/**
 * The record panel: records opened from lists, as tabs, in a card beside the screen (408px, its left edge
 * dragged between 360 and 640). Folded away, or with nothing open, it takes no room; on a phone it slides in
 * over the screen. "Open another" opens the search.
 */
export function RecordPanel() {
  return panelLook().chrome === "drawer" ? <RecordDrawer /> : <RecordPanelBeside />;
}

/** A drawer left open when the page was last closed does not cover the next visit: it is closed once, on load. */
let drawerSettled = false;

/**
 * The drawer look (`setPanelLook({ chrome: "drawer" })`): the one record opened, in a sheet over the screen from
 * the right with a scrim; the scrim, Esc and the close button close it.
 */
function RecordDrawer() {
  const shown = usePanel((st) => st.tabs.length > 0 && !st.collapsed);
  const active = usePanel((st) => st.active);
  const close = usePanel((st) => st.close);
  const reset = usePanel((st) => st.reset);
  const t = useT();
  useEffect(() => {
    if (drawerSettled) return;
    drawerSettled = true;
    if (usePanel.getState().tabs.length) reset();
  }, [reset]);
  // A move that opens another screen (a chat, the record's own page) leaves the drawer behind, closed.
  const path = useRouterState({ select: (st) => st.location.pathname });
  const shownAt = useRef(path);
  useEffect(() => {
    if (path === shownAt.current) return;
    shownAt.current = path;
    if (usePanel.getState().tabs.length) reset();
  }, [path, reset]);
  return (
    <Drawer
      opened={shown}
      onClose={() => active && close(active)}
      position="right"
      size={panelLook().width}
      withCloseButton={false}
      padding={0}
      overlayProps={{ backgroundOpacity: 0.4 }}
      styles={{
        content: { display: "flex", flexDirection: "column" },
        body: { flex: 1, minHeight: 0, display: "flex", flexDirection: "column" },
      }}
      aria-label={t("shell.panel.openRecords")}
    >
      <div className={s.panelBody}>
        <ActiveRecord drawer />
      </div>
    </Drawer>
  );
}

function RecordPanelBeside() {
  const count = usePanel((st) => st.tabs.length);
  const collapsed = usePanel((st) => st.collapsed);
  const width = usePanel((st) => st.width);
  const setWidth = usePanel((st) => st.setWidth);
  const setCollapsed = usePanel((st) => st.setCollapsed);
  const wide = useMediaQuery(PANEL_BESIDE_QUERY) ?? true;
  const shown = count > 0 && !collapsed;
  const fold = () => setCollapsed(true);
  const t = useT();

  if (!wide) {
    return (
      <Drawer
        opened={shown}
        onClose={fold}
        position="right"
        size="88%"
        withCloseButton={false}
        padding={0}
        aria-label={t("shell.panel.openRecords")}
      >
        <div className={s.panelBody}>
          <TabStrip onFold={fold} />
          <ActiveRecord />
        </div>
      </Drawer>
    );
  }
  if (!shown) return null;
  return (
    <aside className={s.panel} style={{ width }} aria-label={t("shell.panel.openRecords")}>
      <div className={s.panelBody}>
        <TabStrip onFold={fold} />
        <ActiveRecord />
      </div>
      <ResizeHandle
        width={width}
        onWidth={setWidth}
        bounds={PANEL_WIDTH}
        edge="left"
        label={t("shell.panel.resize")}
      />
    </aside>
  );
}

/** The toggle's distance from the foot of the screen above a floating bar this tall: the bar's own float, its
 *  height, and a gap of 8px. */
export const toggleBottom = (barHeight: number): number => FLOAT_GAP + barHeight + 8;

/** Brings a folded panel back, at the screen's bottom right, with how many records it holds. */
export function PanelToggle() {
  const count = usePanel((st) => st.tabs.length);
  const collapsed = usePanel((st) => st.collapsed);
  const setCollapsed = usePanel((st) => st.setCollapsed);
  const t = useT();
  // A bar floating over the foot of the screen (a pinned save bar) would cover the button: it rises above it.
  const clearance = useFloatingBars((st) => floatingClearance(st.heights));
  if (count === 0 || !collapsed || panelLook().chrome === "drawer") return null;
  return (
    <Tooltip label={t("shell.panel.show")} openDelay={300} position="left">
      <Indicator
        label={count}
        size={16}
        offset={4}
        color="gray"
        className={s.panelToggle}
        data-lifted={clearance > 0 || undefined}
        style={clearance > 0 ? { bottom: toggleBottom(clearance) } : undefined}
      >
        <ActionIcon
          variant="default"
          size={32}
          radius={8}
          aria-label={t("shell.panel.showCount", { count })}
          onClick={() => setCollapsed(false)}
        >
          <IconLayoutSidebarRight size={17} stroke={1.6} />
        </ActionIcon>
      </Indicator>
    </Tooltip>
  );
}
