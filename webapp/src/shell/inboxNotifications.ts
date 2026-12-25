import type { InboxText } from "@/shell/menus";

/** One notification in the bell's Notifications tab. */
export interface InboxNotification {
  key: string;
  title: string;
  body?: string;
  /** When it happened, an ISO date-time; said as "5m ago". */
  at?: string;
  unread: boolean;
  /**
   * The screen it opens: a route, or a function that finds the route when the row is clicked (a notification that
   * names a record by its number needs a read to learn the record's id). No value: the row only marks itself read.
   */
  to?: string | (() => Promise<string | undefined> | string | undefined);
  /** A kind the product tells its notifications apart by; the skeleton only hands it back to `toast`. */
  type?: string;
  /** Anything else the product keeps on the row for `toast`. */
  data?: unknown;
}

/** One read of the notifications: the latest page, newest first, and how many are unread in all. */
export interface InboxNotificationPage {
  items: readonly InboxNotification[];
  unread: number;
  total?: number;
}

/** A message the screen shows when a notification arrives while the app is open. */
export interface InboxNotificationToast {
  title: string;
  message?: string;
  /** The screen a click on the message opens; absent, a click only dismisses it. */
  to?: InboxNotification["to"];
  /**
   * Play the notification sound with the message. It plays only for a person who switched the sound on in this
   * browser (`@/lib/notificationSound`), and once however many messages arrive together.
   */
  sound?: boolean;
}

/**
 * Where the bell's Notifications tab reads from when the product's notifications are not a resource of the engine
 * (its own endpoints). The skeleton asks for the latest page on a timer, counts the unread on the bell, marks rows
 * read when they are clicked or on "Mark all as read", and tells the product when something new arrives.
 */
export interface InboxNotificationSource {
  /** The permission needed to read them; absent, anyone signed in. */
  permission?: string;
  /** Read the latest page. */
  load: () => Promise<InboxNotificationPage>;
  /** Mark the given notifications read; no keys means every one. */
  markRead: (keys?: readonly string[]) => Promise<void>;
  /** How often to read again while the tab is in front, in milliseconds. Default 30 seconds; 0 turns the timer off. */
  pollMs?: number;
  /** The screen with every notification, for "See all". Absent, the panel has no such link. */
  seeAllTo?: string;
  /** What "See all" calls them ("notifications"); absent, the engine's word. */
  plural?: InboxText;
  /**
   * Answer a message for a notification that arrived after the app opened and is still unread, or nothing for one
   * that needs no message. Notifications already there when the app opened are never announced.
   */
  toast?: (item: InboxNotification) => InboxNotificationToast | null | undefined;
}

let source: InboxNotificationSource | null = null;

/**
 * Give the bell's Notifications tab a source of the product's own. Without one the tab reads the product's
 * `notification` resource, or says there is nothing yet.
 *
 * ```ts
 * setInboxNotifications({ load, markRead, toast: (n) => (n.type === "order" ? { title: "New order" } : null) });
 * ```
 */
export function setInboxNotifications(next: InboxNotificationSource | null): void {
  source = next;
}

/** The product's own notification source, if it gave one. */
export const inboxNotificationSource = (): InboxNotificationSource | null => source;
