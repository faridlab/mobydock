import { initialsOf } from "@/lib/initials";
import s from "./desk.module.css";

/** What a person's day is on the board. */
export type BoardCell = "free" | "on" | "ask" | "holiday" | "weekend";

export interface BoardRow {
  key: string;
  name: string;
  /** One entry per day of the period, in order. */
  cells: { kind: BoardCell; title?: string }[];
  /** The figure at the row's end: days off, days left. */
  figure: string;
  onOpen?: () => void;
}

const initials = (name: string) => initialsOf(name, "?");

/**
 * The day board: one row a person, one cell a day. It answers the question a
 * list of requests cannot — who ELSE is off that week — at a glance, which is
 * why a leave decision is taken with it in view rather than one row at a time.
 */
export function DayBoard({
  days,
  weekend,
  today,
  rows,
  figureLabel,
}: {
  /** Day numbers of the period: 1…31. */
  days: number[];
  weekend: (d: number) => boolean;
  /** The day number that is today, when today is in the period. */
  today?: number;
  rows: BoardRow[];
  figureLabel: string;
}) {
  return (
    <div className={s.board}>
      <div className={s.boardHead}>
        <span />
        <span className={s.boardCells}>
          {days.map((d) => (
            <span key={d} className={s.boardDay} data-weekend={weekend(d)}>
              {d === 1 || d % 5 === 1 ? d : ""}
            </span>
          ))}
        </span>
        <span style={{ textAlign: "right" }}>{figureLabel}</span>
      </div>
      {rows.map((r) => (
        <div key={r.key} className={s.boardRow}>
          <button type="button" className={s.boardName} onClick={r.onOpen}>
            <span className={s.boardInitials} aria-hidden>
              {initials(r.name)}
            </span>
            <b>{r.name}</b>
          </button>
          <span className={s.boardCells}>
            {r.cells.map((c, i) => (
              <span
                // biome-ignore lint/suspicious/noArrayIndexKey: a cell IS its day
                key={i}
                className={s.cell}
                data-kind={c.kind}
                data-today={today === days[i]}
                title={c.title}
              />
            ))}
          </span>
          <span className={s.boardFig}>{r.figure}</span>
        </div>
      ))}
    </div>
  );
}

/** The key under a board. */
export function BoardLegend({ items }: { items: { kind: BoardCell; label: string }[] }) {
  return (
    <span className={s.boardLegend}>
      {items.map((x) => (
        <span key={x.kind}>
          <i className={s.cell} data-kind={x.kind} />
          {x.label}
        </span>
      ))}
    </span>
  );
}
