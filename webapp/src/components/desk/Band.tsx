import type { ReactNode } from "react";
import s from "./desk.module.css";

/** One stretch of the band's progress track. */
export interface BandSegment {
  value: number;
  color: string;
  /** The legend text: "3 approved". Omit to draw the stretch without a key. */
  label?: string;
}

/**
 * The period band: how a screen that is about a stretch of time opens.
 *
 * An eyebrow naming the scope, the title in display size, a meta line of chips
 * and one plain sentence, and — optionally — the month's shape as a track with
 * its legend. On the right sits at most ONE primary action with a caption under
 * it that says why it is, or is not, the thing to do now. The caption is the
 * point: a disabled button with no reason is a dead end, and an enabled one with
 * no consequence is a guess.
 */
export function PeriodBand({
  eyebrow,
  title,
  meta,
  segments,
  total,
  action,
  caption,
}: {
  eyebrow?: ReactNode;
  title: ReactNode;
  meta?: ReactNode;
  segments?: BandSegment[];
  /** What the segments are out of. Defaults to their sum. */
  total?: number;
  action?: ReactNode;
  caption?: ReactNode;
}) {
  const sum = total ?? (segments ?? []).reduce((t, x) => t + x.value, 0);
  const labelled = (segments ?? []).filter((x) => x.label);
  return (
    <section className={s.band}>
      <div style={{ minWidth: 0 }}>
        {eyebrow ? <div className={s.eyebrow}>{eyebrow}</div> : null}
        <h1 className={s.bandTitle}>{title}</h1>
        {meta ? <div className={s.bandMeta}>{meta}</div> : null}
        {segments && sum > 0 ? (
          <>
            <div
              className={s.track}
              role="img"
              aria-label={labelled.map((x) => x.label).join(", ")}
            >
              {segments.map((x, i) =>
                x.value > 0 ? (
                  <div
                    // biome-ignore lint/suspicious/noArrayIndexKey: segments are positional
                    key={i}
                    style={{ width: `${(x.value / sum) * 100}%`, background: x.color }}
                  />
                ) : null,
              )}
            </div>
            {labelled.length ? (
              <div className={s.legend}>
                {labelled.map((x) => (
                  <span key={x.label}>
                    <i className={s.swatch} style={{ background: x.color }} />
                    {x.label}
                  </span>
                ))}
              </div>
            ) : null}
          </>
        ) : null}
      </div>
      {action || caption ? (
        <div className={s.bandActions}>
          {action}
          {caption ? <span className={s.bandCaption}>{caption}</span> : null}
        </div>
      ) : null}
    </section>
  );
}

/**
 * The purpose line: how a screen that is a list or a set of rules opens. The
 * title, then one sentence on what the screen is FOR — before any table — and
 * the screen's state as chips on the right.
 */
export function PurposeHeader({
  title,
  purpose,
  side,
}: {
  title: ReactNode;
  purpose?: ReactNode;
  /** Status chips, and at most one primary action. */
  side?: ReactNode;
}) {
  return (
    <header className={s.purpose}>
      <div style={{ minWidth: 0, flex: "1 1 360px" }}>
        <h1 className={s.purposeTitle}>{title}</h1>
        {purpose ? <p className={s.purposeLine}>{purpose}</p> : null}
      </div>
      {side ? <div className={s.purposeSide}>{side}</div> : null}
    </header>
  );
}
