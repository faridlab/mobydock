import { Loader } from "@mantine/core";
import {
  IconAlertCircle,
  IconArrowDown,
  IconCheck,
  IconChecks,
  IconClock,
  IconEyeOff,
} from "@tabler/icons-react";
import type { CSSProperties, ReactNode } from "react";
import { useT } from "@/lib/i18n";
import { TONE_VARS, type Tone } from "../theme/tone";
import {
  type BubbleMenu,
  MessageMenuFrame,
  menuHasContent,
  type ReactionPillData,
  ReactionPills,
} from "./MessageMenu";
import { AT_START_SLACK } from "./thread";
import s from "./thread.module.css";
import type { Delivery, GroupPosition } from "./threadRules";
import { useStickToBottom } from "./useStickToBottom";

/**
 * A thread of messages on the ground colour, scrolling on its own: it opens at its newest item, follows new ones
 * while the reader is at the end, and otherwise shows "n new messages" (`JumpPill`) over its foot until the
 * reader comes down. `count` is how many items it holds; `ownNewest` says the newest is the reader's own (just
 * sent), which is always followed. Key it by what it shows, so another thread starts at its own end.
 *
 * A thread that holds only its latest page says so with `hasEarlier`: a quiet "Earlier messages" button heads it,
 * and `onLoadEarlier` is called when it is pressed or the reader scrolls up to it. Give `newestKey` (the id of the
 * newest item) with it, so the earlier page goes in above without moving what the reader sees.
 *
 * `banner` stands above the messages and does not scroll with them (`CollisionBanner`). Items that come and go
 * at the thread's end, such as `Typing`, are children like any other: the thread keeps its end in view as they do.
 */
export function ThreadView({
  count,
  ownNewest = false,
  newestKey,
  hasEarlier = false,
  loadingEarlier = false,
  onLoadEarlier,
  label,
  banner,
  children,
}: {
  count: number;
  ownNewest?: boolean;
  /** The id of the newest item: tells an older page added at the top from new items at the end. */
  newestKey?: string;
  /** There are earlier items than the ones shown. */
  hasEarlier?: boolean;
  /** The earlier items are on their way. */
  loadingEarlier?: boolean;
  onLoadEarlier?: () => void;
  /** What the thread holds, for assistive technology. */
  label: string;
  /** A line above the messages that stays in place as they scroll (`CollisionBanner`). */
  banner?: ReactNode;
  children: ReactNode;
}) {
  const t = useT();
  const stick = useStickToBottom(count, ownNewest, newestKey);
  const canLoad = hasEarlier && !loadingEarlier && Boolean(onLoadEarlier);
  return (
    <div className={s.viewport}>
      {banner ? <div className={s.banner}>{banner}</div> : null}
      <div
        ref={stick.ref}
        className={s.scroll}
        onScroll={(event) => {
          stick.onScroll();
          if (canLoad && event.currentTarget.scrollTop <= AT_START_SLACK) onLoadEarlier?.();
        }}
        role="log"
        aria-label={label}
        aria-busy={loadingEarlier || undefined}
      >
        <div className={s.content}>
          {hasEarlier ? (
            <div className={s.earlier}>
              <button
                type="button"
                className={s.earlierButton}
                disabled={!canLoad}
                onClick={() => onLoadEarlier?.()}
              >
                {loadingEarlier ? <Loader size={12} color="gray" aria-hidden /> : null}
                {loadingEarlier ? t("shared.thread.loadingEarlier") : t("shared.thread.earlier")}
              </button>
            </div>
          ) : null}
          {children}
        </div>
      </div>
      {stick.unseen > 0 ? <JumpPill count={stick.unseen} onClick={stick.jump} /> : null}
    </div>
  );
}

/** The pill over a thread's foot that says how many new items wait below, and goes down to them. */
export function JumpPill({ count, onClick }: { count: number; onClick: () => void }) {
  const t = useT();
  return (
    <button type="button" className={s.jump} onClick={onClick} data-jump>
      {t("shared.thread.newBelow", { count })}
      <IconArrowDown size={14} stroke={1.8} aria-hidden />
    </button>
  );
}

/** The day a run of a thread's items fell on ("Today", "13 Nov"), centred between them. */
export function DayDivider({ label }: { label: string }) {
  return (
    <div className={s.day}>
      <span className={s.dayLabel}>{label}</span>
    </div>
  );
}

/** The message a bubble answers: who wrote it and its line, quoted above the bubble's own text. */
export interface BubbleQuote {
  from: string;
  text: string;
  /** The quoted message is gone: its line is replaced by "Message deleted". */
  deleted?: boolean;
  /** Makes the quote a button that goes to the original. */
  onClick?: () => void;
}

/**
 * One message. `start` is the other party's (white, with a hairline, on the left); `end` is the reader's own
 * (near-black, on the right). The corner nearest the sender is cut small. `meta` goes under the text, quiet:
 * the time, and whether it was read.
 *
 * - **Delivery** (own messages): `delivery` is `sending` (a clock, the bubble dimmed), `sent` (one tick), `read`
 *   (two ticks) or `failed` (the bubble keeps its text with a red edge and a "Not sent" line under it, with
 *   "Try again" when `onRetry` is given). `deliveryLines` says which bubble shows which. Without `delivery`,
 *   `seen` still draws one tick or two as before.
 * - **Quote:** `quote` shows the message this one answers.
 * - **Runs:** `position` (`groupPositions`) closes the gap inside a run of bubbles from one sender and cuts the
 *   sender's corner only on the last one; left out, every bubble is drawn alone.
 * - **Reactions:** `reactions` draw as small pills under the text (nothing when empty); `onReaction` is called with
 *   a pill's id when it is pressed, and `reactionLabel` words a pill for assistive technology.
 * - **Menu:** `menu` gives the message a menu of the screen's own rows and reactions (`BubbleMenu`): right click,
 *   long press, Shift+F10 or the Menu key open it, and so does a "⋯" button beside the bubble. A message with
 *   no menu is drawn exactly as before.
 */
export function Bubble({
  side,
  meta,
  metaOutside = false,
  seen,
  delivery,
  onRetry,
  quote,
  position,
  reactions,
  onReaction,
  reactionLabel,
  menu,
  children,
}: {
  side: "start" | "end";
  meta?: ReactNode;
  /** Draw the time (`meta`) under the bubble, on its side, instead of inside it. */
  metaOutside?: boolean;
  /** For a message of one's own: true once the other side has read it, drawn as a tick after the time. */
  seen?: boolean;
  /** For a message of one's own: where it is on its way. Wins over `seen`. */
  delivery?: Delivery | null;
  /** Sends a `failed` message again. */
  onRetry?: () => void;
  quote?: BubbleQuote;
  position?: GroupPosition;
  /** The reactions this message has, drawn under its text. */
  reactions?: readonly ReactionPillData[];
  /** A reaction pill was pressed. Without it the pills are drawn but cannot be pressed. */
  onReaction?: (id: string) => void;
  /** The accessible name of a pill; the catalogue's "{reaction}, {count} people" when left out. */
  reactionLabel?: (reaction: ReactionPillData) => string;
  /** The message's menu: its rows, its reaction bar, and how it opens. */
  menu?: BubbleMenu;
  children: ReactNode;
}) {
  const t = useT();
  const own = side === "end";
  const state: Delivery | undefined = own
    ? (delivery ?? (seen === undefined ? undefined : seen ? "read" : "sent"))
    : undefined;
  const tick =
    state === "read" ? (
      <IconChecks size={16} stroke={1.8} className={s.seen} aria-label={t("shared.thread.read")} />
    ) : state === "sent" ? (
      <IconCheck size={16} stroke={1.8} aria-label={t("shared.thread.sent")} />
    ) : state === "sending" ? (
      <IconClock size={14} stroke={1.8} aria-label={t("shared.thread.sending")} />
    ) : null;
  const line =
    meta || tick ? (
      <div className={s.meta} data-outside={metaOutside || undefined}>
        {meta}
        {tick}
      </div>
    ) : null;
  const failed = state === "failed";
  const draw = (trigger: ReactNode) => (
    <div
      className={s.row}
      data-side={side}
      data-meta-outside={metaOutside || undefined}
      data-delivery={state === "sending" || failed ? state : undefined}
      data-position={position}
    >
      <div className={s.bubble} data-side={side}>
        {quote ? <QuoteBlock quote={quote} /> : null}
        {children}
        {reactions ? (
          <ReactionPills reactions={reactions} onToggle={onReaction} label={reactionLabel} />
        ) : null}
        {metaOutside ? null : line}
        {trigger}
      </div>
      {metaOutside ? line : null}
      {failed ? (
        <div className={s.fail} role="alert">
          <IconAlertCircle size={14} stroke={1.8} aria-hidden />
          <span>{t("shared.thread.failed")}</span>
          {onRetry ? (
            <button type="button" className={s.retry} onClick={onRetry} data-retry>
              {t("shared.thread.retry")}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
  return menuHasContent(menu) ? (
    <MessageMenuFrame side={side} menu={menu}>
      {draw}
    </MessageMenuFrame>
  ) : (
    draw(null)
  );
}

function QuoteBlock({ quote }: { quote: BubbleQuote }) {
  const t = useT();
  const body = (
    <>
      <span className={s.quoteFrom}>{quote.from}</span>
      <span className={s.quoteText}>{quote.deleted ? t("shared.thread.deleted") : quote.text}</span>
    </>
  );
  return quote.onClick ? (
    <button
      type="button"
      className={s.quote}
      data-deleted={quote.deleted || undefined}
      aria-label={t("shared.thread.quoteGo", { from: quote.from })}
      onClick={quote.onClick}
    >
      {body}
    </button>
  ) : (
    <div className={s.quote} data-deleted={quote.deleted || undefined}>
      {body}
    </div>
  );
}

/**
 * A notice from the system in a thread (a return was asked for, the chat was closed): a quiet centred line.
 * `icon` leads it; `tone` turns it into a small pill in that tone's colours, for an event that matters (someone
 * joined, an assistant answered, a payment failed). Left out, both draw nothing new.
 */
export function ThreadNotice({
  tone,
  icon,
  children,
}: {
  tone?: Tone;
  icon?: ReactNode;
  children: ReactNode;
}) {
  const style = tone
    ? ({
        ["--tone-bg" as string]: TONE_VARS[tone].bg,
        ["--tone-fg" as string]: TONE_VARS[tone].fg,
      } as CSSProperties)
    : undefined;
  return (
    <div className={s.notice} data-tone={tone} data-icon={icon ? true : undefined} style={style}>
      {icon ? (
        <>
          <span className={s.noticeIcon} aria-hidden>
            {icon}
          </span>
          <span>{children}</span>
        </>
      ) : (
        children
      )}
    </div>
  );
}

/** The other party is writing: three soft dots in a bubble on their side, named in words for assistive technology. */
export function Typing({ who }: { who: string }) {
  const t = useT();
  return (
    <div className={s.row} data-side="start" data-typing>
      <div className={s.typing} role="status" aria-label={t("shared.thread.typing", { who })}>
        <i aria-hidden />
        <i aria-hidden />
        <i aria-hidden />
      </div>
    </div>
  );
}

/**
 * A note in the thread that the other party never sees: written by one of the team for the rest of it. A dashed
 * edge in the note colours and a line that says so, so nobody mistakes it for a message that was sent. `label`
 * and `hint` replace the default words; `author` and `time` sit at the line's end.
 */
export function StaffNote({
  author,
  time,
  label,
  hint,
  children,
}: {
  author?: ReactNode;
  time?: ReactNode;
  label?: string;
  hint?: string;
  children: ReactNode;
}) {
  const t = useT();
  const name = label ?? t("shared.thread.note");
  return (
    <aside className={s.note} aria-label={name} data-note>
      <div className={s.noteHead}>
        <IconEyeOff size={14} stroke={1.8} aria-hidden />
        <span className={s.noteLabel}>{name}</span>
        <span className={s.noteHint}>{hint ?? t("shared.thread.noteHint")}</span>
        {author || time ? (
          <span className={s.noteBy}>
            {author}
            {author && time ? " · " : null}
            {time}
          </span>
        ) : null}
      </div>
      <div className={s.noteBody}>{children}</div>
    </aside>
  );
}

/**
 * "Another person is answering": a one-line banner for a conversation a team shares, so two people do not reply to
 * the same message. `who` is the name or names already worded ("Dina", "Dina and Budi"); `count` is how many
 * people they are (it picks "is" or "are"). `children` replaces the sentence; `action` sits at the end ("Take
 * over"). Put it in `ThreadView`'s `banner`, or over the composer.
 */
export function CollisionBanner({
  who,
  count = 1,
  action,
  children,
}: {
  who: string;
  count?: number;
  action?: ReactNode;
  children?: ReactNode;
}) {
  const t = useT();
  return (
    <div className={s.collision} role="status" data-collision>
      <span className={s.collisionDot} aria-hidden />
      <span className={s.collisionText}>
        {children ?? t("shared.thread.collision", { who, count })}
      </span>
      {action ? <span className={s.collisionAction}>{action}</span> : null}
    </div>
  );
}
