import { Button, Skeleton } from "@mantine/core";
import { IconArrowRight, IconChartBar, IconCloudOff, IconRefresh } from "@tabler/icons-react";
import { Link, type ToOptions } from "@tanstack/react-router";
import {
  Component,
  type ComponentType,
  type CSSProperties,
  type ErrorInfo,
  type ReactNode,
  useCallback,
  useEffect,
  useState,
} from "react";
import { useAuth } from "@/auth/AuthProvider";
import { Page } from "@/components/page/Page";
import { SkeletonLines } from "@/components/SkeletonLines";
import { formatNumber } from "@/lib/format";
import { useT } from "@/lib/i18n";
import type {
  AppOverview,
  NeedsYouTile,
  OverviewAction,
  OverviewCount,
  OverviewData,
  OverviewPeriod,
  OverviewReport,
  OverviewReportPage,
} from "@/menu";
import { useGo } from "@/paths";
import s from "./overview.module.css";
import { tileResourcePermission, tileTarget, useListTileCount } from "./overviewCounts";

/**
 * The overview frame ("Ringkasan") and its parts: what needs the person, a few reports, and quick actions, in
 * that order, under the app's name. Each tile and each report keeps its own loading, empty and error state and
 * sits behind its own error boundary, so one that fails never blanks the page. The parts are exported for a
 * home page of the product's own, so the home and every app read the same.
 */

/** Keeps one failing part from taking the page with it: it draws `fallback` instead and leaves its siblings. */
class Contained extends Component<
  { fallback: ReactNode; children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown, info: ErrorInfo) {
    // A part of a page failed; the rest goes on. Said in the console so a developer can find it.
    console.error("An overview part failed to draw", error, info.componentStack);
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

/** Whether a part may be seen by the person: its own permission, and its resource's read for a list tile. */
function useAllowed() {
  const { can } = useAuth();
  return (permission: string | undefined) => !permission || can(permission);
}

// ── Needs you ────────────────────────────────────────────────────────────

/** A row of tiles, each a count of what waits for the person and a link to the list of exactly those rows. */
export function NeedsYouTiles({
  tiles,
  period,
  title,
  titleNote,
  allClear,
  look = "count",
  onlyWaiting = false,
}: {
  tiles: readonly NeedsYouTile[];
  period?: OverviewPeriod;
  /** The section's heading; absent, "Needs you". */
  title?: string;
  /** A short line set after the heading, smaller and in the attention colour ("15 to act on"). */
  titleNote?: ReactNode;
  /** What is said when nothing waits anywhere; absent, "Nothing is waiting for you." */
  allClear?: string;
  /**
   * `count` (the default): each tile its label over a large count, amber while something waits. `card`: each tile
   * a white card with its icon in a soft square, the count and the label on one line, the note under them and the
   * tile's way in (`cta`) at its foot.
   */
  look?: "count" | "card";
  /** Draw only the tiles with something waiting, and none when nothing waits: the line then says it alone. */
  onlyWaiting?: boolean;
}) {
  const t = useT();
  const allowed = useAllowed();
  const shown = tiles.filter(
    (tile) => allowed(tile.permission) && allowed(tileResourcePermission(tile)),
  );
  // Undefined while a tile is still counting, null when it could not.
  const [counts, setCounts] = useState<Record<string, number | null | undefined>>({});
  const report = useCallback(
    (key: string, n: number | null | undefined) =>
      setCounts((was) => (was[key] === n ? was : { ...was, [key]: n })),
    [],
  );
  const settled = shown.every((tile) => counts[tile.key] !== undefined);
  const clear = settled && shown.every((tile) => counts[tile.key] === 0);
  // While counting, room is held only for what waited on the last visit, so the page below does not move.
  const [before] = useState(readWaiting);
  const waiting = shown.filter((tile) => counts[tile.key] !== 0).map((tile) => tile.key);
  const remember = settled ? waiting.join(",") : undefined;
  useEffect(() => {
    if (onlyWaiting && remember !== undefined) writeWaiting(remember);
  }, [onlyWaiting, remember]);
  // Every count is in before a card leaves, so the row changes once and not card by card.
  const leftOut = (key: string): LeftOut => {
    if (!onlyWaiting) return "none";
    if (settled) return "zero";
    return before && !before.includes(key) ? "all" : "none";
  };
  if (shown.length === 0) return null;
  return (
    <section className={s.section} aria-label={title ?? t("shell.overview.needsYou")}>
      <div className={s.sectionHead}>
        <h2 className={s.sectionTitle}>
          {title ?? t("shell.overview.needsYou")}
          {titleNote ? <span className={s.sectionNote}>{titleNote}</span> : null}
        </h2>
        {clear ? (
          <p className={s.allClear} role="status">
            {allClear ?? t("shell.overview.allClear")}
          </p>
        ) : null}
      </div>
      <ul
        className={s.tiles}
        data-look={look}
        hidden={onlyWaiting && (settled ? clear : before?.length === 0)}
      >
        {shown.map((tile) => (
          <Contained
            key={tile.key}
            fallback={
              <TileView tile={tile} state={{ count: undefined, error: true }} look={look} />
            }
          >
            {tile.useCount ? (
              <OwnCountTile
                tile={tile}
                period={period}
                onCount={report}
                look={look}
                leftOut={leftOut(tile.key)}
              />
            ) : (
              <ListCountTile tile={tile} onCount={report} look={look} leftOut={leftOut(tile.key)} />
            )}
          </Contained>
        ))}
      </ul>
    </section>
  );
}

type CountReport = (key: string, n: number | null | undefined) => void;

/** When a tile is left out of the row: never, once its count reads zero, or whatever it reads. */
type LeftOut = "none" | "zero" | "all";

const WAITING_KEY = "bb.needsYou.waiting";

/** The tiles that had something waiting on the last visit; null before a first one. */
function readWaiting(): string[] | null {
  try {
    const kept = localStorage.getItem(WAITING_KEY);
    return kept === null ? null : kept.split(",").filter(Boolean);
  } catch {
    return null;
  }
}

function writeWaiting(keys: string): void {
  try {
    localStorage.setItem(WAITING_KEY, keys);
  } catch {
    // Without storage every tile is drawn while counting, as on a first visit.
  }
}

type TileLook = "count" | "card";

function OwnCountTile({
  tile,
  period,
  onCount,
  look,
  leftOut,
}: {
  tile: NeedsYouTile;
  period?: OverviewPeriod;
  onCount: CountReport;
  look: TileLook;
  leftOut: LeftOut;
}) {
  // `useCount` is required on this branch; the frame picks the branch by its presence.
  const state = (tile.useCount as NonNullable<NeedsYouTile["useCount"]>)(period);
  return <TileView tile={tile} state={state} onCount={onCount} look={look} leftOut={leftOut} />;
}

function ListCountTile({
  tile,
  onCount,
  look,
  leftOut,
}: {
  tile: NeedsYouTile;
  onCount: CountReport;
  look: TileLook;
  leftOut: LeftOut;
}) {
  const state = useListTileCount(tile);
  return <TileView tile={tile} state={state} onCount={onCount} look={look} leftOut={leftOut} />;
}

function TileView({
  tile,
  state,
  onCount,
  look = "count",
  leftOut = "none",
}: {
  tile: NeedsYouTile;
  state: OverviewCount;
  leftOut?: LeftOut;
  onCount?: CountReport;
  look?: TileLook;
}) {
  const t = useT();
  const note = tile.useNote?.(state.count);
  const n = state.error ? undefined : state.count;
  const reported = state.error ? null : state.count;
  // The section's "nothing waits" line needs every tile's number: one that failed is not known to be zero.
  useEffect(() => {
    onCount?.(tile.key, reported);
  }, [onCount, tile.key, reported]);
  // A fault tile that could not be counted stays, saying so: hidden, it would read as "no fault".
  if (leftOut === "all") return null;
  if ((tile.hideWhenZero || leftOut === "zero") && !state.error && (n ?? 0) === 0) return null;
  const to = tileTarget(tile);
  const Icon = tile.icon;
  const tone = n !== undefined && n > 0 ? (tile.tone ?? "attention") : undefined;
  const head = (
    <span className={s.tileHead}>
      {Icon ? <Icon size={16} stroke={1.7} /> : null}
      <span className={s.tileLabel}>{tile.label}</span>
    </span>
  );

  if (state.error) {
    return (
      <li className={s.tile} data-state="error">
        {to ? (
          <Link to={to as ToOptions["to"]} className={s.tileLink}>
            {head}
          </Link>
        ) : (
          head
        )}
        <span className={s.tileError}>
          <IconCloudOff size={14} stroke={1.7} aria-hidden />
          {t("shell.overview.countFailed")}
          {state.retry ? (
            <button type="button" className={s.retry} onClick={state.retry}>
              {t("common.retry")}
            </button>
          ) : null}
        </span>
      </li>
    );
  }

  const count =
    state.loading || n === undefined ? (
      <Skeleton height={22} width={44} radius="sm" aria-label={t("shell.overview.loading")} />
    ) : (
      <span className={s.tileCount}>{formatNumber(n)}</span>
    );
  const body =
    look === "card" ? (
      <>
        {Icon ? (
          <span className={s.tileWell} aria-hidden>
            <Icon size={20} stroke={1.7} />
          </span>
        ) : null}
        <span className={s.cardText}>
          <span className={s.cardLine}>
            {count}
            <span className={s.cardLabel}>{tile.label}</span>
          </span>
          {note ? <span className={s.tileNote}>{note}</span> : null}
          {tile.cta && to ? (
            <span className={s.cardCta}>
              {tile.cta}
              <IconArrowRight size={16} stroke={1.8} aria-hidden />
            </span>
          ) : null}
        </span>
      </>
    ) : (
      <>
        {head}
        {state.loading || n === undefined ? (
          <Skeleton height={22} width={44} radius="sm" aria-label={t("shell.overview.loading")} />
        ) : (
          <span className={s.tileCount}>{formatNumber(n)}</span>
        )}
        {note ? <span className={s.tileNote}>{note}</span> : null}
      </>
    );
  return (
    <li
      className={s.tile}
      data-look={look === "card" ? "card" : undefined}
      data-tone={look === "card" ? undefined : tone}
      data-clear={n === 0 || undefined}
    >
      {to ? (
        <Link
          to={to as ToOptions["to"]}
          className={s.tileLink}
          aria-label={n === undefined ? tile.label : `${tile.label}: ${formatNumber(n)}`}
        >
          {body}
        </Link>
      ) : (
        <span className={s.tileLink}>{body}</span>
      )}
    </li>
  );
}

// ── Reports ──────────────────────────────────────────────────────────────

/**
 * One report card with the states every report shares: a placeholder while it loads, one quiet line when there
 * is nothing to show, and its own error with Try again. `children` draws only the data.
 */
export function ReportCard<T>({
  title,
  badge,
  sub,
  to,
  actions,
  state,
  isEmpty,
  empty,
  span,
  children,
}: {
  title: string;
  /** A small mark set beside the title: how the figure moved (a `FigureChange` chip). */
  badge?: ReactNode;
  /** One quiet line under the title: the period it covers. */
  sub?: string;
  to?: string;
  /** Controls of the card's own in its head, before "See all" (a period switch). */
  actions?: ReactNode;
  state: OverviewData<T>;
  isEmpty?: (data: T) => boolean;
  empty?: string;
  span?: 1 | 2 | 3;
  children: (data: T) => ReactNode;
}) {
  const t = useT();
  const data = state.data;
  return (
    <section
      className={s.report}
      data-span={span && span > 1 ? span : undefined}
      aria-label={title}
    >
      <div className={s.reportHead}>
        <div className={s.reportTitles}>
          {badge ? (
            <div className={s.reportTitleRow}>
              <h3 className={s.reportTitle}>{title}</h3>
              {badge}
            </div>
          ) : (
            <h3 className={s.reportTitle}>{title}</h3>
          )}
          {sub ? <p className={s.reportSub}>{sub}</p> : null}
        </div>
        {actions || to ? (
          <div className={s.reportActions}>
            {actions}
            {to ? (
              <Link to={to as ToOptions["to"]} className={s.seeAll}>
                {t("shell.overview.seeAll")}
              </Link>
            ) : null}
          </div>
        ) : null}
      </div>
      <div className={s.reportBody}>
        {state.error ? (
          <ReportError retry={state.retry} />
        ) : data === undefined || state.loading ? (
          <SkeletonLines lines={3} title={false} p={0} label={t("shell.overview.loading")} />
        ) : isEmpty?.(data) ? (
          <p className={s.empty}>{empty ?? t("shell.overview.empty")}</p>
        ) : (
          children(data)
        )}
      </div>
    </section>
  );
}

function ReportError({ retry }: { retry?: () => void }) {
  const t = useT();
  return (
    <div className={s.reportError} role="alert">
      <IconCloudOff size={16} stroke={1.6} aria-hidden />
      <span>{t("shell.overview.reportFailed")}</span>
      {retry ? (
        <Button
          size="xs"
          variant="default"
          leftSection={<IconRefresh size={14} stroke={1.8} />}
          onClick={retry}
        >
          {t("common.retry")}
        </Button>
      ) : null}
    </div>
  );
}

function ReportFromHook({ report, period }: { report: OverviewReport; period?: OverviewPeriod }) {
  const state = report.useData(period);
  return (
    <ReportCard
      title={report.title}
      sub={report.byPeriod ? period?.label : undefined}
      to={report.to}
      state={state}
      isEmpty={report.isEmpty}
      empty={report.empty}
      span={report.span}
    >
      {(data) => report.render(data, period)}
    </ReportCard>
  );
}

/** The reports, in a grid of up to three columns; a phone stacks them. */
export function OverviewReports({
  reports,
  pages = [],
  period,
  title,
}: {
  reports: readonly OverviewReport[];
  /** Links to the app's full report pages, in the section's head. */
  pages?: readonly OverviewReportPage[];
  period?: OverviewPeriod;
  title?: string;
}) {
  const t = useT();
  const allowed = useAllowed();
  const shown = reports.filter((r) => allowed(r.permission));
  const links = pages.filter((p) => allowed(p.permission));
  if (shown.length === 0 && links.length === 0) return null;
  return (
    <section className={s.section} aria-label={title ?? t("shell.overview.reports")}>
      <div className={s.sectionHead}>
        <h2 className={s.sectionTitle}>{title ?? t("shell.overview.reports")}</h2>
        {links.length > 0 ? (
          <nav className={s.reportPages} aria-label={t("shell.overview.reportPages")}>
            {links.map((page) => {
              const Icon = page.icon ?? IconChartBar;
              return (
                <Link key={page.key} to={page.to as ToOptions["to"]} className={s.reportPage}>
                  <Icon size={16} stroke={1.7} aria-hidden />
                  {page.label}
                  <IconArrowRight size={14} stroke={1.8} aria-hidden />
                </Link>
              );
            })}
          </nav>
        ) : null}
      </div>
      <div className={s.reports}>
        {shown.map((report) => (
          <Contained
            key={report.key}
            fallback={
              <ReportCard
                title={report.title}
                span={report.span}
                state={{ data: undefined, error: true }}
              >
                {() => null}
              </ReportCard>
            }
          >
            <ReportFromHook report={report} period={period} />
          </Contained>
        ))}
      </div>
    </section>
  );
}

/** A report's headline: one large figure, never broken across lines, with a caption and a change under it. */
export function ReportFigure({
  value,
  caption,
  change,
}: {
  value: ReactNode;
  caption?: ReactNode;
  /** A `FigureChange`, or any short line saying how it moved. */
  change?: ReactNode;
}) {
  // A written figure says how long it is, so the style can draw a long amount smaller than a narrow card.
  const chars =
    typeof value === "string" || typeof value === "number" ? String(value).length : undefined;
  return (
    <div className={s.figure}>
      <span className={s.figureValue} style={{ "--figure-chars": chars } as CSSProperties}>
        {value}
      </span>
      {caption ? <span className={s.figureCaption}>{caption}</span> : null}
      {change ? <span className={s.figureChange}>{change}</span> : null}
    </div>
  );
}

/** One row of a report's short list. */
export interface ReportRow {
  key: string;
  /** A small mark before the label: what kind of thing the row is. */
  icon?: ComponentType<{ size?: number | string; stroke?: number }>;
  label: ReactNode;
  /** A quiet second line under the label. */
  sub?: ReactNode;
  /** The figure on the right, in tabular numbers. */
  value?: ReactNode;
  /** The record or list the row opens. */
  to?: string;
  /** `attention` puts the value in amber, `danger` in red. */
  tone?: "attention" | "danger";
}

/** A short list inside a report: a label, a quiet line and a figure a row, each row opening its record. */
export function ReportList({ rows, label }: { rows: readonly ReportRow[]; label: string }) {
  return (
    <ul className={s.list} aria-label={label}>
      {rows.map((row) => {
        const Icon = row.icon;
        const inner = (
          <>
            {Icon ? (
              <span className={s.listIcon} aria-hidden>
                <Icon size={16} stroke={1.7} />
              </span>
            ) : null}
            <span className={s.listText}>
              <span className={s.listLabel}>{row.label}</span>
              {row.sub ? <span className={s.listSub}>{row.sub}</span> : null}
            </span>
            {row.value !== undefined ? (
              <span className={s.listValue} data-tone={row.tone}>
                {row.value}
              </span>
            ) : null}
          </>
        );
        return (
          <li key={row.key}>
            {row.to ? (
              <Link to={row.to as ToOptions["to"]} className={s.listRow}>
                {inner}
              </Link>
            ) : (
              <span className={s.listRow}>{inner}</span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

// ── Quick actions ────────────────────────────────────────────────────────

/** The moves started here most often: the first is the filled pill, the rest quiet ones. */
export function QuickActions({
  actions,
  title,
}: {
  actions: readonly OverviewAction[];
  title?: string;
}) {
  const t = useT();
  const allowed = useAllowed();
  const go = useGo();
  const shown = actions.filter((a) => allowed(a.permission));
  if (shown.length === 0) return null;
  return (
    <section className={s.section} aria-label={title ?? t("shell.overview.actions")}>
      <div className={s.sectionHead}>
        <h2 className={s.sectionTitle}>{title ?? t("shell.overview.actions")}</h2>
      </div>
      <div className={s.actions}>
        {shown.map((a, i) => {
          const Icon = a.icon;
          return (
            <Button
              key={a.key}
              className={s.action}
              variant={i === 0 ? "filled" : "default"}
              leftSection={Icon ? <Icon size={16} stroke={1.8} /> : undefined}
              onClick={() => {
                if (a.onClick) a.onClick();
                else if (a.to) go(a.to);
              }}
            >
              {a.label}
            </Button>
          );
        })}
      </div>
    </section>
  );
}

// ── Period switch ────────────────────────────────────────────────────────

/** The span of days the reports read, as a row of pills. */
export function PeriodSwitch({
  periods,
  value,
  onChange,
}: {
  periods: readonly OverviewPeriod[];
  value: string;
  onChange: (id: string) => void;
}) {
  const t = useT();
  return (
    <fieldset className={s.periods} aria-label={t("shell.overview.period")}>
      {periods.map((p) => (
        <button
          key={p.id}
          type="button"
          className={s.period}
          aria-pressed={p.id === value}
          onClick={() => onChange(p.id)}
        >
          {p.label}
        </button>
      ))}
    </fieldset>
  );
}

// ── The frame ────────────────────────────────────────────────────────────

/** An app's overview: its name, the period switch when it has periods, then the three slots in order. */
export function OverviewFrame({ title, overview }: { title: string; overview: AppOverview }) {
  const t = useT();
  const periods = overview.periods ?? [];
  const [periodId, setPeriodId] = useState(
    overview.defaultPeriod && periods.some((p) => p.id === overview.defaultPeriod)
      ? overview.defaultPeriod
      : periods[0]?.id,
  );
  const period = periods.find((p) => p.id === periodId);
  return (
    <Page
      title={title}
      sub={overview.sub ?? t("shell.overview.sub")}
      actions={
        periods.length > 1 && periodId ? (
          <PeriodSwitch periods={periods} value={periodId} onChange={setPeriodId} />
        ) : undefined
      }
    >
      <div className={s.frame}>
        {overview.needsYou?.length ? (
          <NeedsYouTiles tiles={overview.needsYou} period={period} />
        ) : null}
        {overview.reports?.length || overview.reportPages?.length ? (
          <OverviewReports
            reports={overview.reports ?? []}
            pages={overview.reportPages}
            period={period}
          />
        ) : null}
        {overview.actions?.length ? <QuickActions actions={overview.actions} /> : null}
      </div>
    </Page>
  );
}
