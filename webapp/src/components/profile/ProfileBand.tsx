import { type CSSProperties, Fragment, type ReactNode } from "react";
import s from "./profileBand.module.css";

/**
 * The band a person's record opens under: a quiet cover, their initials on a
 * tile over its edge, the name with where the record stands, a line saying
 * where they sit, the moves on the right, and the facts people look up first.
 * `foot` hangs under it (the file's tabs). Shared, so a person's own record and
 * the People team's view of it open the same way.
 *
 * `compact` is the same band for a record that is not a person (a claim, a
 * contract): no cover, a smaller tile, and a `mark` (the record's picture) in
 * place of initials when one is given. With neither, there is no tile: a thing
 * that is not a person is not drawn as letters.
 */
export function ProfileBand({
  initials,
  name,
  state,
  placement,
  actions,
  facts,
  foot,
  compact = false,
  mark,
}: {
  /** A person's initials for the tile; absent, the tile shows `mark` or is left out. */
  initials?: string;
  name: string;
  /** Where the record stands, as a word and the colour of its dot. */
  state?: { label: string; color: string };
  /** The line under the name; absent, none is drawn. */
  placement?: ReactNode;
  actions?: ReactNode;
  facts: readonly { label: string; value: ReactNode }[];
  foot?: ReactNode;
  compact?: boolean;
  /** Drawn in the tile in place of the initials. */
  mark?: ReactNode;
}) {
  return (
    <header className={s.profile} data-compact={compact || undefined}>
      {compact ? null : <div className={s.cover} aria-hidden />}
      <div className={s.profileBody}>
        <div className={s.identityRow}>
          {mark || initials ? (
            <span className={s.avatarLg} data-band-tile aria-hidden>
              {mark ?? initials}
            </span>
          ) : null}
          <div className={s.identity}>
            <div className={s.nameRow}>
              <h1 className={s.name}>{breakable(name)}</h1>
              {state ? (
                <span className={s.statusPill} style={{ "--tone": state.color } as CSSProperties}>
                  <i className={s.statusDot} />
                  {state.label}
                </span>
              ) : null}
            </div>
            {placement ? (
              <div
                className={s.placement}
                title={typeof placement === "string" ? placement : undefined}
              >
                {placement}
              </div>
            ) : null}
          </div>
          {actions ? <div className={s.actions}>{actions}</div> : null}
        </div>
        {facts.length ? (
          <dl className={s.facts}>
            {facts.map((f) => (
              <div key={f.label} className={s.fact}>
                <dt>{f.label}</dt>
                <dd>{f.value}</dd>
              </div>
            ))}
          </dl>
        ) : null}
      </div>
      {foot ? <div className={s.foot}>{foot}</div> : null}
    </header>
  );
}

/**
 * A name with a line-break chance after each separator, so a record number
 * such as "INV/2026/04/0012" wraps between its parts rather than mid-digit.
 */
export function breakable(text: string): ReactNode {
  const parts = text.split(/(?<=[/_.-])/);
  if (parts.length < 2) return text;
  return parts.map((part, i) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: the parts of one fixed string
    <Fragment key={i}>
      {part}
      {i < parts.length - 1 ? <wbr /> : null}
    </Fragment>
  ));
}
