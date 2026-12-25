import { Loader, UnstyledButton } from "@mantine/core";
import type { ReactNode } from "react";
import { formatNumber } from "@/lib/format";
import { useT } from "@/lib/i18n";
import s from "./board.module.css";

type Row = Record<string, unknown>;

export interface BoardColumn {
  key: string | null;
  count: number;
  /** Too many to read in place: offered as its own list instead. */
  big: boolean;
  rows: Row[];
  loading: boolean;
}

/**
 * A board: one column per state, in the state's own order, each headed by
 * its word and the server's count, its first cards below and "show more" at
 * the foot. A card opens its record. Cards do not drag between columns: a
 * state changes through the service's own verbs (approve, post), which a drop
 * would bypass, so the record is where a card moves.
 */
export function BoardView({
  columns,
  label,
  card,
  onOpen,
  onMore,
  onOpenAsList,
  emptyMessage,
}: {
  columns: readonly BoardColumn[];
  label: (key: string | null) => ReactNode;
  card: (row: Row) => ReactNode;
  onOpen?: (row: Row) => void;
  onMore: (key: string | null) => void;
  onOpenAsList: (key: string | null) => void;
  emptyMessage?: string;
}) {
  const t = useT();
  if (columns.length === 0)
    return <div className={s.empty}>{emptyMessage ?? t("views.board.empty")}</div>;
  return (
    <div className={s.board}>
      {columns.map((c) => (
        <section
          key={c.key ?? "∅"}
          className={s.column}
          aria-label={String(c.key ?? t("views.board.none"))}
        >
          <header className={s.head}>
            <span className={s.label}>{label(c.key)}</span>
            <span className={s.count}>{formatNumber(c.count)}</span>
          </header>
          <div className={s.cards}>
            {c.big ? (
              <button type="button" className={s.asList} onClick={() => onOpenAsList(c.key)}>
                {t("views.board.tooMany", { count: c.count })}
              </button>
            ) : c.loading ? (
              <Loader size="xs" color="var(--bb-dim)" m="md" />
            ) : (
              <>
                {c.rows.map((r) => (
                  <UnstyledButton
                    key={String(r.id)}
                    className={s.card}
                    onClick={onOpen ? () => onOpen(r) : undefined}
                    component={onOpen ? "button" : "div"}
                  >
                    {card(r)}
                  </UnstyledButton>
                ))}
                {c.rows.length < c.count ? (
                  <button type="button" className={s.more} onClick={() => onMore(c.key)}>
                    {t("views.group.more", { shown: c.rows.length, count: c.count })}
                  </button>
                ) : null}
              </>
            )}
          </div>
        </section>
      ))}
    </div>
  );
}
