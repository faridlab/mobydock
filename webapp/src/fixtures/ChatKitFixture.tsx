import { ActionIcon, Button } from "@mantine/core";
import { IconArrowLeft, IconCopy, IconFlag, IconRobot, IconUserPlus } from "@tabler/icons-react";
import { Fragment, type ReactNode, useEffect, useState } from "react";
import { dayLabel } from "@/components/inbox/thread";
import {
  Bubble,
  CollisionBanner,
  Composer,
  type ConversationItem,
  ConversationList,
  DayDivider,
  type Delivery,
  dayDividers,
  deliveryLines,
  groupPositions,
  MasterDetail,
  nextDelivery,
  PaneHeader,
  type PaneStatusTone,
  PaneTitle,
  type ReactionOption,
  type ReactionPillData,
  StaffNote,
  ThreadNotice,
  ThreadView,
  Typing,
} from "@/components/shared";

/**
 * One thread that shows every state of the chat kit, on invented data: runs of bubbles, a quote, a deleted quote,
 * sending / sent / read / failed messages (the failed one sends again on its button), events in every tone, a
 * staff note, typing, the collision banner, the header's status line, the reply strip and the box's off reason.
 * A settled message has a menu (right click, long press, Shift+F10, the Menu key or its "⋯" button) with a
 * reaction bar and rows, and shows the reactions it has as pills under its text.
 * `?status=live|attention|danger|plain`, `?off=1`, `?reply=0`, `?collision=0` and `?reactions=0` (no reactions on
 * the menu or under the messages) change what shows.
 */

interface Line {
  id: string;
  kind: "message" | "event" | "note";
  mine?: boolean;
  /** Who wrote an other-party message. */
  from?: string;
  text: string;
  at: string;
  state?: "sending" | "failed" | "sent";
  /** Shown as given, in place of the state the delivery rules would give the message. */
  shows?: Delivery;
  quote?: { from: string; text: string; deleted?: boolean };
  tone?: "good" | "info" | "warn" | "bad" | "neutral" | "purple" | "orange";
}

/** Three invented reactions, each a simple drawn glyph; the kit has none of its own. */
const glyph = (path: ReactNode, filled: boolean, size = 18) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill={filled ? "currentColor" : "none"}
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden
    focusable="false"
  >
    {path}
  </svg>
);
const GLYPHS: Record<string, ReactNode> = {
  star: <path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z" />,
  heart: <path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" />,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
};
const REACTIONS: ReactionOption[] = [
  { id: "star", label: "Star", glyph: glyph(GLYPHS.star, false, 20) },
  { id: "heart", label: "Heart", glyph: glyph(GLYPHS.heart, false, 20) },
  { id: "check", label: "Done", glyph: glyph(GLYPHS.check, false, 20) },
];

/** What each reaction already has on a message: how many gave it, and whether the reader is one of them. */
type Given = Record<string, Record<string, { count: number; mine: boolean }>>;
const GIVEN: Given = {
  m1: { star: { count: 2, mine: false } },
  m4: { heart: { count: 1, mine: true }, check: { count: 3, mine: false } },
};

const NOW = new Date("2026-03-12T10:30:00+07:00");
const at = (day: number, hhmm: string) =>
  new Date(`2026-03-${String(day).padStart(2, "0")}T${hhmm}:00+07:00`).toISOString();

const START: Line[] = [
  {
    id: "e1",
    kind: "event",
    text: "Conversation started from the order page",
    at: at(10, "09:00"),
    tone: "neutral",
  },
  {
    id: "m1",
    kind: "message",
    from: "Budi",
    text: "Hello, is the blue one still in stock?",
    at: at(10, "09:02"),
  },
  {
    id: "m2",
    kind: "message",
    from: "Budi",
    text: "I would need two by Friday.",
    at: at(10, "09:02"),
  },
  {
    id: "m3",
    kind: "message",
    from: "Budi",
    text: "And do you ship to Bandung?",
    at: at(10, "09:03"),
  },
  { id: "e2", kind: "event", text: "The assistant answered", at: at(10, "09:03"), tone: "purple" },
  {
    id: "m4",
    kind: "message",
    mine: true,
    text: "Yes, two are in stock. We ship to Bandung daily.",
    at: at(11, "08:15"),
    state: "sent",
    shows: "read",
  },
  {
    id: "e3",
    kind: "event",
    text: "Dina joined the conversation",
    at: at(11, "08:20"),
    tone: "info",
  },
  {
    id: "n1",
    kind: "note",
    from: "Dina",
    text: "Buyer asked twice this week. Offer the express option.",
    at: at(11, "08:21"),
  },
  {
    id: "m5",
    kind: "message",
    from: "Budi",
    text: "Great. Is express shipping cheaper from your side?",
    at: at(12, "09:40"),
    quote: { from: "You", text: "We ship to Bandung daily." },
  },
  {
    id: "m6",
    kind: "message",
    from: "Budi",
    text: "Sorry, ignore my earlier question.",
    at: at(12, "09:41"),
    quote: { from: "Budi", text: "removed", deleted: true },
  },
  {
    id: "e4",
    kind: "event",
    text: "Payment is waiting for confirmation",
    at: at(12, "09:45"),
    tone: "warn",
  },
  {
    id: "m7",
    kind: "message",
    mine: true,
    text: "Express is Rp 20.000 more. Shall I add it?",
    at: at(12, "10:10"),
    state: "sent",
    quote: { from: "Budi", text: "Is express shipping cheaper from your side?" },
  },
  {
    id: "m8",
    kind: "message",
    mine: true,
    text: "I can send the invoice now.",
    at: at(12, "10:12"),
    state: "sent",
  },
  {
    id: "m9",
    kind: "message",
    mine: true,
    text: "This one did not go through.",
    at: at(12, "10:14"),
    state: "failed",
  },
  {
    id: "m10",
    kind: "message",
    mine: true,
    text: "This one is still on its way.",
    at: at(12, "10:15"),
    state: "sending",
  },
  {
    id: "e5",
    kind: "event",
    text: "The delivery address could not be checked",
    at: at(12, "10:16"),
    tone: "bad",
  },
  { id: "e6", kind: "event", text: "The buyer paid", at: at(12, "10:17"), tone: "good" },
];

const CONVERSATIONS: ConversationItem[] = [
  { id: "budi", name: "Budi Santoso", time: "10:17", preview: "The buyer paid", unread: 2 },
  {
    id: "sari",
    name: "Sari Wulandari",
    time: "Yesterday",
    preview: "Thank you!",
    previewLead: "Closed · ",
  },
  { id: "eko", name: "Eko Prasetyo", time: "Mon", preview: "Can you hold it until Monday?" },
];

const STATUS_WORDS: Record<PaneStatusTone, string> = {
  plain: "Last seen 10:02",
  live: "Online now",
  attention: "Waiting for you · 3 min",
  danger: "Could not be reached",
};

/** A message still on its way, or one that did not go, has no menu and no reactions. */
const settled = (l: Line) => l.state !== "sending" && l.state !== "failed";

const flag = (name: string, fallback: boolean) => {
  const v = new URLSearchParams(window.location.search).get(name);
  return v === null ? fallback : v !== "0";
};

export function ChatKitFixture({ status = "attention" }: { status?: PaneStatusTone }) {
  const lines = START;
  const [draft, setDraft] = useState("");
  const [replyTo, setReplyTo] = useState<{ from: string; text: string } | null>(
    flag("reply", true)
      ? { from: "Budi", text: "Is express shipping cheaper from your side?" }
      : null,
  );
  const off = flag("off", false);
  const [opened, setOpened] = useState<string | null>("budi");
  const withReactions = flag("reactions", true);

  // Reactions: one per reader per message, so a press adds it, moves it, or takes it back.
  const [given, setGiven] = useState<Given>(GIVEN);
  const react = (messageId: string, id: string) =>
    setGiven((all) => {
      const next = { ...(all[messageId] ?? {}) };
      const was = Object.keys(next).find((k) => next[k]?.mine);
      for (const k of Object.keys(next)) {
        const entry = next[k];
        if (entry?.mine) {
          const count = entry.count - 1;
          if (count > 0) next[k] = { count, mine: false };
          else delete next[k];
        }
      }
      if (was !== id) next[id] = { count: (next[id]?.count ?? 0) + 1, mine: true };
      return { ...all, [messageId]: next };
    });
  const mineOf = (messageId: string) =>
    Object.keys(given[messageId] ?? {}).find((k) => given[messageId]?.[k]?.mine) ?? null;
  const pillsOf = (messageId: string): ReactionPillData[] =>
    REACTIONS.flatMap((r) => {
      const g = given[messageId]?.[r.id];
      return g
        ? [{ ...r, glyph: glyph(GLYPHS[r.id], g.mine, 14), count: g.count, mine: g.mine }]
        : [];
    });

  // Retry: the failed message goes out again and, a moment later, is stored (the kit's own delivery rules).
  const [moves, setMoves] = useState<Record<string, Delivery>>({});
  const retry = (id: string) => setMoves((m) => ({ ...m, [id]: nextDelivery("failed", "retry") }));
  useEffect(() => {
    const going = Object.entries(moves).filter(([, d]) => d === "sending");
    if (going.length === 0) return;
    const timer = setTimeout(() => {
      setMoves((m) => {
        const next = { ...m };
        for (const [id, d] of going) next[id] = nextDelivery(d, "ack");
        return next;
      });
    }, 900);
    return () => clearTimeout(timer);
  }, [moves]);

  const effective = lines.map((l) =>
    l.kind === "message" && l.mine && moves[l.id] && moves[l.id] !== "read"
      ? { ...l, state: moves[l.id] as "sending" | "sent" }
      : l,
  );
  const readUpTo = "m4";
  const messages = effective.filter((l) => l.kind === "message");
  const delivery = new Map(
    messages.map((l, i) => [
      l.id,
      deliveryLines(
        messages.map((m) => ({ id: m.id, mine: Boolean(m.mine), state: m.state })),
        readUpTo,
      )[i],
    ]),
  );
  const dividers = dayDividers(
    effective.map((l) => l.at),
    (when) => dayLabel(when, NOW),
  );
  // Runs: a message groups with its neighbours of one sender within five minutes; an event or a note breaks the run.
  const runs = groupPositions(
    effective.map((l) => (l.kind === "message" ? (l.mine ? "me" : (l.from ?? "them")) : null)),
    effective.map((l) => Date.parse(l.at)),
  );

  const time = (iso: string) =>
    new Date(iso).toLocaleTimeString("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Asia/Jakarta",
    });

  const thread = (
    <>
      <PaneHeader>
        <PaneTitle
          title="Budi Santoso"
          status={STATUS_WORDS[status]}
          tone={status}
          lead={
            <ActionIcon
              variant="subtle"
              color="gray"
              size={36}
              radius="xl"
              aria-label="Back"
              onClick={() => setOpened(null)}
            >
              <IconArrowLeft size={18} stroke={1.6} />
            </ActionIcon>
          }
        />
      </PaneHeader>
      <ThreadView
        count={effective.length + 1}
        label="Messages with Budi"
        banner={
          flag("collision", true) ? (
            <CollisionBanner
              who="Dina"
              action={
                <Button size="compact-xs" variant="default">
                  Take over
                </Button>
              }
            />
          ) : undefined
        }
      >
        {effective.map((l, i) => (
          <Fragment key={l.id}>
            {dividers[i] ? <DayDivider label={dividers[i]} /> : null}
            {l.kind === "event" ? (
              <ThreadNotice
                tone={l.tone}
                icon={
                  l.tone === "purple" ? (
                    <IconRobot size={14} stroke={1.8} />
                  ) : l.tone === "info" ? (
                    <IconUserPlus size={14} stroke={1.8} />
                  ) : undefined
                }
              >
                {l.text}
              </ThreadNotice>
            ) : l.kind === "note" ? (
              <StaffNote author={l.from} time={time(l.at)}>
                {l.text}
              </StaffNote>
            ) : (
              <Bubble
                side={l.mine ? "end" : "start"}
                meta={time(l.at)}
                position={runs[i]}
                delivery={l.mine ? (l.shows ?? delivery.get(l.id)) : undefined}
                onRetry={l.mine ? () => retry(l.id) : undefined}
                quote={l.quote}
                reactions={withReactions && settled(l) ? pillsOf(l.id) : undefined}
                onReaction={(id) => react(l.id, id)}
                menu={
                  !settled(l)
                    ? undefined
                    : {
                        preview: l.text,
                        reactions: withReactions
                          ? {
                              options: REACTIONS.map((r) => ({
                                ...r,
                                glyph: glyph(GLYPHS[r.id], mineOf(l.id) === r.id, 20),
                              })),
                              mine: mineOf(l.id),
                              onReact: (id) => react(l.id, id),
                            }
                          : undefined,
                        items: [
                          {
                            id: "copy",
                            label: "Copy text",
                            icon: <IconCopy size={16} stroke={1.8} />,
                            onSelect: () =>
                              void navigator.clipboard?.writeText(l.text).catch(() => undefined),
                          },
                          ...(l.mine
                            ? []
                            : [
                                {
                                  id: "report",
                                  label: "Report message",
                                  icon: <IconFlag size={16} stroke={1.8} />,
                                  danger: true,
                                  onSelect: () => undefined,
                                },
                              ]),
                        ],
                      }
                }
              >
                {l.text}
              </Bubble>
            )}
          </Fragment>
        ))}
        <Typing who="Budi" />
      </ThreadView>
      <Composer
        value={draft}
        onChange={setDraft}
        onSend={() => setDraft("")}
        label="Reply to Budi"
        placeholder="Write a reply"
        disabled={off}
        offReason={off ? "This conversation is closed. Reopen it to write." : undefined}
        reply={replyTo ? { ...replyTo, onCancel: () => setReplyTo(null) } : undefined}
      />
    </>
  );

  return (
    <div
      style={{
        height: "100dvh",
        display: "flex",
        flexDirection: "column",
        background: "var(--bb-ground)",
      }}
    >
      <MasterDetail
        list={
          <ConversationList
            items={CONVERSATIONS}
            selected={opened ?? undefined}
            onSelect={setOpened}
          />
        }
        detail={opened ? thread : null}
        empty={<p style={{ padding: 24 }}>Pick a conversation</p>}
        onBack={() => setOpened(null)}
      />
    </div>
  );
}
