import { UnstyledButton } from "@mantine/core";
import type { ReactNode } from "react";
import type { FieldChange } from "@/crud/history";
import { formatDate, formatDateTime } from "@/lib/format";
import { useT } from "@/lib/i18n";
import s from "./fieldChanges.module.css";

/** "2 edits" beside a field's label: how often it changed, and the way to every earlier value. */
export function EditsMark({
  count,
  open,
  onToggle,
  label,
}: {
  count: number;
  open: boolean;
  onToggle: () => void;
  label: string;
}) {
  const tr = useT();
  return (
    <UnstyledButton
      className={s.mark}
      aria-expanded={open}
      aria-label={tr(open ? "record.changes.hideEarlier" : "record.changes.showEarlier", {
        label,
        count,
      })}
      onClick={(e) => {
        // The row edits its value on click; the mark only opens the history.
        e.stopPropagation();
        onToggle();
      }}
    >
      {tr("record.changes.edits", { count })}
    </UnstyledButton>
  );
}

/**
 * Under a field's value: what it was before the last change, who changed it and
 * when; every earlier value too when the mark is open. The old value is struck
 * through, read the way the field reads its value now.
 */
export function WasLines({
  changes,
  open,
  nameOf,
  render,
}: {
  changes: readonly FieldChange[];
  open: boolean;
  nameOf: (actor: string) => string;
  render: (value: unknown) => ReactNode;
}) {
  const tr = useT();
  const shown = open ? changes : changes.slice(0, 1);
  return (
    <span className={s.lines} data-open={open || undefined}>
      {shown.map((c) => (
        // One field changes at most once per recorded moment.
        <span key={`${c.at}-${c.action}`} className={s.was}>
          {tr("record.changes.was")} <WasValue value={c.from} render={render} />
          {" · "}
          <span className={s.keep}>
            <b>{nameOf(c.actor)}</b>
          </span>
          {" · "}
          <time className={s.keep} dateTime={c.at} title={formatDateTime(c.at)}>
            {formatDate(c.at)}
          </time>
          {c.reason ? <> · “{c.reason}”</> : null}
        </span>
      ))}
    </span>
  );
}

/**
 * The earlier value, struck through — unless it is a letter or two, which a
 * strike turns into a symbol ("O" reads as "⊖"); "was" already says it is gone.
 */
function WasValue({ value, render }: { value: unknown; render: (value: unknown) => ReactNode }) {
  const tr = useT();
  if (value === null || value === undefined || value === "")
    return <s>{tr("record.value.empty")}</s>;
  const shown = render(value);
  return typeof shown === "string" && shown.trim().length <= 2 ? (
    <span className={s.short}>{shown}</span>
  ) : (
    <s className={s.keep}>{shown}</s>
  );
}
