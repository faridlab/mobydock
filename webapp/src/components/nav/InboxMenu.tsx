import {
  ActionIcon,
  Anchor,
  Box,
  Center,
  Divider,
  Drawer,
  Group,
  Indicator,
  Loader,
  Popover,
  type PopoverProps,
  ScrollArea,
  Tabs,
  Text,
  ThemeIcon,
  UnstyledButton,
} from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";
import { IconBell, IconChecks, IconMail } from "@tabler/icons-react";
import { useQuery } from "@tanstack/react-query";
import { type ToOptions, useNavigate } from "@tanstack/react-router";
import { forwardRef, useEffect, useMemo, useState } from "react";
import { useAuth } from "@/auth/AuthProvider";
import { EmptyState } from "@/components/primitives";
import { resourceLabels } from "@/crud/labels";
import { allResources, getResource } from "@/crud/registry";
import type { AnyResourceDescriptor } from "@/crud/types";
import { useResourceAccess } from "@/crud/useResourceAccess";
import { getLocale, type Translate, useT } from "@/lib/i18n";
import { type InboxNotification, inboxNotificationSource } from "@/shell/inboxNotifications";
import {
  type InboxItem,
  type InboxMessageSource,
  inboxBadge,
  inboxLabel,
  inboxMessageSource,
  inboxPanel,
} from "@/shell/menus";
import classes from "./inboxMenu.module.css";
import { type InboxNotificationsState, useInboxNotifications } from "./useInboxNotifications";

/** The width under which the inbox opens as a sheet over the whole screen: a phone held upright. */
export const INBOX_SHEET_QUERY = "(max-width: 639.98px)";

/** First registered resource matching a candidate name (exact or `-suffix`). */
function resolveResource(candidates: string[]): AnyResourceDescriptor | undefined {
  const all = allResources();
  for (const c of candidates) {
    const exact = getResource(c);
    if (exact) return exact;
    const match = all.find((r) => r.name === c || r.name.endsWith(`-${c}`));
    if (match) return match;
  }
  return undefined;
}

type Row = Record<string, unknown>;

/** Notifications/messages carry different shapes across modules — read defensively. */
const isUnread = (r: Row): boolean =>
  r.is_read === false || (r.is_read === undefined && r.read_at == null && r.status !== "read");

const str = (v: unknown): string => (typeof v === "string" ? v : "");

/** Compact relative time: `now`, `5m ago`, `2h ago`, `3d ago`, `4w ago`, `5mo ago`, `1y ago`. */
function timeAgo(t: Translate, iso?: unknown): string {
  if (typeof iso !== "string") return "";
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "";
  const sec = Math.max(0, Math.round((Date.now() - then) / 1000));
  const units = [
    ["shell.inbox.ago.y", 31536000],
    ["shell.inbox.ago.mo", 2592000],
    ["shell.inbox.ago.w", 604800],
    ["shell.inbox.ago.d", 86400],
    ["shell.inbox.ago.h", 3600],
    ["shell.inbox.ago.m", 60],
  ] as const;
  for (const [key, s] of units) {
    if (sec >= s) return t(key, { n: Math.floor(sec / s) });
  }
  return t("shell.inbox.now");
}

/**
 * The bell opens a tabbed panel (Notifications / Messages). Each tab shows the
 * latest 10 records for its resource with a "see all" link to the full list.
 * Targets are resolved against the registry because the entity names are
 * module-namespaced (e.g. `<module>-notification`).
 */
/** `position` is where the panel opens: below the bell in a header, beside it on the icon rail. */
export function InboxMenu({
  position = "bottom-end",
}: {
  position?: PopoverProps["position"];
} = {}) {
  // A product whose notifications have endpoints of its own (`setInboxNotifications`) has them read here, so the
  // bell knows the count with the panel closed and a notification that arrives is announced. The read needs the
  // query client, which a bell without such a source never asks for.
  return inboxNotificationSource() ? (
    <SourcedInboxMenu position={position} />
  ) : (
    <InboxBell position={position} feed={NO_SOURCE} />
  );
}

/** What the bell is given when the product has no notification source. */
const NO_SOURCE: InboxNotificationsState = {
  source: undefined,
  items: [],
  unread: 0,
  total: undefined,
  loading: false,
  failed: false,
  markRead: () => {},
  open: async () => {},
};

function SourcedInboxMenu({ position }: { position: PopoverProps["position"] }) {
  const feed = useInboxNotifications();
  return <InboxBell position={position} feed={feed} />;
}

function InboxBell({
  position,
  feed,
}: {
  position: PopoverProps["position"];
  feed: InboxNotificationsState;
}) {
  const [opened, setOpened] = useState(false);
  const [unread, setUnread] = useState(0);
  const t = useT();
  // On a phone the panel is a sheet over the whole screen: a popover beside the bell has no room there.
  const phone =
    useMediaQuery(INBOX_SHEET_QUERY, false, { getInitialValueInEffect: false }) ?? false;

  // A tab whose resource the caller may not read (or whose module the store does not run) is empty, and its
  // list is never asked: the service would only answer 403.
  const { readable } = useResourceAccess();
  const notifFound = useMemo(() => resolveResource(["notification"]), []);
  const msgFound = useMemo(
    () => resolveResource(["message", "conversation", "chat", "thread"]),
    [],
  );
  const notifRes = readable(notifFound) ? notifFound : undefined;
  const msgRes = readable(msgFound) ? msgFound : undefined;
  // A product whose chat has endpoints of its own gives the tab its own source instead of a resource.
  const { can } = useAuth();
  const source = inboxMessageSource();
  const msgSource = source && (!source.permission || can(source.permission)) ? source : undefined;
  const close = () => setOpened(false);
  const sourced = feed.source !== undefined;

  // A product may have the bell say how many (`setInboxBadge`); the count reads in a part of its own, so a bell
  // drawn with the dot asks the server for nothing.
  const counting = inboxBadge().style === "count";
  const bell = counting ? (
    <CountedBell
      notifRes={notifRes}
      sourceUnread={sourced ? feed.unread : undefined}
      onClick={() => setOpened((o) => !o)}
    />
  ) : (
    // A small dot says something is unread; how much is told inside the panel.
    <Indicator color="blue" size={7} disabled={(sourced ? feed.unread : unread) === 0} offset={7}>
      <ActionIcon
        variant="subtle"
        color="gray"
        size="lg"
        aria-label={t("shell.inbox.label")}
        onClick={() => setOpened((o) => !o)}
      >
        <IconBell size={20} stroke={1.5} />
      </ActionIcon>
    </Indicator>
  );

  // A product that draws its own panel (`setInboxPanel`) gets the popover or the phone sheet around it.
  const OwnPanel = inboxPanel();
  const content = OwnPanel ? (
    <OwnPanel onClose={close} sheet={phone} />
  ) : (
    <Tabs defaultValue="notifications">
      <Tabs.List grow>
        <Tabs.Tab value="notifications" leftSection={<IconBell size={16} stroke={1.5} />}>
          {t("shell.inbox.notifications")}
        </Tabs.Tab>
        <Tabs.Tab value="messages" leftSection={<IconMail size={16} stroke={1.5} />}>
          {inboxLabel("messages", getLocale()) ?? t("shell.inbox.messages")}
        </Tabs.Tab>
      </Tabs.List>

      <Tabs.Panel value="notifications">
        {sourced ? (
          <SourceNotifications feed={feed} onClose={close} sheet={phone} />
        ) : notifRes ? (
          <Feed
            descriptor={notifRes}
            kind="notification"
            onUnread={setUnread}
            onClose={close}
            sheet={phone}
          />
        ) : (
          <Empty kind="notification" />
        )}
      </Tabs.Panel>

      <Tabs.Panel value="messages">
        {msgSource ? (
          <SourceFeed source={msgSource} onClose={close} sheet={phone} />
        ) : msgRes ? (
          <Feed descriptor={msgRes} kind="message" onClose={close} sheet={phone} />
        ) : (
          <Empty kind="message" />
        )}
      </Tabs.Panel>
    </Tabs>
  );

  if (phone) {
    return (
      <>
        {bell}
        <Drawer
          opened={opened}
          onClose={close}
          position="bottom"
          size="100%"
          title={t("shell.inbox.label")}
          classNames={{ content: classes.sheet, body: classes.sheetBody }}
          data-inbox-sheet
        >
          {content}
        </Drawer>
      </>
    );
  }

  return (
    <Popover
      opened={opened}
      onChange={setOpened}
      // A product's own panel takes a little more room, as a notification list with a line of detail needs.
      width={OwnPanel ? "min(400px, calc(100vw - 16px))" : "min(380px, calc(100vw - 16px))"}
      position={position}
      shadow="md"
      radius="md"
    >
      <Popover.Target>{bell}</Popover.Target>
      <Popover.Dropdown p={0}>{content}</Popover.Dropdown>
    </Popover>
  );
}

/**
 * The bell with its number (`InboxBadge.style: "count"`): the unread notifications (the product's own count when it
 * gives one, else those among the latest, read with the panel's own query so opening it costs nothing more), plus
 * what the product adds (its unread chats). The number
 * is a red pill ringed in the page's white over the top-right corner of an outlined square button.
 */
const CountedBell = forwardRef<
  HTMLDivElement,
  {
    notifRes: AnyResourceDescriptor | undefined;
    /** The unread count of a product's own notification source, which replaces every other read. */
    sourceUnread?: number;
    onClick: () => void;
  }
>(function CountedBell({ notifRes, sourceUnread, onClick, ...target }, ref) {
  const t = useT();
  const badge = inboxBadge();
  const useExtra = badge.useExtra ?? noExtra;
  const useNotifications = badge.useNotifications ?? noExtra;
  const extra = useExtra() ?? 0;
  const counted = useNotifications();
  const own = Boolean(badge.useNotifications);
  // Without the product's own count, the unread among the latest ten the panel reads.
  const sourced = sourceUnread !== undefined;
  const latest = useQuery({
    ...feedQuery(notifRes),
    enabled: Boolean(notifRes) && !own && !sourced,
  });
  const notifUnread = sourced
    ? sourceUnread
    : own
      ? (counted ?? 0)
      : ((latest.data?.data ?? []) as Row[]).filter(isUnread).length;
  const count = notifUnread + extra;
  return (
    <Indicator
      color="var(--bb-bad-fill)"
      size={18}
      offset={2}
      label={count > 99 ? "99+" : count}
      disabled={count === 0}
      styles={{
        indicator: {
          fontSize: 12,
          fontWeight: 600,
          padding: "1px 5px",
          border: "2px solid var(--bb-surface)",
          boxSizing: "content-box",
        },
      }}
      data-inbox-count={count}
      ref={ref}
      {...target}
    >
      <ActionIcon
        variant="default"
        size={38}
        radius="var(--bb-r-sm)"
        aria-label={count ? t("shell.inbox.labelCount", { count }) : t("shell.inbox.label")}
        onClick={onClick}
      >
        <IconBell size={20} stroke={1.5} />
      </ActionIcon>
    </Indicator>
  );
});

/** A bell that counts nothing of the product's own adds nothing. */
const noExtra = (): number | undefined => undefined;

/**
 * The inbox's read of a resource: full rows straight from the repository port (no `fields=` projection), since the
 * inbox needs title, body and time, which the entity's list projection would otherwise strip. Newest first, capped
 * at 10. The panel and the bell's count share it.
 */
function feedQuery(descriptor: AnyResourceDescriptor | undefined) {
  const sortField = descriptor?.dateFilterField ?? "created_at";
  return {
    queryKey: [descriptor?.name ?? "", "inbox", sortField],
    queryFn: async (): Promise<{ data: Row[]; total?: number }> =>
      descriptor
        ? ((await descriptor
            .repository()
            .findAll({ page: 1, limit: 10 }, { [`${sortField}[orderby]`]: "desc" })) as {
            data: Row[];
            total?: number;
          })
        : { data: [] },
  };
}

function Feed({
  descriptor,
  kind,
  onUnread,
  onClose,
  sheet = false,
}: {
  descriptor: AnyResourceDescriptor;
  kind: "notification" | "message";
  onUnread?: (n: number) => void;
  onClose: () => void;
  /** Drawn in the phone's full-screen sheet, where the list takes the screen's height. */
  sheet?: boolean;
}) {
  const navigate = useNavigate();
  const t = useT();
  const sortField = descriptor.dateFilterField ?? "created_at";

  const query = useQuery(feedQuery(descriptor));

  const rows = (query.data?.data ?? []) as Row[];
  const total = query.data?.total ?? 0;
  const unread = useMemo(() => rows.filter(isUnread).length, [rows]);

  useEffect(() => {
    onUnread?.(unread);
  }, [unread, onUnread]);

  const go = (path: string) => {
    navigate({ to: path as ToOptions["to"] });
    onClose();
  };

  const items: InboxItem[] = rows.map((r) => ({
    key: str(r.id),
    title: str(r.title) || str(r.subject) || resourceLabels(descriptor).singular,
    body: str(r.body) || str(r.message) || str(r.content),
    at: str(r[sortField]) || undefined,
    unread: isUnread(r),
    to: str(r.id) ? `/${descriptor.name}/${str(r.id)}` : "",
  }));

  return (
    <FeedList
      kind={kind}
      items={items}
      loading={query.isLoading}
      sheet={sheet}
      go={go}
      seeAll={() => go(`/${descriptor.name}`)}
      seeAllText={t(total > 0 ? "shell.inbox.seeAllCount" : "shell.inbox.seeAll", {
        plural: resourceLabels(descriptor).plural.toLowerCase(),
        count: total,
      })}
    />
  );
}

/** The messages tab read from the product's own source (`setInboxMessages`), for a chat that is not a resource. */
function SourceFeed({
  source,
  onClose,
  sheet,
}: {
  source: InboxMessageSource;
  onClose: () => void;
  sheet: boolean;
}) {
  const navigate = useNavigate();
  const t = useT();
  const feed = source.useFeed();
  const go = (path: string) => {
    navigate({ to: path as ToOptions["to"] });
    onClose();
  };
  const given = source.plural;
  const plural =
    (typeof given === "string" ? given : given?.[getLocale()]) ||
    t("shell.inbox.messages").toLowerCase();
  const total = feed.total ?? 0;
  return (
    <FeedList
      kind="message"
      items={feed.items ?? []}
      loading={feed.loading || feed.items === undefined}
      failed={Boolean(feed.error)}
      sheet={sheet}
      go={go}
      seeAll={() => go(source.seeAllTo)}
      seeAllText={t(total > 0 ? "shell.inbox.seeAllCount" : "shell.inbox.seeAll", {
        plural,
        count: total,
      })}
    />
  );
}

/** The notifications tab read from the product's own source (`setInboxNotifications`). */
function SourceNotifications({
  feed,
  onClose,
  sheet,
}: {
  feed: InboxNotificationsState;
  onClose: () => void;
  sheet: boolean;
}) {
  const navigate = useNavigate();
  const t = useT();
  const source = feed.source;
  if (!source) return null;
  const given = source.plural;
  const plural =
    (typeof given === "string" ? given : given?.[getLocale()]) ||
    t("shell.inbox.notifications").toLowerCase();
  const total = feed.total ?? 0;
  const items: InboxItem[] = feed.items.map((n) => ({
    key: n.key,
    title: n.title,
    body: n.body,
    at: n.at,
    unread: n.unread,
    to: "",
  }));
  const byKey = new Map<string, InboxNotification>(feed.items.map((n) => [n.key, n]));
  const seeAllTo = source.seeAllTo;
  return (
    <FeedList
      kind="notification"
      items={items}
      loading={feed.loading}
      failed={feed.failed}
      sheet={sheet}
      go={() => {}}
      onOpen={(item) => {
        const row = byKey.get(item.key);
        if (!row) return;
        // The panel closes when the row leads somewhere; a row that only marks itself read stays in view.
        if (row.to) onClose();
        void feed.open(row);
      }}
      markAll={
        feed.unread > 0
          ? { label: t("shell.inbox.markAllRead"), onClick: () => feed.markRead() }
          : undefined
      }
      seeAll={
        seeAllTo
          ? () => {
              navigate({ to: seeAllTo as never });
              onClose();
            }
          : undefined
      }
      seeAllText={t(total > 0 ? "shell.inbox.seeAllCount" : "shell.inbox.seeAll", {
        plural,
        count: total,
      })}
    />
  );
}

/** The rows of a tab, newest first, each opening what it is about, and "See all" under them. */
function FeedList({
  kind,
  items,
  loading,
  failed = false,
  sheet,
  go,
  onOpen,
  markAll,
  seeAll,
  seeAllText,
}: {
  kind: "notification" | "message";
  items: readonly InboxItem[];
  loading: boolean;
  failed?: boolean;
  sheet: boolean;
  go: (path: string) => void;
  /** Takes a row's click in place of `go`: a row that does more than navigate (marks itself read). */
  onOpen?: (item: InboxItem) => void;
  /** A row of its own above the list, for an action on all of them ("Mark all as read"). */
  markAll?: { label: string; onClick: () => void };
  /** Absent, there is no "See all" under the list. */
  seeAll?: () => void;
  seeAllText: string;
}) {
  const t = useT();
  const Icon = kind === "message" ? IconMail : IconBell;
  return (
    <>
      {markAll && (
        <Group
          justify="flex-end"
          px="sm"
          py={6}
          style={{ borderBottom: "1px solid var(--mantine-color-default-border)" }}
        >
          <Anchor
            component="button"
            type="button"
            size="sm"
            fw={500}
            onClick={markAll.onClick}
            style={{ display: "inline-flex", alignItems: "center", gap: 4 }}
          >
            <IconChecks size={16} stroke={1.5} />
            {markAll.label}
          </Anchor>
        </Group>
      )}
      <ScrollArea.Autosize
        mah={sheet ? "calc(100dvh - 190px)" : 360}
        classNames={{ content: classes.listContent }}
      >
        {failed ? (
          <Text size="sm" c="dimmed" ta="center" py="lg" px="sm" role="alert">
            {t(kind === "notification" ? "shell.inbox.failedNotifications" : "shell.inbox.failed")}
          </Text>
        ) : loading ? (
          <Center py="xl">
            <Loader size="sm" />
          </Center>
        ) : items.length === 0 ? (
          <Empty kind={kind} />
        ) : (
          items.map((item) => {
            const unreadRow = Boolean(item.unread);
            return (
              <UnstyledButton
                key={item.key}
                onClick={() => (onOpen ? onOpen(item) : item.to && go(item.to))}
                display="block"
                w="100%"
                px="sm"
                py={sheet ? 12 : "xs"}
                style={{
                  borderBottom: "1px solid var(--mantine-color-default-border)",
                  backgroundColor: unreadRow ? "var(--mantine-color-brand-light)" : undefined,
                }}
              >
                <Group gap="sm" wrap="nowrap" align="flex-start">
                  <ThemeIcon variant="light" color={unreadRow ? "brand" : "gray"} radius="xl">
                    <Icon size={16} stroke={1.5} />
                  </ThemeIcon>
                  <Box style={{ minWidth: 0, flex: 1 }}>
                    <Group justify="space-between" gap="xs" wrap="nowrap">
                      <Text
                        size="sm"
                        fw={unreadRow ? 600 : 500}
                        truncate
                        style={{ minWidth: 0, flex: 1 }}
                      >
                        {item.title}
                      </Text>
                      <Group gap={6} wrap="nowrap" style={{ flexShrink: 0 }}>
                        <Text size="xs" c="dimmed">
                          {timeAgo(t, item.at)}
                        </Text>
                        {unreadRow && (
                          <span
                            className={classes.unreadDot}
                            role="img"
                            aria-label={t("shell.inbox.unread")}
                          />
                        )}
                      </Group>
                    </Group>
                    {item.body && (
                      <Text size="xs" c="dimmed" lineClamp={2}>
                        {item.body}
                      </Text>
                    )}
                  </Box>
                </Group>
              </UnstyledButton>
            );
          })
        )}
      </ScrollArea.Autosize>

      {seeAll && (
        <>
          <Divider />
          <Center py={8}>
            <Anchor component="button" type="button" size="sm" fw={500} onClick={seeAll}>
              {seeAllText}
            </Anchor>
          </Center>
        </>
      )}
    </>
  );
}

function Empty({ kind }: { kind: "notification" | "message" }) {
  const t = useT();
  return (
    <EmptyState
      compact
      icon={kind === "message" ? IconMail : IconBell}
      title={t(kind === "message" ? "shell.inbox.noMessages" : "shell.inbox.noNotifications")}
      body={t(
        kind === "message" ? "shell.inbox.noMessagesHint" : "shell.inbox.noNotificationsHint",
      )}
    />
  );
}
