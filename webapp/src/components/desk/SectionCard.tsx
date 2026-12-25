import type { ReactNode } from "react";
import s from "./desk.module.css";
import { type DeskTone, ToneChip } from "./ToneChip";

/**
 * A card with the desk's head: title, a count chip, then — pushed right — a
 * caption or the card's actions. The order of actions is fixed: the filled
 * create action first, then quiet doors to other screens. A card never holds
 * two filled buttons.
 */
export function SectionCard({
  title,
  count,
  countTone = "neutral",
  extra,
  sub,
  actions,
  footer,
  flush = false,
  children,
}: {
  title: ReactNode;
  /** The count chip beside the title. */
  count?: ReactNode;
  countTone?: DeskTone;
  /** Anything else beside the title — a clock chip, a holiday. */
  extra?: ReactNode;
  /** A right-aligned caption: what a row does, what the numbers are. */
  sub?: ReactNode;
  actions?: ReactNode;
  footer?: ReactNode;
  /** Drop the body padding so a table or a queue runs edge to edge. */
  flush?: boolean;
  children?: ReactNode;
}) {
  return (
    <section className={s.card}>
      <div className={s.cardHead}>
        <h2 className={s.cardTitle}>{title}</h2>
        {count !== undefined && count !== null ? (
          <ToneChip tone={countTone}>{count}</ToneChip>
        ) : null}
        {extra}
        {sub || actions ? (
          <div className={s.cardActions}>
            {sub ? <span className={s.cardSub}>{sub}</span> : null}
            {actions}
          </div>
        ) : null}
      </div>
      {children !== undefined ? (
        flush ? (
          children
        ) : (
          <div className={s.cardBody}>{children}</div>
        )
      ) : null}
      {footer ? <div className={s.cardFoot}>{footer}</div> : null}
    </section>
  );
}
