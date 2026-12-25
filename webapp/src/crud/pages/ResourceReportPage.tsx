import { Anchor, Button, Loader } from "@mantine/core";
import { IconArrowRight } from "@tabler/icons-react";
import { useQuery } from "@tanstack/react-query";
import { Columns, RankBars } from "@/components/figures/Figures";
import { LoadError } from "@/components/LoadError";
import { BackButton, Crumbs, PageHeading } from "@/components/PageHeading";
import { Panel } from "@/components/primitives";
import type { ReportFigure } from "@/crud/types";
import { formatDateTime } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { midSentence } from "@/lib/words";
import { findApp } from "@/menu";
import { paths, useGo } from "@/paths";
import { useAppContext } from "@/shell/context";
import s from "./resourceReportPage.module.css";

/**
 * A collection's report (`/:app/:resource/report`), opened from the list's menu: a row of figures, a ranking beside
 * the last periods as columns, and a link to the records that need a look. What it shows is the resource's own
 * (`report.load`); the page only lays it out, so every collection's report reads the same way.
 */
export function ResourceReportPage() {
  const t = useT();
  const go = useGo();
  const { appId, resourceId, resource, live } = useAppContext();
  const report = live?.descriptor.report;
  const read = useQuery({
    queryKey: ["report", resourceId],
    queryFn: () => (report as NonNullable<typeof report>).load(),
    enabled: Boolean(report),
    meta: { persist: false },
  });

  if (!resource || !resourceId || !report) {
    return <PageHeading title={t("list.unknown.title")} sub={t("list.report.none")} />;
  }

  const toList = () => go(paths.list(appId, resourceId));
  const data = read.data;
  const updated = data ? formatDateTime(data.updatedAt ?? new Date(read.dataUpdatedAt)) : null;

  return (
    <>
      <PageHeading
        title={t("list.report.title", { label: resource.label })}
        sub={
          updated
            ? t("list.report.sub", { plural: midSentence(resource.plural), time: updated })
            : undefined
        }
        backButton={<BackButton label={t("form.backToList")} onClick={toList} />}
        breadcrumb={
          <Crumbs
            items={[
              ...(findApp(appId)?.name ? [{ label: findApp(appId)?.name ?? "" }] : []),
              { label: resource.label, onClick: toList },
            ]}
          />
        }
        actions={
          <Button variant="default" onClick={() => void read.refetch()} loading={read.isFetching}>
            {t("common.reload")}
          </Button>
        }
      />

      {read.isLoading ? (
        <div className={s.centre}>
          <Loader size="sm" />
        </div>
      ) : read.error ? (
        <Panel>
          <LoadError
            error={read.error}
            what={midSentence(resource.plural)}
            onRetry={() => void read.refetch()}
          />
        </Panel>
      ) : data ? (
        <div className={s.report}>
          <section className={s.figures} aria-label={t("list.report.figures")}>
            {data.figures.map((f) => (
              <ReportFigureCard key={f.label} figure={f} />
            ))}
          </section>

          {data.ranking || data.periods ? (
            <div className={s.charts}>
              {data.ranking ? (
                <Panel className={s.card}>
                  <h2 className={s.cardTitle}>{data.ranking.title}</h2>
                  {data.ranking.subtitle ? (
                    <p className={s.cardSub}>{data.ranking.subtitle}</p>
                  ) : null}
                  <RankBars
                    label={data.ranking.title}
                    items={data.ranking.items.map((i) => ({
                      ...i,
                      display: i.value.toLocaleString(),
                    }))}
                  />
                </Panel>
              ) : null}
              {data.periods ? (
                <Panel className={`${s.card} ${s.periods}`}>
                  <h2 className={s.cardTitle}>{data.periods.title}</h2>
                  {data.periods.subtitle ? (
                    <p className={s.cardSub}>{data.periods.subtitle}</p>
                  ) : null}
                  <div className={s.columns}>
                    <Columns label={data.periods.title} items={data.periods.items} />
                  </div>
                  {data.periods.caption ? (
                    <p className={s.cardSub}>{data.periods.caption}</p>
                  ) : null}
                </Panel>
              ) : null}
            </div>
          ) : null}

          {data.link ? (
            <Anchor
              component="button"
              type="button"
              className={s.link}
              onClick={() => go(paths.list(appId, resourceId, data.link?.where))}
            >
              {data.link.label}
              <IconArrowRight size={16} aria-hidden />
            </Anchor>
          ) : null}
        </div>
      ) : null}
    </>
  );
}

function ReportFigureCard({ figure: f }: { figure: ReportFigure }) {
  return (
    <Panel className={s.figure}>
      <span className={s.figureLabel}>{f.label}</span>
      <span className={s.figureValue}>
        {typeof f.value === "number" ? f.value.toLocaleString() : f.value}
      </span>
      {f.note ? (
        <span className={s.figureNote} data-trend={f.trend ?? "flat"}>
          {f.note}
        </span>
      ) : null}
    </Panel>
  );
}
