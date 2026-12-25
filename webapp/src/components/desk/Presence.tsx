import type { ReactNode } from "react";
import { Avatar } from "@/components/primitives";
import s from "./desk.module.css";

/** The grid of people's cells on a "right now" card. */
export function PresenceGrid({ children }: { children: ReactNode }) {
  return <div className={s.pres}>{children}</div>;
}

/**
 * One person's state at a glance: who, the state in words, and a dot in its
 * tone. Away is drawn dashed — present in the team, absent from the day. The
 * cell is the door to that person.
 */
export function PresenceCell({
  name,
  initials,
  state,
  dot,
  away = false,
  onOpen,
}: {
  name: string;
  initials: string;
  state: string;
  dot: string;
  away?: boolean;
  onOpen?: () => void;
}) {
  return (
    <button type="button" className={s.presCell} data-away={away} onClick={onOpen}>
      <Avatar seed={name} size={28}>
        {initials}
      </Avatar>
      <span className={s.presText}>
        <span className={s.presName}>{name}</span>
        <span className={s.presState}>{state}</span>
      </span>
      <span className={s.presDot} style={{ background: dot }} title={state} />
    </button>
  );
}
