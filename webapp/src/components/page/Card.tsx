import { IconChevronDown } from "@tabler/icons-react";
import { type ReactNode, useId, useState } from "react";
import s from "./page.module.css";

/**
 * The one card: a white surface, a hairline, radius 16, and no shadow. An optional header carries the title,
 * one sentence of description and the card's actions; the body follows; an optional foot parks the card's own
 * save and cancel. A screen's cards all come from here, so no two screens round or pad a card differently.
 *
 * `flush` drops the body padding, so a table or a list runs edge to edge.
 *
 * `collapsible` makes the header a button that folds the body away, for a long phone screen where a card is read
 * less often (a payment, a history). Folded, `summary` stands under the title ("Total Rp 7.267.000 · Paid"), so
 * the card still says the one thing that matters. It opens folded unless `defaultOpen`.
 */
export function Card({
  title,
  description,
  actions,
  footer,
  flush = false,
  collapsible = false,
  defaultOpen = false,
  summary,
  children,
  ...rest
}: {
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  /** The foot: a sunken strip for the card's own buttons, right-aligned. */
  footer?: ReactNode;
  flush?: boolean;
  /** The header folds the body away; needs a `title`. */
  collapsible?: boolean;
  defaultOpen?: boolean;
  /** What the folded card says under its title. */
  summary?: ReactNode;
  children?: ReactNode;
} & Omit<React.HTMLAttributes<HTMLElement>, "title">) {
  const [open, setOpen] = useState(!collapsible || defaultOpen);
  const bodyId = useId();
  const head = title || description || actions;
  const folds = collapsible && Boolean(title);
  const shown = !folds || open;
  return (
    <section
      className={s.card}
      data-flush={flush || undefined}
      data-folded={folds && !open ? true : undefined}
      {...rest}
    >
      {folds ? (
        <div className={s.cardHead}>
          <button
            type="button"
            className={s.cardToggle}
            aria-expanded={open}
            aria-controls={bodyId}
            onClick={() => setOpen((was) => !was)}
          >
            <span style={{ minWidth: 0 }}>
              <span className={s.cardTitle}>{title}</span>
              {!open && summary ? (
                <span className={s.cardDescription}>{summary}</span>
              ) : description ? (
                <span className={s.cardDescription}>{description}</span>
              ) : null}
            </span>
            <IconChevronDown size={18} stroke={1.6} className={s.cardChevron} aria-hidden />
          </button>
          {actions && open ? <div className={s.cardActions}>{actions}</div> : null}
        </div>
      ) : head ? (
        <div className={s.cardHead}>
          <div className={s.cardHeading}>
            {title ? <h2 className={s.cardTitle}>{title}</h2> : null}
            {description ? <p className={s.cardDescription}>{description}</p> : null}
          </div>
          {actions ? <div className={s.cardActions}>{actions}</div> : null}
        </div>
      ) : null}
      {shown && children !== undefined && children !== null ? (
        <div
          id={folds ? bodyId : undefined}
          className={s.cardBody}
          data-flush-head={flush && head ? true : undefined}
        >
          {children}
        </div>
      ) : null}
      {shown && footer ? <div className={s.cardFoot}>{footer}</div> : null}
    </section>
  );
}
