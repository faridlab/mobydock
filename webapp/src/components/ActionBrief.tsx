import { IconAlertTriangle, IconInfoCircle } from "@tabler/icons-react";
import type { ActionFact } from "@/crud/types";
import { useT } from "@/lib/i18n";
import { recordInitials } from "@/lib/initials";
import { hasStatus, StatusPill } from "./primitives";
import s from "./recordActions.module.css";

/**
 * What a dialog that changes something says before it runs: the record it
 * acts on, the figures the decision rests on, and what running it does. The
 * record action dialog draws it, and so does any screen's own confirm, so a
 * decision reads the same wherever it is asked.
 */
export function ActionBrief({
  name,
  noun,
  sub,
  status,
  facts = [],
  consequence,
  danger = false,
}: {
  /** The record's name ("September 2026"); absent, the brief starts at its figures. */
  name?: string;
  /** What kind of record it is, for its initials when the name has none. */
  noun?: string;
  sub?: string;
  status?: string | null;
  facts?: readonly ActionFact[];
  /** What running it does, in a sentence or two. */
  consequence?: string;
  danger?: boolean;
}) {
  const tr = useT();
  const shown = facts.filter((f) => f.value !== "");
  return (
    <>
      {name ? (
        <div className={s.record}>
          <span className={s.initials} aria-hidden>
            {recordInitials(name, noun ?? name)}
          </span>
          <div className={s.recordText}>
            <b>{name}</b>
            {sub ? <span>{sub}</span> : null}
          </div>
          {hasStatus(status) ? <StatusPill status={status} /> : null}
        </div>
      ) : null}
      {shown.length ? (
        <div className={s.facts} data-count={Math.min(shown.length, 3)}>
          {shown.map((f) => (
            <div key={f.label} className={s.fact}>
              <span>{f.label}</span>
              <b data-tone={f.tone}>{f.value}</b>
            </div>
          ))}
        </div>
      ) : null}
      {consequence ? (
        <div className={s.callout} data-tone={danger ? "bad" : "calm"}>
          {danger ? <IconAlertTriangle size={17} /> : <IconInfoCircle size={17} />}
          <div>
            <b>{tr("actions.brief.whatItDoes")}</b>
            <p>{consequence}</p>
          </div>
        </div>
      ) : null}
    </>
  );
}

/** The brief's own column, for a confirm whose body is only the brief. */
export function ActionBriefBody({ children }: { children: React.ReactNode }) {
  return <div className={s.briefBody}>{children}</div>;
}
