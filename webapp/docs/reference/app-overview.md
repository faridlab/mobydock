# App overviews

What opening an app shows: its **overview**, one page that says what waits for the person, how the app's work is
going, and the moves they start most often. A product writes one for an app only where it says something the
sidebar does not; an app without one opens its first screen.

The frame is `src/features/home/Overview.tsx` (`OverviewFrame` and its parts), drawn by `AppHomePage` on
`/<app>`. The shapes and the registry are `src/menu/overview.ts`, exported from `@/menu`.

## 1. Where opening an app goes

| The app                                 | Opening it shows                                                          |
| --------------------------------------- | ------------------------------------------------------------------------- |
| has an overview (`setAppOverviews`)     | the overview                                                              |
| has none                                | its first screen the person may see                                       |
| sets `landing: "first-item"`            | its first screen, even when it has an overview (settings, a theme editor) |
| has no screen the person may see at all | a quiet "nothing here for you yet"                                        |

The router decides before the page loads: the `/$appId` route's `beforeLoad` asks `landingItem(appId, can)` and
redirects when it answers an item ([menu-registry](menu-registry.md)). There is no page of links that repeats
the sidebar, and no "back to the dashboard" link: the rail and the sidebar's home row already go there.

## 2. Giving the engine the overviews

Once at startup, after `setMenu`, keyed by app id:

```ts
import { setAppOverviews } from "@/menu";
import { ordersOverview } from "@/screens/overview/orders";

setAppOverviews({ orders: ordersOverview });
```

Words are read each time the page is drawn, so write them as getters and they follow the language:

```ts
const tile = {
  key: "to-ship",
  get label() {
    return t("orders.overview.toShip");
  },
  tab: { resource: "order", id: "to_ship" },
};
```

## 3. The three slots

The page heading is the app's name with one line under it (`sub`, else "Overview"). The slots follow in this
order; a slot with nothing in it is left out.

### 3.1 Needs you (`needsYou`)

A row of tiles; on a phone, two a row. Each tile is a count and a link to the list of exactly the rows it
counts. Its count comes from one of three places:

| Field                             | Counted                                                            | Opens                                                  |
| --------------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------ |
| `tab: { resource, id }`           | that status tab of the resource's list, the way the list counts it | the list on that tab (`?tab=<id>`)                     |
| `where: { resource, conditions }` | the list narrowed to the conditions (`field`, `op`, `value`)       | the list narrowed to them (`?where=`), shown as a chip |
| `useCount(period)` + `to`         | a React hook of the product's own, answering `OverviewCount`       | `to`                                                   |

A `tab` tile reads the resource's own tabs (`tabs` in its config), else the tab the list derives for one value
of its status field. Prefer it: the tile, the tab and anything else that reads the tab then agree by
construction. `to` on a `tab` or `where` tile replaces the list link.

How a tile reads:

- **Something waits**: amber wash, the number in amber. `tone: "danger"` makes it red, for a fault rather than
  work (paid but cannot be filled).
- **Nothing waits**: the tile stays in its place, quiet, the zero in a faint grey. When every tile counts zero the
  section says so once ("Nothing is waiting for you.").
- **Loading**: a short placeholder bar in place of the number.
- **Failed**: the tile says it could not count, with Try again; the label still links to the list. The other
  tiles go on, and the section does not say nothing waits. A `hideWhenZero` tile that failed stays too.
- `hideWhenZero: true` keeps a rare fault from taking a place while there is none.
- `useNote(count)` adds a quiet second line ("oldest 2 h", a sum of money).
- `permission` hides a tile from a person without it; a `tab` or `where` tile also needs its resource's read
  permission.

The whole tile is the link, at least 88px tall: a comfortable target on a phone.

### 3.2 Reports (`reports`)

Small cards in a grid of three columns (two on a narrow screen, one on a phone). `span: 2 | 3` widens one.

```ts
const sales: OverviewReport<SalesRow> = {
  key: "sales",
  title: "Sales",
  byPeriod: true, // the card names the period under its title
  to: "/orders/order", // "See all"
  useData: (period) => dataOf(useQuery({ queryKey: ["sales", period?.days], queryFn: … })),
  isEmpty: (row) => row.orders === 0,
  empty: "No orders in this period.",
  render: (row) => <Figure …/>,
};
```

The frame owns the states: a placeholder while `loading` (or no data yet), the `empty` line when `isEmpty`
answers true, and the card's own error with Try again when `error` is set. `render` draws only the data. A
report that throws while drawing shows the same error card; the page goes on.

Two parts draw the usual bodies: `ReportFigure` (one large figure that never wraps, a caption and a change) and
`ReportList` (a short list, a label, a quiet line and a figure a row, each row opening its record, at least 40px
tall, with an optional `icon` for the kind of thing a row is). Beside them, the figure parts of `src/components/figures/Figures.tsx` (`Columns`, `SplitBar`, `RankBars`,
`FigureChange`) fit a report card.

`TrendChart` (`src/components/figures/TrendChart.tsx`) draws a figure over time against the same span before it
("this month" beside "last month") for a trend card: `points` of `{ key, label, title?, value, previous?,
previousTitle? }`, `seriesLabel`, `previousLabel` (left out for a single run, which then has no legend), `format` for
a figure in full and `formatTick` for the axis. Both runs share one value axis from zero: two measures (revenue and
orders) are two charts or a switch between them, never a second axis. The current run is the accent with a light wash,
the earlier one grey (`--bb-trend-current` and `--bb-trend-previous` rename them); a hairline and a tooltip give both
figures at the nearest moment, ←/→ read it from the keyboard, the newest figure is written at the end of its line, a
button turns it into a table of every moment, a missing figure (null) breaks the line, and `stale` dims the last
picture while new figures load.
`curve="smooth"` draws a curve that never overshoots a figure, and `previousLine="dashed"` draws the earlier run
dashed (in the legend and the tooltip too), so the two stay apart without the colours.

A home that compares a period with the one before it puts three parts together, none of them tied to a product:

- `PeriodControl` (`src/components/figures/PeriodControl.tsx`) chooses the days: a switch of day, week, month, year
  and custom (`periods` narrows it), arrows that step to a past period and back to the current one, a button naming
  the span on screen that opens a calendar at the period's own level (with "Last month" and "This month"
  shortcuts), and a date-range field for a custom range. It is controlled by a `PeriodSelection`
  (`{ period, anchor, range }`, `currentPeriod("month")` is the first one) and never offers a day after today.
- `src/lib/period.ts` does the day arithmetic on the store's clock: `resolveSelection` (the days a selection
  covers), `previousSpan` (the days to compare with: a whole period against the whole one before it, a period still
  running against the same days of the one before, a custom range against as many days just before it),
  `spanLabel`, `stepAnchor`, and `bucketDays` with `bucketSize` to sum days into weeks when a span is long.
- `FigureChange` with `look="chip"` on a `ReportFigure` draws each figure's change against that earlier span. Its
  `against` words come from `inputs.periodControl.against.*` or the earlier span's own `spanLabel`.

The page reads each figure over both spans (two reads of the same report with the two spans' days) and lines the
points of the two runs up by position for `TrendChart`; a run that is shorter has no figure at the end (null).

`dataOf(query)` and `countOf(query)` (`src/features/home/overviewCounts.ts`) turn a TanStack query into the
shapes the frame reads.

### 3.2.1 Full report pages (`reportPages`)

A card is a glance; a report with its own period, figures and tables is a page. `reportPages: [{ key, label,
icon?, to, permission? }]` draws one link each in the head of the Reports section (the section is drawn even when
the app has no cards), so the overview is the way in and the sidebar needs no extra item. A link whose `permission`
the person lacks is left out; with none left, nothing is drawn. The page itself is built from the parts in
[report-pages](report-pages.md), and its route should ask the same permission.

### 3.3 Quick actions (`actions`)

`{ key, label, icon?, to? | onClick?, permission? }`. The first one the person may see is the filled pill; the
rest are quiet pills. Each is at least 40px tall, 44px and two a row on a phone.

## 4. Periods

`periods: [{ id, label, days }]` puts a switch in the heading; `defaultPeriod` names the one it opens on (else
the first). The chosen period is handed to every `useData` and `useCount`, so a report reads its figures over
those days. An overview without periods hands them `undefined`.

## 5. A home page of the product's own

The parts are exported for a home page that is not an app's overview, so the home and every app read the same:
`NeedsYouTiles` (`onlyWaiting` draws only the tiles with something waiting, and the one line alone when nothing
waits; the last visit's outcome stands in while they count), `OverviewReports`, `ReportCard` (one card with the shared states, for a report the home draws
itself; `actions` puts a control of its own, such as a `PeriodSwitch`, in its head), `ReportFigure`, `ReportList`,
`QuickActions` and `PeriodSwitch`. A page that lets the person pick any day, week, month, year or range, and compares
it with the one before, uses `PeriodControl` instead of the switch (section 3.2).

## 6. Rules

- An overview says what the sidebar cannot: counts, figures and moves. Never a list of the app's screens.
- A tile links to exactly the rows it counts. When the list cannot be narrowed that way, the tile does not exist.
- A number the service cannot give is left out, never estimated. A figure worked out in the browser is worked out
  from every row it covers (a list that fits in one page), never from a sample.
- Words come from the dictionary; numbers are drawn in tabular figures.
- Tests go on the shared fixtures: `src/__tests__/overview.frame.test.tsx`.
