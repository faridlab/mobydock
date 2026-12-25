import type { ReactNode } from "react";
import s from "./desk.module.css";

/**
 * The parts a desk drawer is built from, so every drawer reads the same:
 * a ruled section title, the facts being decided on as key/value lines, and —
 * last, before the buttons — what the action will write, in the words of the
 * record, so nobody presses a button to find out what it does.
 */

export function SecTitle({ children }: { children: ReactNode }) {
  return <div className={s.secTitle}>{children}</div>;
}

export function Facts({ rows }: { rows: readonly (readonly [string, ReactNode])[] }) {
  return (
    <dl className={s.kv}>
      {rows.map(([k, v]) => (
        <div key={k} style={{ display: "contents" }}>
          <dt>{k}</dt>
          <dd>{v ?? "—"}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Writes({ children }: { children: ReactNode }) {
  return <div className={s.writes}>{children}</div>;
}
