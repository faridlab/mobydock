import type { ReactNode } from "react";
import { Page } from "@/components/page/Page";
import { useT } from "@/lib/i18n";
import type { PeriodId, PeriodSelection } from "@/lib/period";
import { spanWords } from "@/lib/period";
import { PeriodControl } from "../figures/PeriodControl";
import s from "./report.module.css";
import type { ReportSpans } from "./reportPeriod";

/**
 * The frame every full report page shares: the title with the days it covers named under it, a bar with the period
 * control and, at its end, the page's own controls (an export), then the report as a column of cards. The bar sits
 * under the title rather than beside it, so a long title keeps its line. While a custom range misses an end there
 * is nothing to read, so the frame says to pick one instead of drawing `children`.
 *
 * The page keeps the period with `useReportPeriod` and reads each figure over `spans.span` and, to compare,
 * `spans.previous`.
 */
export function ReportFrame({
  title,
  sub,
  selection,
  onSelection,
  today,
  spans,
  periods,
  actions,
  backButton,
  breadcrumb,
  children,
}: {
  title: ReactNode;
  /** Under the title; absent, the days the report covers. */
  sub?: ReactNode;
  selection: PeriodSelection;
  onSelection: (next: PeriodSelection) => void;
  today?: string;
  spans: ReportSpans | null;
  /** Which periods the switch offers; absent, all five. */
  periods?: readonly PeriodId[];
  /** The page's own controls beside the period: an export. */
  actions?: ReactNode;
  backButton?: ReactNode;
  breadcrumb?: ReactNode;
  children: ReactNode;
}) {
  const t = useT();
  return (
    <Page
      title={title}
      sub={sub ?? (spans ? spanWords(spans.span, spans.period) : undefined)}
      backButton={backButton}
      breadcrumb={breadcrumb}
    >
      <div className={s.frame}>
        <div className={s.bar}>
          <PeriodControl value={selection} onChange={onSelection} periods={periods} today={today} />
          {actions ? <div className={s.barEnd}>{actions}</div> : null}
        </div>
        {spans ? children : <p className={s.hint}>{t("shell.report.pickRange")}</p>}
      </div>
    </Page>
  );
}
