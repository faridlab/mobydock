# Report pages

A **report page** is a full page of one app's numbers over a period the person picks: how it went against the period
before, the figures that matter, and the rows behind them, with a file to take away. It is not a collection's own
report (`descriptor.report`, `/<app>/<resource>/report`: a few fixed figures of one list, no period); it is the page
an app's overview links to with `reportPages` ([app-overview](app-overview.md) section 3.2.1).

The parts are in `src/components/report/`, exported from `@/components/shared`. None knows a service, a product or a
currency: the product reads its own reports and hands the parts what to draw.

## 1. The parts

| Part                     | What it does                                                                                                                                       |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `useReportPeriod(first)` | The period the page is on (a month unless told otherwise, the one running now), with the days it covers and the days to compare with               |
| `reportSpans`            | The same arithmetic without the state: a selection to `{ period, span, previous }`, or null while a custom range misses an end                     |
| `againstWords`           | What the comparison is against, in words ("the month before", "the 7 days before"), for a change chip                                              |
| `ReportFrame`            | The page: title with the days it covers under it, then a bar with `PeriodControl` and the page's own controls; asks for the missing end of a range |
| `ReportTiles`            | A row of headline figures, each with a change chip against the period before; one loading, failed and stale state for the row                      |
| `ReportTable`            | Rows the service answered whole, sorted and paged in the browser (`useLocalTable` over `DataTable`); a phone gets cards                            |
| `ReportExport`           | A button (one choice) or a menu (several) that queues a file, waits for it and saves it; the product gives `start`, `status` and `save`            |
| `ReportCard` (home)      | The card each block sits in: its title, the days, and the loading, empty and failed states                                                         |

Beside them, the figure parts the home uses: `TrendChart` with `lineUpRuns` for the trend against the earlier
period, `RankBars` for a ranking, `SplitBar` for a split, `Columns` (page) for two cards side by side.

## 2. A page

```tsx
function SalesReport() {
  const { selection, setSelection, today, spans } = useReportPeriod("month");
  // Read each figure over spans.span and, to compare, spans.previous; keep the old answer on screen while a
  // new period loads (placeholderData: keepPreviousData) and pass it as `stale`.
  return (
    <ReportFrame
      title="Sales"
      selection={selection}
      onSelection={setSelection}
      today={today}
      spans={spans}
      actions={<ReportExport choices={…} start={…} status={…} save={…} />}
    >
      <ReportTiles tiles={…} against={againstWords(spans.period, spans.previous)} />
      <ReportCard title="Sold" state={{ data: rows }}>
        {(rows) => <ReportTable rows={rows} columns={columns} sort={[{ id: "revenue", desc: true }]} />}
      </ReportCard>
    </ReportFrame>
  );
}
```

`ReportFrame` renders `children` only when `spans` is not null, so the page may read `spans` inside them without a
guard of its own.

## 3. Rules

- **Days are the store's.** `PeriodSelection` and every span are whole days on the store's clock
  (`setTimezone`), written `YYYY-MM-DD`. How a day goes onto the wire (an offset, an end-of-day rule) is the
  product's, in one function next to its reads.
- **A figure with no meaning is not a zero.** An average of no orders is "-" with no chip: leave `previous` null.
- **Compare like with like.** A figure that should fall (refunds, returns) sets `upIsGood: false`.
- **Sorting and paging are in the browser**, over every row the service answered. A report too large to answer whole
  needs a paged read, not this table.
- **The export is queued.** A large file is made in the background; `ReportExport` waits for it and says so in a
  toast when it cannot (`ExportFailed` carries the service's reason, `ExportTimeout` says it may still arrive).
- **Leave out what the service cannot give.** A filter or a table that needs a read the service lacks is not drawn
  half-working.
- Tests go on a made-up report of the shared fixtures' kind: `src/components/report/report.frame.test.tsx`.
