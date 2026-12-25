import type { ReactNode } from "react";
import { Avatar } from "@/components/primitives";
import { initialsOf } from "@/lib/initials";
import s from "./desk.module.css";
import type { DeskTone } from "./ToneChip";

const initials = (name: string) => initialsOf(name, "?");

/**
 * A row in a queue — the shape every "somebody is waiting" list takes: a
 * severity stripe, who, what, how big, and a chevron that says the row opens
 * something. The whole row is the button; a queue row carries no buttons of
 * its own, so the verdict is taken where the evidence is.
 */
export function QueueRow({
  tone = "neutral",
  name,
  avatarName = name,
  kind,
  what,
  magnitude,
  magnitudeTone,
  magnitudeNote,
  magnitudeNoteTone,
  selected = false,
  done = false,
  onOpen,
}: {
  tone?: DeskTone;
  name: string;
  /** The person pictured when the row's title names a record instead. */
  avatarName?: string;
  /** The small grey tag after the name: "Time off", "Engineer". */
  kind?: ReactNode;
  what?: ReactNode;
  magnitude?: ReactNode;
  magnitudeTone?: DeskTone;
  magnitudeNote?: ReactNode;
  /** Colours the note when it, not the figure, is the alarm ("past its SLA"). */
  magnitudeNoteTone?: DeskTone;
  selected?: boolean;
  done?: boolean;
  onOpen?: () => void;
}) {
  return (
    <button
      type="button"
      className={s.qrow}
      data-selected={selected}
      data-done={done}
      onClick={onOpen}
    >
      <span className={s.qstripe} data-tone={done ? "good" : tone} />
      <span>
        <Avatar seed={avatarName} size={30}>
          {initials(avatarName)}
        </Avatar>
      </span>
      <span className={s.qmain}>
        <span className={s.qwho}>
          {name}
          {kind ? (
            <>
              <span className={s.qkind}> · </span>
              <span className={s.qkind}>{kind}</span>
            </>
          ) : null}
        </span>
        {what ? <span className={s.qwhat}>{what}</span> : null}
      </span>
      <span className={s.qmag} data-tone={magnitudeTone}>
        <span>{magnitude}</span>
        {magnitudeNote ? (
          <small className={s.qmagNote} data-tone={magnitudeNoteTone}>
            {magnitudeNote}
          </small>
        ) : null}
      </span>
      <span className={s.qgo} aria-hidden="true">
        ›
      </span>
    </button>
  );
}

/** The column a queue's rows stack in. */
export function Queue({ children }: { children: ReactNode }) {
  return <div className={s.queue}>{children}</div>;
}
