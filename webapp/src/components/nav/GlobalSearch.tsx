import {
  ActionIcon,
  Group,
  Kbd,
  rem,
  Text,
  TextInput,
  Tooltip,
  UnstyledButton,
} from "@mantine/core";
import { useDebouncedValue } from "@mantine/hooks";
import {
  createSpotlight,
  Spotlight,
  type SpotlightActionData,
  type SpotlightActionGroupData,
  type SpotlightFilterFunction,
  useSpotlight,
} from "@mantine/spotlight";
import { IconLock, IconSearch } from "@tabler/icons-react";
import { useQueries } from "@tanstack/react-query";
import { type ToOptions, useNavigate } from "@tanstack/react-router";
import { type KeyboardEvent, useMemo, useState } from "react";
import { useAuth } from "@/auth/AuthProvider";
import { RecordPicture } from "@/components/RecordPicture";
import { writesGenerically } from "@/crud/editability";
import { resourceLabels } from "@/crud/labels";
import { allResources, getResource } from "@/crud/registry";
import type { AnyResourceDescriptor } from "@/crud/types";
import { useResourceAccess } from "@/crud/useResourceAccess";
import { buildListWire } from "@/crud/wire";
import { planFields, toSeedRecord } from "@/data/live";
import type { RecordPictureSpec } from "@/data/types";
import { useLocale, useT } from "@/lib/i18n";
import { useTouch } from "@/lib/touch";
import { midSentence } from "@/lib/words";
import { appOfKey, findItem, itemLocked, itemVisible, menuApps } from "@/menu";
import { paths } from "@/paths";
import { usePanel } from "@/shell/panel";
import { useRecents } from "@/shell/recents";
import {
  MIN_QUERY,
  quickCreateResources,
  RECORDS_PER_RESOURCE,
  screensFirstBelowLength,
  searchedResources,
  searchSources,
} from "@/shell/search";
import s from "./palette.module.css";
import { iconForResource } from "./resourceIcons";

/**
 * The search palette. Before anything is typed it offers what a person is likely to want next: "Recently opened"
 * (the last few screens and records, kept in this browser) and "Quick actions" (the "New …" of the main
 * resources, `setQuickCreates`), not every screen A to Z. Once something is typed it lists every screen the menu
 * offers that matches and, from two characters, the records of the resources the product searches
 * (`setSearchedResources`), each from its own list search after a pause in typing; a short query lists the
 * screens first when the product asks (`screensFirstBelow`). A screen opens; a record opens as a tab of the
 * record panel. Opened by Mod+K or a trigger below; mount it once
 * per page, since a second one would answer the shortcut twice.
 */
export function SearchPalette() {
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [typed] = useDebouncedValue(query.trim(), 250);
  const openInPanel = usePanel((st) => st.open);
  const t = useT();
  const locale = useLocale();
  const { can, runs } = useAuth();
  const { may, readable } = useResourceAccess();
  const recents = useRecents((st) => st.items);
  // The palette's keys are for a keyboard; a touch screen has none to press.
  const touch = useTouch();

  // Only the screens the sidebar would offer this caller: read permission held, module run, `when` true. Named
  // by a string, so the list below is built again when the answer changes and not on every keystroke.
  // Not before the palette has been opened: a `when` may ask the server about a screen nobody looks for yet.
  const { opened } = useSpotlight(paletteStore);
  const [seen, setSeen] = useState(opened);
  if (opened && !seen) setSeen(true);
  const openable = (seen ? allResources() : [])
    .filter((d) => d.nav !== false && screenOpens(d.name, can, runs))
    .map((d) => d.name)
    .join("|");
  const screens = useMemo<SpotlightActionData[]>(
    () =>
      allResources()
        .filter((d) => new Set(openable.split("|")).has(d.name))
        .map((d) => {
          const Icon = d.icon ?? iconForResource(d.name);
          const app = appOfKey(d.name);
          // The screen's one name (`crud/labels.ts`); the schema's own words still find it.
          const names = resourceLabels(d, locale);
          return {
            id: d.name,
            label: names.menu,
            description: app?.name,
            keywords: [d.name, names.singular, names.plural, d.label.singular, d.label.plural],
            leftSection: <Icon size={18} />,
            onClick: () => navigate({ to: paths.list(app?.id ?? "", d.name) as ToOptions["to"] }),
          };
        })
        .sort((a, b) => String(a.label).localeCompare(String(b.label))),
    [navigate, locale, openable],
  );

  // The product's own screens (a menu item with a `to`, no resource behind it) are screens too. Read each time the
  // palette draws, since the menu's words follow the language and its conditions follow the caller.
  const ownScreens: SpotlightActionData[] = (seen ? menuApps() : []).flatMap((app) =>
    app.sections
      .flatMap((section) => section.items)
      .filter((item) => item.to !== undefined && itemVisible(item, can, runs))
      .map((item) => {
        const Icon = item.icon ?? IconSearch;
        const to = item.to as string;
        // A screen the caller may not open is listed too, marked with a lock; opening it leads to its address,
        // where the product says what is missing.
        const locked = itemLocked(item);
        return {
          id: `screen:${item.key}`,
          label: item.label,
          description: app.name,
          keywords: [item.key],
          leftSection: <Icon size={18} />,
          ...(locked
            ? {
                rightSection: <IconLock size={15} stroke={1.8} aria-hidden />,
                "aria-label": t("shell.item.locked", { label: item.label }),
                "data-locked": true,
              }
            : {}),
          onClick: () => navigate({ to: to as ToOptions["to"] }),
        };
      }),
  );

  // A resource the caller cannot read is never asked: its lookup would only answer 403.
  const searched = searchedResources()
    .map((name) => getResource(name))
    // A resource whose service has no search (`search: false`) has nothing to look into.
    .filter((d): d is AnyResourceDescriptor => Boolean(d) && d?.search !== false && readable(d));
  const lookups = useQueries({
    queries: searched.map((d) => ({
      queryKey: ["palette-search", d.name, typed],
      enabled: typed.length >= MIN_QUERY,
      staleTime: 30_000,
      retry: false,
      queryFn: () => findRecords(d, typed),
    })),
  });
  // Places a product reads by hand (a directory of people, say), asked the same way, one lookup per pause in typing.
  const sources = searchSources().filter((src) => src.allowed?.() ?? true);
  const sourceLookups = useQueries({
    queries: sources.map((src) => ({
      queryKey: ["palette-search", "source", src.key, typed],
      enabled: typed.length >= MIN_QUERY,
      staleTime: 30_000,
      retry: false,
      // What another team's stores answer is never kept in the browser's persisted cache.
      meta: { persist: false },
      queryFn: async () => (await src.find(typed)).slice(0, RECORDS_PER_RESOURCE),
    })),
  });
  const searching =
    typed.length >= MIN_QUERY &&
    (lookups.some((l) => l.isFetching) || sourceLookups.some((l) => l.isFetching));

  const records: SpotlightActionGroupData[] =
    typed.length >= MIN_QUERY
      ? searched
          .map((d, i) => ({
            group: resourceLabels(d, locale).plural,
            actions: (lookups[i]?.data ?? []).map((r) => {
              const Icon = d.icon ?? iconForResource(d.name);
              return {
                id: `record:${d.name}:${r.id}`,
                label: r.name,
                description: r.sub,
                // A record its resource pictures shows its picture; any other, the resource's icon.
                leftSection: r.picture ? (
                  <RecordPicture picture={r.picture} name={r.name} size={28} />
                ) : (
                  <Icon size={18} />
                ),
                onClick: () => openInPanel(d.name, r.id),
              };
            }),
          }))
          .filter((g) => g.actions.length > 0)
      : [];

  const sourceGroups: PaletteGroup[] =
    typed.length >= MIN_QUERY
      ? sources.map((src, i) => {
          const Icon = src.icon ?? IconSearch;
          return {
            label: src.group(),
            actions: (sourceLookups[i]?.data ?? []).map((hit) => ({
              id: `source:${src.key}:${hit.id}`,
              label: hit.label,
              description: hit.description,
              leftSection: <Icon size={18} />,
              onClick: () => navigate({ to: hit.to as ToOptions["to"] }),
            })),
          };
        })
      : [];

  // What was opened last: a screen goes back to its list, a record opens in the panel again. One the menu no
  // longer offers, or whose resource is gone, is left out.
  const recent: SpotlightActionData[] = (seen ? recents : []).flatMap(
    (r): SpotlightActionData[] => {
      const d = getResource(r.resource);
      const app = appOfKey(r.resource);
      if (!d || (r.kind === "screen" && !app)) return [];
      // A person whose role changed since may no longer open what they opened before.
      if (!readable(d) || (app && !screenOpens(d.name, can, runs))) return [];
      const Icon = d.icon ?? iconForResource(d.name);
      const names = resourceLabels(d, locale);
      return r.kind === "screen"
        ? [
            {
              id: `recent:screen:${d.name}`,
              label: names.menu,
              description: app?.name,
              leftSection: <Icon size={18} />,
              onClick: () => navigate({ to: paths.list(app?.id ?? "", d.name) as ToOptions["to"] }),
            },
          ]
        : [
            {
              id: `recent:record:${d.name}:${r.id}`,
              label: r.title || names.singular,
              description: names.singular,
              leftSection: <Icon size={18} />,
              onClick: () => openInPanel(d.name, r.id),
            },
          ];
    },
  );
  // The "New …" of the main resources, for a caller who may create one.
  const quick: SpotlightActionData[] = (seen ? quickCreateResources() : []).flatMap(
    (name): SpotlightActionData[] => {
      const d = getResource(name);
      const app = appOfKey(name);
      if (!d || !app || !(writesGenerically(d) || d.editor?.create)) return [];
      // The "New …" of a resource the caller may not create, read or reach in the menu is not offered.
      if (!may(d, "create") || !screenOpens(d.name, can, runs)) return [];
      const Icon = d.icon ?? iconForResource(d.name);
      const names = resourceLabels(d, locale);
      return [
        {
          id: `quick:${d.name}`,
          label: d.createLabel
            ? t(d.createLabel as Parameters<typeof t>[0])
            : t("list.create", { noun: midSentence(names.singular) }),
          description: app.name,
          leftSection: <Icon size={18} />,
          onClick: () =>
            navigate({ to: (d.editor?.create ?? paths.create(app.id, d.name)) as ToOptions["to"] }),
        },
      ];
    },
  );

  const nothingTyped = query.trim() === "";
  // A short query means a screen's name more often than a record's: the screens lead when the product says so.
  const screensFirst = query.trim().length < screensFirstBelowLength();
  const screensGroup: PaletteGroup = {
    label: t("shell.palette.screens"),
    actions: [...screens, ...ownScreens].sort((a, b) =>
      String(a.label).localeCompare(String(b.label)),
    ),
    screens: true,
  };
  const recordGroups = [
    ...records.map((g) => ({ label: String(g.group), actions: g.actions })),
    ...sourceGroups,
  ];
  const groups: PaletteGroup[] = (
    nothingTyped && (recent.length > 0 || quick.length > 0)
      ? [
          { label: t("shell.palette.recent"), actions: recent },
          { label: t("shell.palette.quick"), actions: quick },
        ]
      : screensFirst
        ? [screensGroup, ...recordGroups]
        : [...recordGroups, screensGroup]
  )
    .map((g) => ({ ...g, actions: filterGroup(query, g) }))
    .filter((g) => g.actions.length > 0);

  return (
    <Spotlight.Root
      store={paletteStore}
      query={query}
      onQueryChange={setQuery}
      shortcut={["mod + K", "ctrl + K"]}
      scrollable
      classNames={{
        actionsGroup: s.group,
        action: s.action,
        actionDescription: s.description,
        actionSection: s.section,
        footer: s.footer,
      }}
    >
      <Spotlight.Search
        leftSection={<IconSearch size={18} stroke={1.5} />}
        placeholder={
          searched.length > 0 || sources.length > 0
            ? t("shell.palette.placeholderRecords")
            : t("shell.palette.placeholder")
        }
        onKeyDown={jumpBetweenSections}
      />
      <Spotlight.ActionsList>
        {groups.map((g) => (
          <Spotlight.ActionsGroup key={g.label} label={g.label}>
            {g.actions.map(({ id, ...action }) => (
              <Spotlight.Action key={id} highlightQuery data-palette-action {...action} />
            ))}
          </Spotlight.ActionsGroup>
        ))}
        {groups.length === 0 ? (
          <Spotlight.Empty>
            {searching ? t("shell.palette.searching") : t("shell.palette.nothing")}
          </Spotlight.Empty>
        ) : null}
      </Spotlight.ActionsList>
      {touch ? null : (
        <Spotlight.Footer>
          <span>
            <Kbd size="xs">Tab</Kbd> {t("shell.palette.keyTab")}
          </span>
          <span>
            <Kbd size="xs">↑</Kbd> <Kbd size="xs">↓</Kbd> {t("shell.palette.keyMove")}
          </span>
          <span>
            <Kbd size="xs">↵</Kbd> {t("shell.palette.keyOpen")}
          </span>
          <span className={s.footerEnd}>
            <Kbd size="xs">Esc</Kbd> {t("shell.palette.keyClose")}
          </span>
        </Spotlight.Footer>
      )}
    </Spotlight.Root>
  );
}

interface PaletteGroup {
  label: string;
  actions: SpotlightActionData[];
  /** The menu's screens, matched here by name; any other group holds records the server matched. */
  screens?: boolean;
}

/**
 * Whether the menu offers the screen of resource `name` to a caller who holds what `can` says and whose store
 * runs what `runs` says: the same question the sidebar asks (`itemVisible`).
 */
function screenOpens(
  name: string,
  can: (permission: string) => boolean,
  runs: (module?: string) => boolean,
): boolean {
  const app = appOfKey(name);
  const item = app ? findItem(app.id, name) : undefined;
  return Boolean(item) && itemVisible(item as NonNullable<typeof item>, can, runs);
}

/** The palette's own store, so its triggers open this palette and no other. */
const [paletteStore, palette] = createSpotlight();

/** Open the search palette (the triggers below, the record panel's "Open another"). */
export const openPalette = palette.open;

/** Screens are matched here by name; records arrive matched by their resource's own search and are kept. */
function filterGroup(query: string, g: PaletteGroup): SpotlightActionData[] {
  if (!g.screens) return g.actions;
  const q = query.trim().toLowerCase();
  if (!q) return g.actions;
  return g.actions.filter((a) =>
    [a.label, a.description, ...(a.keywords ? [a.keywords].flat() : [])]
      .filter(Boolean)
      .join(" ")
      .toLowerCase()
      .includes(q),
  );
}

/**
 * Tab moves the selection to the first entry of the next section (Shift+Tab, of the one before), the way the
 * palette's own arrow keys move it: the entry is marked selected in the list and its place kept in the palette's
 * store, so Enter opens it.
 */
function jumpBetweenSections(e: KeyboardEvent<HTMLInputElement>) {
  if (e.key !== "Tab") return;
  const all = Array.from(document.querySelectorAll<HTMLElement>("[data-palette-action]"));
  if (all.length === 0) return;
  e.preventDefault();
  const groupOf = (el: HTMLElement) => el.closest(".mantine-Spotlight-actionsGroup");
  // Nothing chosen yet reads as the first section.
  const at = Math.max(
    0,
    all.findIndex((el) => el.hasAttribute("data-selected")),
  );
  const starts = all
    .map((el, i) => (i === 0 || groupOf(el) !== groupOf(all[i - 1]) ? i : -1))
    .filter((i) => i >= 0);
  const target = e.shiftKey
    ? ([...starts].reverse().find((i) => i < at) ?? starts[starts.length - 1])
    : (starts.find((i) => i > at) ?? starts[0]);
  for (const el of all) el.removeAttribute("data-selected");
  all[target].setAttribute("data-selected", "true");
  all[target].scrollIntoView({ block: "nearest" });
  paletteStore.setState({ ...paletteStore.getState(), selected: target });
}

/** A few records of one resource matching what was typed, named the way the record preview names them. */
async function findRecords(
  d: AnyResourceDescriptor,
  q: string,
): Promise<{ id: string; name: string; sub?: string; picture?: RecordPictureSpec }[]> {
  const { wire, query } = buildListWire(d, { page: 1, pageSize: RECORDS_PER_RESOURCE, search: q });
  const page = (await d.repository().findAll(query, wire)) as { data?: Record<string, unknown>[] };
  const plan = planFields(d);
  return (page.data ?? []).slice(0, RECORDS_PER_RESOURCE).map((row) => {
    const seed = toSeedRecord(row, plan);
    return { id: seed.id, name: seed.name, sub: seed.sub || undefined, picture: seed.picture };
  });
}

/**
 * Screens are matched here by their name; records come already matched by their resource's own search (an order
 * number, a SKU), so they are kept as the server answered.
 */
type PaletteAction = SpotlightActionData | SpotlightActionGroupData;

const isGroup = (a: PaletteAction): a is SpotlightActionGroupData => "group" in a;

/**
 * Screens are matched by name; records come already matched by their resource's own search (an order number, a
 * SKU), so they are kept as the server answered; with nothing typed there are none.
 */
export const paletteFilter: SpotlightFilterFunction = (query, actions) => {
  const q = query.trim().toLowerCase();
  const list = actions as PaletteAction[];
  if (!q) return list.filter((a) => !isGroup(a));
  return list.filter(
    (a) => isGroup(a) || filterGroup(query, { label: "", actions: [a], screens: true }).length > 0,
  );
};

/**
 * A trigger for the search palette: `input` draws the search box, `icon` a button for a header with no room for
 * one. With `withPalette`, it also mounts the palette (for a page that has no `SearchPalette` of its own). With
 * `fill`, the box takes the width of what holds it (a header bar's search column) instead of its own 360px.
 */
export function GlobalSearch({
  variant = "input",
  withPalette = false,
  fill = false,
}: {
  /** `box`: a button drawn as a search field (a sidebar's row of its own); it opens the palette like the others. */
  variant?: "input" | "icon" | "box";
  withPalette?: boolean;
  fill?: boolean;
}) {
  const t = useT();
  const touch = useTouch();
  if (variant === "box") {
    // The palette answers the platform's own key with K; a touch screen has no key to name.
    const mac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.userAgent);
    return (
      <>
        <UnstyledButton
          className={s.searchBox}
          aria-label={t("common.search")}
          aria-haspopup="dialog"
          onClick={openPalette}
        >
          <IconSearch size={16} stroke={1.5} />
          <span className={s.searchBoxText}>{t("shell.search.placeholder")}</span>
          {touch ? null : (
            <span className={s.searchBoxKeys} aria-hidden>
              <Kbd size="xs">{mac ? "⌘" : "Ctrl"}</Kbd>
              <Kbd size="xs">K</Kbd>
            </span>
          )}
        </UnstyledButton>
        {withPalette ? <SearchPalette /> : null}
      </>
    );
  }
  return (
    <>
      {variant === "icon" ? (
        <Tooltip label={t("shell.search.tooltip")} withArrow openDelay={300}>
          <ActionIcon
            variant="subtle"
            color="gray"
            size={36}
            radius={8}
            aria-label={t("common.search")}
            aria-haspopup="dialog"
            onClick={openPalette}
          >
            <IconSearch size={17} stroke={1.5} />
          </ActionIcon>
        </Tooltip>
      ) : (
        <TextInput
          readOnly
          role="searchbox"
          placeholder={t("shell.search.placeholder")}
          leftSection={<IconSearch size={16} stroke={1.5} />}
          rightSection={
            <Group gap={4} wrap="nowrap" mr="xs">
              <Kbd size="xs">Ctrl</Kbd>
              <Text size="xs" c="dimmed">
                +
              </Text>
              <Kbd size="xs">K</Kbd>
            </Group>
          }
          rightSectionWidth={rem(78)}
          onClick={openPalette}
          styles={{ input: { cursor: "pointer" } }}
          classNames={{ input: "bb-header-search" }}
          w={fill ? "100%" : 360}
          maw="100%"
        />
      )}

      {withPalette ? <SearchPalette /> : null}
    </>
  );
}
