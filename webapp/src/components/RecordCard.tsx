import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import s from "./recordCard.module.css";

/**
 * A record named in a few words, small enough for a message bubble, the strip over a composer or a pane: its
 * picture (`RecordPicture`, an icon, anything), its title over two lines at most, and a line of facts under it.
 *
 * With `to` the whole card is a link to that screen of the app; without it the card is plain, which is what a
 * person sees for a record they may not open. `block` fills the width it is given (a pane, the composer's strip);
 * `flat` drops the card's own edge, for a row of a list that draws its own.
 *
 *   <RecordCard picture={<RecordPicture … />} title="Quarterly plan" lines="Approved · 12 items" to="/plans/7" />
 */
export function RecordCard({
  picture,
  title,
  lines,
  to,
  block = false,
  flat = false,
  kind,
}: {
  picture?: ReactNode;
  title: ReactNode;
  /** The facts under the title: text, or pills and spans (they sit in a wrapping row). */
  lines?: ReactNode;
  /** A screen of this app the card opens. */
  to?: string;
  block?: boolean;
  flat?: boolean;
  /** What kind of record it is, written as `data-kind` for a style or a test to read. */
  kind?: string;
}) {
  const body = (
    <>
      {picture}
      <span className={s.text}>
        <span className={s.title}>{title}</span>
        {lines ? <span className={s.lines}>{lines}</span> : null}
      </span>
    </>
  );
  const shared = {
    className: s.card,
    "data-bare": picture ? undefined : true,
    "data-block": block || undefined,
    "data-flat": flat || undefined,
    "data-kind": kind,
  };
  return to !== undefined ? (
    <Link {...shared} to={to as never}>
      {body}
    </Link>
  ) : (
    <span {...shared}>{body}</span>
  );
}
