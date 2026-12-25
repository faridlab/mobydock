import { notifications } from "@mantine/notifications";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type ToOptions, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect } from "react";
import { useAuth } from "@/auth/AuthProvider";
import { playNotificationSound } from "@/lib/notificationSound";
import {
  type InboxNotification,
  type InboxNotificationPage,
  type InboxNotificationSource,
  inboxNotificationSource,
} from "@/shell/inboxNotifications";

const QUERY_KEY = ["inbox", "notifications"] as const;
const DEFAULT_POLL_MS = 30_000;
/** At most this many arrivals get a message at once; a burst after a long absence would bury the screen. */
const MAX_TOASTS = 3;

/**
 * The keys already known to this page, so a notification is announced once however many bells are drawn. They belong
 * to the person who was signed in when they were read: another person signing in on the same page starts again.
 */
let known: { owner: string | null; keys: Set<string> } | null = null;

/** Forget what was announced (test seam). */
export function resetInboxAnnounced(): void {
  known = null;
}

/** Resolve a row's address (a route, or a function that finds it) and open it. */
export async function resolveTo(to: InboxNotification["to"]): Promise<string | undefined> {
  return typeof to === "function" ? await to() : to;
}

/** The source the caller may read, if the product gave one. */
export function useNotificationSource(): InboxNotificationSource | undefined {
  const { can } = useAuth();
  const source = inboxNotificationSource();
  return source && (!source.permission || can(source.permission)) ? source : undefined;
}

/** The cached page with the given rows marked read (all of them when no keys). */
function withRead(page: InboxNotificationPage, keys?: readonly string[]): InboxNotificationPage {
  const mark = (item: InboxNotification) => !keys || keys.includes(item.key);
  const items = page.items.map((item) =>
    item.unread && mark(item) ? { ...item, unread: false } : item,
  );
  const flipped = page.items.filter((item) => item.unread && mark(item)).length;
  const unread = keys ? Math.max(0, page.unread - flipped) : 0;
  return { ...page, items, unread };
}

export interface InboxNotificationsState {
  source: InboxNotificationSource | undefined;
  items: readonly InboxNotification[];
  unread: number;
  total: number | undefined;
  loading: boolean;
  failed: boolean;
  /** Mark these read (no keys: all of them). */
  markRead: (keys?: readonly string[]) => void;
  /** Open a row: mark it read and go to its screen (its own, or the given one), if there is one. */
  open: (item: InboxNotification, to?: InboxNotification["to"]) => Promise<void>;
}

/**
 * The product's notifications, read on a timer that rests while the tab is hidden (TanStack Query stops an interval
 * in a background tab and reads again when it returns), with the unread count, the read marks, and a message for
 * what arrives while the app is open. Called by every bell on the page; the read is shared and each notification is
 * announced once.
 */
export function useInboxNotifications(): InboxNotificationsState {
  const source = useNotificationSource();
  const owner = useAuth().user?.id ?? null;
  const client = useQueryClient();
  const navigate = useNavigate();

  const query = useQuery({
    queryKey: QUERY_KEY,
    queryFn: () => (source as InboxNotificationSource).load(),
    enabled: Boolean(source),
    refetchInterval: source?.pollMs === 0 ? false : (source?.pollMs ?? DEFAULT_POLL_MS),
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
  });

  const mark = useMutation({
    mutationFn: (keys?: readonly string[]) => (source as InboxNotificationSource).markRead(keys),
    onMutate: async (keys) => {
      await client.cancelQueries({ queryKey: QUERY_KEY });
      const before = client.getQueryData<InboxNotificationPage>(QUERY_KEY);
      if (before) client.setQueryData(QUERY_KEY, withRead(before, keys));
      return { before };
    },
    onError: (_error, _keys, context) => {
      if (context?.before) client.setQueryData(QUERY_KEY, context.before);
    },
    onSettled: () => client.invalidateQueries({ queryKey: QUERY_KEY }),
  });

  const go = useCallback(
    async (to: InboxNotification["to"]) => {
      const path = await resolveTo(to);
      if (path) navigate({ to: path as ToOptions["to"] });
    },
    [navigate],
  );

  const markRead = useCallback((keys?: readonly string[]) => mark.mutate(keys), [mark.mutate]);
  const open = useCallback(
    async (item: InboxNotification, to: InboxNotification["to"] = item.to) => {
      if (item.unread) markRead([item.key]);
      if (to) await go(to);
    },
    [markRead, go],
  );

  useEffect(() => {
    if (!source || !query.data) return;
    announce(query.data.items, source, open, owner);
  }, [source, query.data, open, owner]);

  return {
    source,
    items: query.data?.items ?? [],
    unread: query.data?.unread ?? 0,
    total: query.data?.total,
    loading: query.isLoading,
    failed: query.isError && !query.data,
    markRead,
    open,
  };
}

/**
 * Show the product's message for each unread notification not seen before. The first read of a page, and the first
 * read for a different signed-in person, only learns what is there; messages are for what arrives afterwards.
 */
function announce(
  items: readonly InboxNotification[],
  source: InboxNotificationSource,
  open: (item: InboxNotification, to?: InboxNotification["to"]) => Promise<void>,
  owner: string | null,
): void {
  if (known === null || known.owner !== owner) {
    known = { owner, keys: new Set(items.map((item) => item.key)) };
    return;
  }
  const seen = known.keys;
  const fresh = items.filter((item) => !seen.has(item.key));
  for (const item of fresh) seen.add(item.key);
  if (!source.toast) return;

  let shown = 0;
  let sound = false;
  for (const item of [...fresh].reverse()) {
    if (!item.unread || shown >= MAX_TOASTS) continue;
    const toast = source.toast(item);
    if (!toast) continue;
    shown += 1;
    sound ||= toast.sound === true;
    notifications.show({
      id: `inbox-${item.key}`,
      title: toast.title,
      message: toast.message ?? "",
      autoClose: 8000,
      withBorder: true,
      style: toast.to ? { cursor: "pointer" } : undefined,
      onClick: toast.to
        ? () => {
            notifications.hide(`inbox-${item.key}`);
            void open(item, toast.to);
          }
        : undefined,
    });
  }
  if (sound) playNotificationSound();
}
