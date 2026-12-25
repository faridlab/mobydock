import type { ReactNode } from "react";
import { FigureChange } from "@/components/figures/Figures";
import { ReportCard, ReportFigure } from "@/features/home/Overview";
import s from "./report.module.css";

/** One figure of a report's row: its name, its value and, when it has a comparison, how it moved. */
export interface ReportTile {
  key: string;
  label: string;
  /** The figure as written ("Rp 1.200.000", "34"); a figure with no meaning here ("-") says so itself. */
  value: ReactNode;
  /** The figure itself and the one it is compared with, for the change chip; leave `previous` null for no chip. */
  current?: number;
  previous?: number | null;
  /** A quiet line under the figure. */
  caption?: ReactNode;
  /** False for a figure that should fall (refunds, returns): a rise is then drawn as the bad way. */
  upIsGood?: boolean;
}

/**
 * A row of the report's headline figures, each with its change against the period before as a chip. The row
 * keeps one loading, failed and stale state for all of its tiles (`state`), since they come from the same reads.
 * Four to a row on a wide screen, two on a narrow one.
 */
export function ReportTiles({
  tiles,
  against,
  loading,
  error,
  retry,
  stale,
}: {
  tiles: readonly ReportTile[];
  /** What the change is against, said after "vs": see `againstWords`. */
  against: string;
  loading?: boolean;
  error?: unknown;
  retry?: () => void;
  /** The tiles show the last answer while a new one loads: they are dimmed. */
  stale?: boolean;
}) {
  return (
    <div className={s.tiles} data-stale={stale || undefined}>
      {tiles.map((tile) => (
        <ReportCard key={tile.key} title={tile.label} state={{ data: tile, loading, error, retry }}>
          {(d) => (
            <ReportFigure
              value={d.value}
              caption={d.caption}
              change={
                d.previous === null ||
                d.previous === undefined ||
                d.current === undefined ? undefined : (
                  <FigureChange
                    current={d.current}
                    previous={d.previous}
                    against={against}
                    upIsGood={d.upIsGood}
                    look="chip"
                  />
                )
              }
            />
          )}
        </ReportCard>
      ))}
    </div>
  );
}
