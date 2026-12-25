import type { ReactNode } from "react";
import s from "./desk.module.css";

/**
 * The explanatory note that closes a screen: a bold lead sentence, then the
 * reasoning. `tone="gap"` is the amber variant for something the design wants
 * and the schema cannot hold yet — named honestly, with its issue, instead of a
 * button that does nothing.
 */
export function Note({
  title,
  children,
  tone = "info",
}: {
  title?: ReactNode;
  children: ReactNode;
  tone?: "info" | "gap";
}) {
  return (
    <div className={s.note} data-tone={tone} role="note">
      {title ? <b>{title} </b> : null}
      {children}
    </div>
  );
}
