import type { ComponentType } from "react";
import { callerHolds, callerRuns } from "@/auth/callerGrants";
import { lockAppearance } from "@/lib/appearance";
import type { Locale } from "@/lib/i18n/core";

/**
 * The menus of the shell that a product fills in.
 *
 * Everything about the workspace sits in one menu, opened from its name at the top of the sidebar: first the
 * switcher entries (its details, shortcuts, the workspaces to switch to), then the workspace entries (its
 * settings and other actions). The user menu opens from the avatar at the foot of the icon rail. The skeleton
 * draws both and knows what neither holds: a product lists its own entries here. The user menu always starts
 * with the signed-in person and ends with Log out; a product that gives it nothing gets "My account" (from
 * `setAccountPath`, see `@/menu`).
 *
 * An entry the product means to have but has not built yet is marked `soon`: it shows, greyed out with a
 * "Soon" tag, and does nothing. A menu then shows the product's whole shape without an entry that leads
 * nowhere.
 */
export interface ShellMenuItem {
  /** Stable key, for React and tests. */
  key: string;
  label: string;
  /** A route inside the app. */
  to?: string;
  /** The route's search parameters, for an entry that opens a screen in a state (a dialog open, a tab chosen). */
  search?: Record<string, unknown>;
  /** An address outside the app, opened in the same tab (another host of the product, for instance). */
  href?: string;
  /** Opens `href` in a new tab, so a person reading help or starting a chat keeps their place in the app. */
  newTab?: boolean;
  /**
   * What choosing the entry does, in place of `to` and `href`: for a destination known only at the click, such
   * as another workspace's admin opened signed in (`openSignedIn` in `@/auth/handover`).
   */
  action?: () => void | Promise<void>;
  icon?: ComponentType<{ size?: number | string; stroke?: number }>;
  /** A second line under the label, such as the plan of a workspace. */
  description?: string;
  /** Marked as the current one (a tick), as the workspace you are in. */
  checked?: boolean;
  /** Planned and not built yet: shown greyed out with a "Soon" tag, and not clickable. */
  soon?: boolean;
  /** A submenu that opens beside the entry. */
  children?: ShellMenuEntry[];
  /**
   * A submenu read live by this React hook while the menu is open (the workspaces a person belongs to, from the
   * server). `children` stand in until it answers, and when it cannot.
   */
  useChildren?: () => ShellMenuEntry[] | undefined;
  /**
   * A live number beside the entry (orders waiting, chats unanswered), read by this React hook while the menu
   * is open; nothing shows when it answers zero or nothing.
   */
  useCount?: () => number | undefined;
  /** Shown only when this answers true, read each time the menu opens. */
  when?: () => boolean;
  /**
   * The permission needed to see the entry, asked of the signed-in person's grants each time the menu opens; an
   * entry with a submenu shows only while one of its entries does. Absent: nobody is kept out for that reason.
   * UX only: the server stays the authority.
   */
  permission?: string;
  /**
   * The module the entry belongs to: hidden when the store's session names the modules it runs
   * and this one is not among them. Absent: never hidden for that reason.
   */
  module?: string;
}

/** A line between groups of entries. */
export interface ShellMenuDivider {
  key: string;
  divider: true;
}

/** A quiet label over the entries that follow it, such as "Projects". */
export interface ShellMenuHeading {
  key: string;
  heading: string;
}

/** A block of facts that is read, not chosen: a title and a few lines, a line optionally a link. */
export interface ShellMenuCard {
  key: string;
  card: {
    title: string;
    lines: { key: string; text: string; href?: string; newTab?: boolean }[];
  };
}

export type ShellMenuEntry = ShellMenuItem | ShellMenuDivider | ShellMenuHeading | ShellMenuCard;

export const isDivider = (e: ShellMenuEntry): e is ShellMenuDivider => "divider" in e;
export const isHeading = (e: ShellMenuEntry): e is ShellMenuHeading => "heading" in e;
export const isCard = (e: ShellMenuEntry): e is ShellMenuCard => "card" in e;
/** An entry a person can choose (or see as planned), as opposed to a divider, a heading or a card. */
export const isItem = (e: ShellMenuEntry): e is ShellMenuItem =>
  !isDivider(e) && !isHeading(e) && !isCard(e);

/** A menu's entries, or a function that answers them when the menu opens (for a label known only at run time). */
export type ShellMenuSource = ShellMenuEntry[] | (() => ShellMenuEntry[]);

let languageChoice = true;

/**
 * Whether the person's menu offers a Language entry (English, Bahasa Indonesia), kept in their browser. On by
 * default, so every webapp from the skeleton has it; a product with one fixed language turns it off.
 */
export function setLanguageChoice(on: boolean): void {
  languageChoice = on;
}

/** Whether the person's menu offers the Language entry now. */
export const languageChoiceOn = (): boolean => languageChoice;

let logoutConfirm = false;

/**
 * Whether Log out asks first ("Log out? You will need to sign in again…", words in `shell.user.logoutConfirm.*`).
 * Off by default: Log out signs out at once. A product whose people share a device, or whose design asks for it,
 * turns it on.
 */
export function setLogoutConfirm(on: boolean): void {
  logoutConfirm = on;
}

/** Whether Log out asks first now. */
export const logoutConfirmOn = (): boolean => logoutConfirm;

/**
 * How the head of the person's menu reads, beyond their name and email.
 *
 * - `badge`: a short chip under the email, worked out from the signed-in person: their role, and where they work
 *   when the product knows it ("Store admin · Downtown"). Answering nothing draws no chip.
 * - `logout`: `plain` (the default) or `danger`, Log out in red, apart from the person's own entries.
 */
export interface UserMenuLook {
  badge?: (user: { roles: readonly string[]; name: string; email: string }) => string | undefined;
  logout: "plain" | "danger";
}

let userMenuLook: UserMenuLook = { logout: "plain" };

/** Choose how the head of the person's menu reads; the options not given keep the skeleton's default. */
export function setUserMenuLook(next: Partial<UserMenuLook>): void {
  userMenuLook = { logout: "plain", ...next };
}

/** How the head of the person's menu reads, as the product chose. */
export const userMenuLookOf = (): UserMenuLook => userMenuLook;

/** A word the inbox shows, as one text for every language or one per language. */
export type InboxText = string | Partial<Record<Locale, string>>;

/** The words of the inbox a product names itself. */
export interface InboxLabels {
  /**
   * What the "Messages" tab is called. The tab reads the product's chat, conversation or message resource, which
   * a product may know by another name ("Chat", "Customer chats"). Absent, the tab reads "Messages".
   */
  messages?: InboxText;
}

let inboxLabels: InboxLabels = {};

/**
 * Name the inbox's tabs. Merges with names given before, so a product can call it once per language or once for
 * all of them. The tab itself stays: it shows the product's message resource, or says there is nothing yet.
 *
 * ```ts
 * setInboxLabels({ messages: { en: "Chats", id: "Obrolan" } });
 * setInboxLabels({ messages: "Chat" });
 * ```
 */
export function setInboxLabels(labels: InboxLabels): void {
  inboxLabels = { ...inboxLabels, ...labels };
}

/** The name given for an inbox tab in a language, if any. */
export function inboxLabel(key: keyof InboxLabels, locale: Locale): string | undefined {
  const given = inboxLabels[key];
  if (typeof given === "string") return given || undefined;
  return given?.[locale] || undefined;
}

/** Forget every name given with `setInboxLabels`, and any messages source (test seam). */
export function resetInboxLabels(): void {
  inboxLabels = {};
  inboxMessages = null;
}

/** One conversation in the inbox's messages tab: who or what it is, its last line, and where it opens. */
export interface InboxItem {
  key: string;
  title: string;
  /** The last line of it, one or two lines in the panel. */
  body?: string;
  /** When it last moved, an ISO date-time; said as "5m ago". */
  at?: string;
  /** Something in it waits to be read: the row is marked. */
  unread?: boolean;
  /** The screen it opens. */
  to: string;
}

/** What a messages source's hook answers while the panel is open. */
export interface InboxFeed {
  /** The latest few, newest first; undefined while they load. */
  items: readonly InboxItem[] | undefined;
  /** How many there are in all, for "See all (n)". */
  total?: number;
  loading?: boolean;
  /** Set when they could not be read. */
  error?: unknown;
}

/**
 * Where the inbox's messages tab reads from when the product's chat is not a resource of the engine (its own
 * endpoints): a hook that answers the latest conversations, and the screen that holds them all. The hook is
 * called only while the panel is open, and only for a person who holds `permission`.
 */
export interface InboxMessageSource {
  useFeed: () => InboxFeed;
  /** The screen with every conversation, for "See all". */
  seeAllTo: string;
  /** What "See all" calls them ("chats"); absent, "messages". */
  plural?: InboxText;
  /** The permission needed to read them; absent, anyone signed in. */
  permission?: string;
}

let inboxMessages: InboxMessageSource | null = null;

/**
 * Give the inbox's messages tab a source of the product's own. Without one the tab reads the product's message
 * resource (a resource named message, conversation, chat or thread), or says there is nothing yet.
 *
 * ```ts
 * setInboxMessages({ useFeed: useLatestChats, seeAllTo: "/chat/chat", plural: "chats" });
 * ```
 */
export function setInboxMessages(source: InboxMessageSource | null): void {
  inboxMessages = source;
}

/** The product's own messages source, if it gave one. */
export const inboxMessageSource = (): InboxMessageSource | null => inboxMessages;

/**
 * How the bell says something is unread. `dot` (the default): a small dot, and how much is told inside the panel.
 * `count`: a red number, the unread notifications plus what `useExtra` adds (a product's unread chats, whose tab sits
 * in the same panel). The notifications are counted among the latest ten the panel reads, unless the product gives
 * `useNotifications`, its own count of them (a service endpoint), which counts them all and replaces that read. Both
 * are React hooks, called on every render of the bell.
 */
export interface InboxBadge {
  style: "dot" | "count";
  useNotifications?: () => number | undefined;
  useExtra?: () => number | undefined;
}

let inboxBadgeChoice: InboxBadge = { style: "dot" };

/** Choose how the bell says something is unread (`InboxBadge`). */
export function setInboxBadge(badge: InboxBadge): void {
  inboxBadgeChoice = badge;
}

/**
 * What the bell opens, drawn by the product instead of the skeleton's two tabs (notifications and messages): a
 * component given `onClose` (call it when a row leads somewhere) and `sheet` (true when it fills a phone's screen).
 * The bell, its number and the popover or phone sheet around it stay the skeleton's. `null` restores the default.
 */
export type InboxPanel = ComponentType<{ onClose: () => void; sheet: boolean }>;

let inboxPanelChoice: InboxPanel | null = null;

/** Draw the bell's panel with the product's own component (`InboxPanel`). */
export function setInboxPanel(panel: InboxPanel | null): void {
  inboxPanelChoice = panel;
}

/** The product's own bell panel, if it gave one. */
export const inboxPanel = (): InboxPanel | null => inboxPanelChoice;

/** How the bell says something is unread, as the product chose. */
export const inboxBadge = (): InboxBadge => inboxBadgeChoice;

let appearanceChoice = true;

/**
 * Whether the person's menu offers an Appearance entry (System, Light, Dark), kept in their browser. On by default,
 * so every webapp from the skeleton has it; a product with a light-only design turns it off, and the interface
 * then stays light whatever a browser holds or the device is set to.
 */
export function setAppearanceChoice(on: boolean): void {
  appearanceChoice = on;
  lockAppearance(!on);
}

/** Whether the person's menu offers the Appearance entry now. */
export const appearanceChoiceOn = (): boolean => appearanceChoice;

let workspace: ShellMenuSource = [];
let user: ShellMenuSource = [];
let switcher: ShellMenuSource = [];

const read = (source: ShellMenuSource): ShellMenuEntry[] =>
  typeof source === "function" ? source() : source;

/** The workspace's actions (its settings, members, billing), in order, under the switcher entries in its menu. */
export function setWorkspaceMenu(entries: ShellMenuSource): void {
  workspace = entries;
}

/** The entries of the user menu, between the person and Log out. Without any, it offers "My account". */
export function setUserMenu(entries: ShellMenuSource): void {
  user = entries;
}

/**
 * The first entries of the menu under the sidebar's title (the workspace's name): its details, shortcuts to
 * what waits in it, and the workspaces to switch to. With neither these nor workspace entries, the title is
 * plain text.
 */
export function setSwitcherMenu(entries: ShellMenuSource): void {
  switcher = entries;
}

/** Whether the signed-in person holds the entry's permission and the store runs its module. */
function mayShow(e: ShellMenuItem): boolean {
  if (e.permission && !callerHolds(e.permission)) return false;
  return !e.module || callerRuns(e.module);
}

/**
 * The entries that apply now: conditions and permissions are read, an empty submenu goes, and a divider shows only between
 * two groups (never first, last or twice in a row), so hiding an entry never leaves a stray line.
 */
export function visibleEntries(entries: ShellMenuEntry[]): ShellMenuEntry[] {
  const kept = entries
    // Permission and module first: a `when` that asks the server is never read for an entry the caller may not use.
    .filter((e) => !isItem(e) || (mayShow(e) && (e.when ? e.when() : true)))
    .map((e) => (!isItem(e) || !e.children ? e : { ...e, children: visibleEntries(e.children) }))
    .filter((e) => !isItem(e) || !e.children || e.children.length > 0 || e.soon || e.useChildren);
  const out: ShellMenuEntry[] = [];
  for (const e of kept) {
    // A divider follows an entry, never another divider, and never opens the menu.
    if (isDivider(e) && (out.length === 0 || isDivider(out[out.length - 1]))) continue;
    out.push(e);
  }
  // Nor closes it.
  while (out.length > 0 && isDivider(out[out.length - 1])) out.pop();
  return out;
}

/** The workspace menu's entries that apply now. */
export const workspaceMenu = (): ShellMenuEntry[] => visibleEntries(read(workspace));

/** The whole menu under the sidebar's title: the switcher entries, a line, then the workspace entries. */
export const titleMenu = (): ShellMenuEntry[] =>
  visibleEntries([...read(switcher), { key: "bb-title-split", divider: true }, ...read(workspace)]);

/** The user menu's entries that apply now; empty when the product gave none (the shell then offers its own). */
export const userMenu = (): ShellMenuEntry[] => visibleEntries(read(user));

/** The switcher entries that apply now. */
export const switcherMenu = (): ShellMenuEntry[] => visibleEntries(read(switcher));
