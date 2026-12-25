import { ActionIcon, Textarea } from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";
import { IconSend2, IconX } from "@tabler/icons-react";
import {
  forwardRef,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
  type RefObject,
  useImperativeHandle,
  useRef,
} from "react";
import { formatNumber } from "@/lib/format";
import { useT } from "@/lib/i18n";
import s from "./composer.module.css";
import { composerKey, slashQuery } from "./composerRules";

/**
 * The box a message is written in, pinned at the foot of a thread: the tools on the left (a picture, saved
 * replies), a grey well that grows from one line to six, and a round send button.
 *
 * - **Keys:** Enter sends, Shift+Enter starts a new line (`composerKey`); a phone keyboard's key reads "Send".
 *   On a screen with a fine pointer the box says so under it.
 * - **"/" pickers:** `onSlash` hears the query whenever the caret's line starts with "/" ("/ongk" gives
 *   "ongk"), and null when it no longer does, so the screen can open a list of saved texts above the box
 *   (`popover`). While it is open, `onKeyIntercept` sees each key first and takes ↑, ↓, Enter and Escape.
 * - **Limits:** with `maxLength`, a counter shows once the text passes `counterFrom` characters.
 *
 * `above` sits over the well (a picture about to go); `error` says under it why the message did not go.
 *
 * - **Reply:** `reply` shows a strip over the well with who is being answered and a line of what they wrote, and a
 *   button that calls its `onCancel`. The screen keeps the message being answered and sends it with the text.
 * - **Off:** `offReason` says under a disabled box why one cannot write here ("This conversation is closed"),
 *   in place of the keys hint.
 */
export const Composer = forwardRef(function Composer(
  {
    value,
    onChange,
    onSend,
    label,
    placeholder,
    disabled = false,
    busy = false,
    canSend,
    tools,
    above,
    popover,
    error,
    reply,
    offReason,
    maxLength,
    counterFrom,
    onSlash,
    onKeyIntercept,
  }: {
    value: string;
    onChange: (value: string) => void;
    onSend: () => void;
    /** What the box is for, for assistive technology ("Reply to Budi"). */
    label: string;
    placeholder?: string;
    disabled?: boolean;
    /** True while a message is on its way: the box keeps its text and the button spins. */
    busy?: boolean;
    /** Whether there is something to send; by default, any text that is not blank. */
    canSend?: boolean;
    tools?: ReactNode;
    above?: ReactNode;
    /** Shown over the box while not null: a picker of saved texts. */
    popover?: ReactNode;
    error?: string | null;
    /** The message being answered: shown as a strip over the box. */
    reply?: { from: string; text: string; onCancel: () => void };
    /** Why the box is off, said under it while `disabled`. */
    offReason?: ReactNode;
    maxLength?: number;
    counterFrom?: number;
    onSlash?: (query: string | null) => void;
    /** Sees each key before the box does; answer true to take it. */
    onKeyIntercept?: (event: KeyboardEvent<HTMLTextAreaElement>) => boolean;
  },
  ref: Ref<HTMLTextAreaElement | null>,
) {
  const t = useT();
  const fine = useMediaQuery("(hover: hover) and (pointer: fine)") ?? false;
  const box = useRef<HTMLTextAreaElement>(null);
  useImperativeHandle(ref, () => box.current as HTMLTextAreaElement, []);
  const sendable = (canSend ?? value.trim() !== "") && !disabled && !busy;

  const readSlash = (text: string, el: HTMLTextAreaElement | null) =>
    onSlash?.(slashQuery(text, el?.selectionStart ?? text.length));

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (onKeyIntercept?.(event)) {
      event.preventDefault();
      return;
    }
    const action = composerKey({
      key: event.key,
      shiftKey: event.shiftKey,
      altKey: event.altKey,
      isComposing: event.nativeEvent.isComposing,
    });
    if (action === "send") {
      event.preventDefault();
      if (sendable) onSend();
    }
  };

  const counter =
    maxLength !== undefined && value.length >= (counterFrom ?? 0)
      ? t("shared.composer.counter", {
          count: formatNumber(value.length),
          max: formatNumber(maxLength),
        })
      : null;

  return (
    <div className={s.composer} data-composer>
      {popover ? <div className={s.popover}>{popover}</div> : null}
      {reply ? (
        <div className={s.reply} data-reply>
          <div className={s.replyText}>
            <span className={s.replyFrom}>
              {t("shared.composer.replyingTo", { from: reply.from })}
            </span>
            <span className={s.replyLine}>{reply.text}</span>
          </div>
          <ActionIcon
            variant="subtle"
            color="gray"
            size={32}
            radius="xl"
            aria-label={t("shared.composer.cancelReply")}
            onClick={reply.onCancel}
          >
            <IconX size={16} stroke={1.8} />
          </ActionIcon>
        </div>
      ) : null}
      {above ? <div className={s.above}>{above}</div> : null}
      <div className={s.row}>
        {tools ? <div className={s.tools}>{tools}</div> : null}
        <Textarea
          ref={box}
          className={s.well}
          aria-label={label}
          placeholder={placeholder}
          autosize
          minRows={1}
          maxRows={6}
          maxLength={maxLength}
          value={value}
          disabled={disabled}
          enterKeyHint="send"
          onChange={(event) => {
            const text = event.currentTarget.value;
            onChange(text);
            readSlash(text, event.currentTarget);
          }}
          onKeyDown={onKeyDown}
          onKeyUp={(event) => {
            // The caret moved without a change (arrows, Home): the line it is on may start a "/" or stop doing so.
            if (event.key.startsWith("Arrow") || event.key === "Home" || event.key === "End")
              readSlash(event.currentTarget.value, event.currentTarget);
          }}
          onClick={(event) => readSlash(event.currentTarget.value, event.currentTarget)}
          error={Boolean(error)}
          classNames={{ input: s.input }}
        />
        <ActionIcon
          className={s.send}
          size={40}
          radius="xl"
          color="ink"
          variant="filled"
          aria-label={t("shared.composer.send")}
          loading={busy}
          disabled={!sendable}
          data-send
          onClick={() => {
            if (sendable) onSend();
            box.current?.focus();
          }}
        >
          <IconSend2 size={18} stroke={1.8} />
        </ActionIcon>
      </div>
      {error || counter || fine || (disabled && offReason) ? (
        <div className={s.foot}>
          {error ? (
            <span className={s.error} role="alert">
              {error}
            </span>
          ) : disabled && offReason ? (
            <span className={s.off} role="status" data-off>
              {offReason}
            </span>
          ) : fine ? (
            <span className={s.hint}>{t("shared.composer.hint")}</span>
          ) : (
            <span />
          )}
          {counter ? <span className={s.counter}>{counter}</span> : null}
        </div>
      ) : null}
    </div>
  );
});

/** One of a composer's tools: a quiet round icon button, 36px (40px on a phone), named for what it does. */
export function ComposerTool({
  label,
  onClick,
  active = false,
  disabled = false,
  children,
}: {
  label: string;
  onClick?: () => void;
  /** Its picker is open. */
  active?: boolean;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <ActionIcon
      className={s.tool}
      variant="subtle"
      color="gray"
      radius="xl"
      aria-label={label}
      title={label}
      aria-expanded={active || undefined}
      data-active={active || undefined}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </ActionIcon>
  );
}

/** One row of a suggestion list: its title and a line of what it holds. */
export interface Suggestion {
  id: string;
  title: string;
  detail?: string;
}

/**
 * The list a composer's picker shows over it (saved replies, people to mention): rows of a title and one line,
 * the keyboard's choice marked, and an optional search and footer. The screen owns the choice (`active`) and
 * moves it with `stepActive`; a press or Enter picks.
 */
export function SuggestionList({
  items,
  active,
  onActiveChange,
  onPick,
  label,
  search,
  empty,
  footer,
  listRef,
}: {
  items: readonly Suggestion[];
  active: number;
  onActiveChange: (index: number) => void;
  onPick: (item: Suggestion) => void;
  label: string;
  search?: ReactNode;
  empty?: ReactNode;
  footer?: ReactNode;
  listRef?: RefObject<HTMLDivElement | null>;
}) {
  return (
    <div className={s.suggest} data-suggestions>
      {search ? <div className={s.suggestSearch}>{search}</div> : null}
      {items.length === 0 ? (
        <div className={s.suggestEmpty}>{empty}</div>
      ) : (
        <div ref={listRef} className={s.suggestList} role="listbox" aria-label={label}>
          {items.map((item, i) => (
            <button
              key={item.id}
              type="button"
              role="option"
              aria-selected={i === active}
              className={s.suggestRow}
              onMouseEnter={() => onActiveChange(i)}
              // Keeps the focus in the box, so typing goes on after a pick.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => onPick(item)}
            >
              <span className={s.suggestTitle}>{item.title}</span>
              {item.detail ? <span className={s.suggestDetail}>{item.detail}</span> : null}
            </button>
          ))}
        </div>
      )}
      {footer ? <div className={s.suggestFoot}>{footer}</div> : null}
    </div>
  );
}
