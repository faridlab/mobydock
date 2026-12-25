import { type CSSProperties, type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { useT } from "@/lib/i18n";
import s from "./labelLeftForm.module.css";

/**
 * One section of a `label-left` form: a card with the section's title and what it holds in a header over a rule,
 * then its rows. An untitled section is the card's rows alone. A section none of whose fields are drawn (all hidden
 * or closed to the caller) hides, so no empty card shows.
 */
export function LabelLeftCard({
  title,
  description,
  children,
}: {
  title?: string;
  description?: string;
  children: ReactNode;
}) {
  const body = useRef<HTMLDivElement>(null);
  const [empty, setEmpty] = useState(false);
  useLayoutEffect(() => {
    setEmpty((body.current?.childElementCount ?? 0) === 0);
  });
  return (
    <section className={s.card} aria-label={title || undefined} hidden={empty}>
      {title ? (
        <header className={s.cardHead}>
          <h3 className={s.cardTitle}>{title}</h3>
          {description ? <p className={s.cardDescription}>{description}</p> : null}
        </header>
      ) : null}
      <div ref={body} className={s.cardBody}>
        {children}
      </div>
    </section>
  );
}

/**
 * One field of a `label-left` form: on the left its name, a tag that says whether it must be filled, and its hint;
 * on the right the input. The input keeps its own label for assistive technology, hidden from view, so the name is
 * read once on screen and once by a screen reader. A `stacked` row puts the name above and the input across the card.
 */
export function LabelLeftRow({
  label,
  hint,
  required,
  width,
  stacked,
  children,
}: {
  label: string;
  hint?: string;
  required: boolean;
  /** The input's own width in pixels, for a short value (`FieldOverride.width`); absent: the column's. */
  width?: number;
  /** The name above the input and the input across the card (`FieldOverride.stacked`). */
  stacked?: boolean;
  children: ReactNode;
}) {
  const t = useT();
  return (
    <div
      className={stacked ? `${s.row} ${s.stacked}` : s.row}
      data-required={required || undefined}
    >
      <div className={s.labelColumn} aria-hidden>
        <div className={s.labelLine}>
          <span className={s.label}>{label}</span>
          <span className={s.tag}>
            {required ? t("form.tag.required") : t("form.tag.optional")}
          </span>
        </div>
        {hint ? <p className={s.hint}>{hint}</p> : null}
      </div>
      <div className={s.inputColumn}>
        {width ? (
          <div className={s.narrow} style={{ "--bb-narrow-width": `${width}px` } as CSSProperties}>
            {children}
          </div>
        ) : (
          children
        )}
      </div>
    </div>
  );
}
