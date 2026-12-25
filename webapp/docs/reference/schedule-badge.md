# Reference: where a window of dates stands (`scheduleState`, `ScheduleBadge`)

Banners, campaigns, showcases, promotions and sales all run inside a window of dates, and most have a switch of
their own. A list wants one word for where each stands now. `src/components/schedule/` is that one reading, so the
same dates and the same switch say the same thing on every screen.

```tsx
import { ScheduleBadge, scheduleState } from "@/components/shared";

const state = scheduleState({ starts: row.starts_at, ends: row.ends_at, off: !row.is_visible });
<ScheduleBadge state={state} />;
```

## 1. The states

| State       | When                                                                                          |
| ----------- | --------------------------------------------------------------------------------------------- |
| `off`       | The record's own switch is off, or it is void. Wins over the dates                            |
| `ended`     | The end has passed. The end itself counts as over                                             |
| `scheduled` | The start is still to come                                                                    |
| `live`      | Anything else. A window with no start, or no end, is open on that side; an unreadable date is ignored |

The rules apply in that order: off, then ended, then scheduled. A window whose start lies after its end reads
`ended`.

## 2. `scheduleState(window, options?)`

`window` is `{ starts, ends, off }`; `starts` and `ends` are whatever the record stores (an ISO string, a `Date`, a
number, `null`). Options:

| Option       | Default        | Meaning                                                                                                            |
| ------------ | -------------- | ------------------------------------------------------------------------------------------------------------------ |
| `now`        | the clock      | The moment to judge against: epoch milliseconds or a `Date`. Pass it in a test                                       |
| `parse`      | `readInstant`  | Reads a stored instant into epoch milliseconds, or `null`. A service that sends `"2026-11-26 03:00:00"` meaning UTC supplies its own |
| `endedFirst` | `false`        | Say `ended` for a record whose end has passed even when it is switched off                                           |

A product that has more states than these (a sale that is sold out, a promotion that is void) reads the four first and
refines them: `live` with no stock left is "sold out", an `off` record whose status is `invalid` is "void".

## 3. `ScheduleBadge`

The state as a `StatusPill`: a dot and a word in the state's tone. Words come from the language files
(`shared.schedule.*`); the default tones are `live` green, `scheduled` blue, `ended` and `off` grey
(`SCHEDULE_TONES`).

| Prop     | Meaning                                                                                              |
| -------- | ---------------------------------------------------------------------------------------------------- |
| `state`  | One of the four states                                                                               |
| `words`  | Words a product names differently, per state: `{ live: "On air" }`. States left out keep the language's |
| `tones`  | Tones a product colours differently, per state: `{ scheduled: "warn" }`                              |
| `status` | The value the pill carries as its state when it is not the state's own name                           |

Draw a state the four do not name with `StatusPill` and its own `tone`, as any other status.
