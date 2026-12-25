# Shared parts for hand-written screens

A screen that is not the engine's (a desk, a wizard, a settings page, an order's packing screen) is built from
the same parts the engine uses, so it does not read as a second design system. Everything below is exported
from one place:

```ts
import { Page, Card, EmptyState, StatusPill, MoneyInput /* … */ } from "@/components/shared";
```

**Code the start page loads imports a part from its own file, not from this barrel.** The barrel re-exports the
form inputs, the save bar, bulk editing, the inbox frame and the report parts, and the bundler cannot prove each of
those modules free of side effects, so one import of the barrel from anything the first load reaches (the router,
the resource configs, a menu or a shell part) keeps every one of them in the first load. Write
`import { Card } from "@/components/page/Card"` there (§1 says where each part lives). A screen that loads on
demand may use the barrel. `src/__tests__/firstLoad.graph.test.ts` fails with the import chain when the start
page reaches the barrel.

The look is the calm and tactile one: cards radius 16 with a hairline and no shadow, fields and rows radius 10,
buttons fully round, one status language, a near-black pill for the main action, the accent only for focus
and selection. Labels are sentence case. Every word is an i18n key in `en` and `id` (area `shared`, plus
`common.copy`, `common.copied`, `inputs.skeleton.loading`). Under 640px every tap target is at least 40px.
The skeleton has one light theme; there is no dark variant to match.

## 1. Where things are

| Part                                                             | Source                                                         |
| ---------------------------------------------------------------- | -------------------------------------------------------------- |
| `Page`, `PAGE_WIDTH`, `Card`, `StickyActionBar`, skeletons       | `src/components/page/`                                         |
| `PageHeading`, `BackLink`                                        | `src/components/PageHeading.tsx` (the engine's own heading)    |
| `EmptyState`, `StatusPill`                                       | `src/components/primitives.tsx`                                |
| `LoadError`, `SkeletonLines`                                     | `src/components/LoadError.tsx`, `SkeletonLines.tsx`            |
| `MoneyInput`, `DateTimeInput`, `NumberWithUnit`                  | `src/components/form/`                                         |
| `MinorMoneyInput`, `formatMinor`, `parseMinor` (integer minor units) | `src/components/form/`, `src/lib/minorMoney.ts`            |
| `Locked`, `Lock`, `useLacks`                                     | `src/components/page/Locked.tsx`, `src/auth/locks.ts`          |
| `CopyField`, `RowsEditor`, `ChipInput`                           | `src/components/form/`                                         |
| `setTimezone`, `getTimezone`, `zoneLabel`, zoned input           | `src/lib/format.ts`                                            |
| Page width and title tokens                                      | `src/components/theme/tokens.css`                              |
| `SaveScope`, `SaveBar`, settings sections, section index         | `src/components/save/`                                         |
| `Columns`, `Callout`, `StepBar`, `Timeline`, `TextLink`          | `src/components/page/`                                         |
| `CopyIconButton`, `SlotPicker`, `ScanCodeButton`                 | `src/components/form/`                                         |
| `ImagePreview`, `ChecklistPicker`                                | `src/components/form/`                                         |
| `WeekdayPicker`, `DateListInput`                                 | `src/components/form/`                                         |
| `Checklist`, `PhotoStrip`                                        | `src/components/page/`                                         |
| `OutlineEditor` and its rules (`moveBy`, `moveTo`, …)            | `src/components/outline/`                                      |
| `LocationPicker`, the `geo-pin` molecule                         | `src/components/map/`, `src/components/form/molecules/`        |
| `ScheduleBadge`, `scheduleState`                                 | `src/components/schedule/` ([schedule-badge](schedule-badge.md)) |
| `setStatusTones`                                                 | `src/components/theme/tone.ts`                                 |
| `MasterDetail`, `PaneScroll`, `PaneHeader`, `PaneTitle`, `useMasterDetail` | `src/components/inbox/MasterDetail.tsx`              |
| `ConversationList`, `conversationTime`                           | `src/components/inbox/` ([conversation-list](conversation-list.md)) |
| `ThreadView`, `Bubble`, `DayDivider`, `ThreadNotice`, `JumpPill`, `Typing`, `StaffNote`, `CollisionBanner` | `src/components/inbox/ThreadParts.tsx` |
| `groupPositions`, `deliveryLines`, `dayDividers`, `nextDelivery` | `src/components/inbox/threadRules.ts` (vectors in `threadRules.vectors.json`) |
| `Composer`, `ComposerTool`, `SuggestionList`, composer rules     | `src/components/inbox/Composer.tsx`, `composerRules.ts`        |
| `groupByDay`, `dayLabel`, `useStickToBottom`                     | `src/components/inbox/thread.ts`, `useStickToBottom.ts`        |
| `BottomSheet`, `Stars`, `useVisualViewport`                      | `src/components/`, `src/lib/useVisualViewport.ts`              |
| `RecordPicker`, `RecordCard`                                     | `src/components/RecordPicker.tsx`, `RecordCard.tsx`            |
| `BulkEditTable`, `QuickFill`, `useBulkEditSection`               | `src/components/bulk/` ([bulk-edit-table](bulk-edit-table.md)) |
| `RequestedFiles`, `pollInterval`, `canDownload`, `isExpired`     | `src/components/requestedFiles/`                               |

## 2. The page: `Page`, `PageHeading`, `BackLink`

The engine's pages and a custom page open with the same heading: a 29px title (24px on a phone), one sentence
under it, the page's actions on the right (wrapping under the title on a phone), and an optional way back or
trail above.

```tsx
<Page
  title="Order 1042"
  sub="Placed today, paid by transfer"
  back={<BackLink onClick={() => navigate({ to: "/orders" })}>Orders</BackLink>}
  actions={<Button>Pack order</Button>}
  width="wide"
>
  <Card title="Items">…</Card>
  <Card title="Delivery">…</Card>
</Page>;
```

`width` is one of three tokens, never a number of a screen's own: `form` (`--bb-page-form`, 720px, a form or
a settings column), `wide` (`--bb-page-wide`, 1120px, several cards or a table) and `full`. `Page` keeps the
heading and the body to the same width so the heading's actions line up with the content's right edge. Use
`PageHeading` alone where the screen builds its own body.

## 3. `Card`

The one card: radius 16, hairline, a header (`title`, `description`, `actions`), the body, and an optional
`footer` strip for the card's own buttons. `flush` runs a table or list edge to edge.

```tsx
<Card
  title="Shipping"
  description="Where parcels leave from."
  actions={<Button variant="default">Edit</Button>}
>
  …
</Card>;
```

`collapsible` makes the header a button that folds the body away, for a long phone screen where a card is read
less often (a payment, a history). Folded, `summary` stands under the title, so the card still says the one thing
that matters; it opens folded unless `defaultOpen`.

```tsx
<Card title="Payment" collapsible summary="Total Rp 7.267.000 · Paid">
  …
</Card>;
```

Do not restate a card with `Paper` and a radius. `Panel` (in `primitives`) is the older building block the
engine's own pages use; a custom screen takes `Card`.

### `Columns`, for a record's own screen

```tsx
<Columns
  main={
    <>
      <Card title="Items">…</Card>
      <Card title="Payment">…</Card>
    </>
  }
  aside={<Card title="Buyer">…</Card>}
/>;
```

The main column takes the room, the side one keeps 320px (`asideWidth`). Under `COLUMNS_STACK_BELOW` (760px) of
its own width, not the window's, the side column goes under the main one, so a screen beside the record panel
stacks as a small window does (`data-columns="1|2"`). Each column is a stack of cards 16px apart. A phone screen
whose cards come in another order renders its own column instead.

## 4. `EmptyState`

An icon tile, a title that names what goes here, one sentence on how it gets there, at most one primary
action. It is a centred column of at most 420px (320px with `compact`), so it never stretches to the width of a
table. Use `compact` inside a card, a drawer or a side pane.

```tsx
<EmptyState
  title="No orders yet"
  body="Orders appear here once a buyer checks out."
  action={<Button>Share the store</Button>}
/>
<EmptyState compact title="No notes on this order" />
<EmptyState art="noResults" title="Nothing matches" body="Try another word." />
```

### Art for whole-area states

The skeleton draws each whole-area state with a quiet icon tile (a loader for a wait, placeholder rows for a screen
being fetched). A product with illustrations or a mascot of its own gives one component per kind in its brand layer,
at start-up, and every place of that kind draws it instead; nothing in the engine's pages is edited:

```tsx
import { setStateArt, type StateArtProps } from "@/components/stateArt";

function Empty({ place }: StateArtProps) {
  return <img src="/brand/empty.svg" alt="" width={place === "compact" ? 64 : 96} />;
}
setStateArt("empty", Empty);
```

| Kind                                   | Where it is drawn                                                                                 |
| -------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `empty`                                | `EmptyState` (the default), a table with no rows                                                  |
| `noResults`                            | `EmptyState art="noResults"`: a search or a filter that found nothing                             |
| `error`, `offline`, `forbidden`, `gone` | `LoadError`, by why the load failed (`friendlyError(...).kind`: `failed`, `offline`, `denied`, `gone`) |
| `notFound`, `moduleUnavailable`, `noMembership` | the not-found page, a module the workspace does not run, a person no longer in the workspace |
| `loading`                              | the shell's first load, a screen being fetched (`RoutePending`), a dialog's form while its record loads |
| `done`                                 | the page after a reset link is sent or a password is changed                                      |

The component gets `{ kind, place }`; `place` is `compact` (a card, a drawer, a side pane), `area` (a section of a
screen) or `page` (the subject of a page or the whole window), so it can pick its size. It is drawn inside an
`aria-hidden` box: the words beside it carry the meaning. Draw in tokens (`var(--bb-ink)`) or give an image per look,
so it follows the person's look. `setStateArt(kind, null)` gives the skeleton's drawing back.

## 5. Loading and failing

Show the shape of what is coming, never the word "Loading…":

- `CardSkeleton`, `RowSkeleton rows={4}`, `FormSkeleton fields={5}` match a card, a list and a form;
- `SkeletonLines` is plain lines of text.

Each is a busy `role="status"` with a label (`label="Loading the order"`). A failed load is `LoadError`: a
calm neutral `Card` (a quiet icon tile, never a red alert) that says in plain words what did not load, with a
"Try again" / "Coba lagi" button and the raw message behind "Show details". Render it instead of a count or an
empty list, because a list that failed is not a list with nothing in it.

```tsx
if (query.isPending) return <CardSkeleton />;
if (query.isError) return <LoadError error={query.error} what="the order" onRetry={query.refetch} />;
```

## 6. `StatusPill`

The one status language: a dot and a word in the tone the state has (`good`, `info`, `warn`, `bad`,
`neutral`), read from the same table the list and the record use, so a state looks the same on every screen.

```tsx
<StatusPill status="Paid" />
<StatusPill status="pending_payment" label="Menunggu pembayaran" />   // tone from the value, word from the label
<StatusPill status="Syncing" tone="info" />                          // an explicit tone for a non-record state
```

### `ReadOnlyScope` and `useReadOnly`

```tsx
const readOnly = !can("banner:update");
const save = readOnly ? null : <SaveRow />;
<ReadOnlyScope readOnly={readOnly}>
  <BannerCards />
</ReadOnlyScope>;
```

A screen a role may read but not change: one `Callout` line says so ("You can read this page but not change it",
`message` for another, `null` for none) and a disabled `<fieldset>` (it draws no box) switches off every control
below. What a fieldset cannot switch off (a drop zone, a drag handle, a menu of changes, a Save or Delete verb)
the screen leaves out, asking `useReadOnly()`. Scopes nest: inside a read-only scope a part stays read-only
whatever it says and adds no second line. A `SettingsPage` and a `SettingsSection` take `readOnly` themselves
([save-bar-and-settings](save-bar-and-settings.md)), and a save section inside a read-only scope is never dirty.
It is UX only: the service refuses the change.

### `Callout`

```tsx
<Callout title="Pack the order before 15 Nov" action={<Button>Pack</Button>} />
<Callout tone="bad" title="Paid, but it cannot be fulfilled">The stock ran out after payment.</Callout>
<Callout compact icon={IconNote} title="Buyer's note">Wrap it as a gift</Callout>
```

A message in a well, never a card: what to do next on a record, with the one button that does it (the button
goes under the text on a phone), or, `compact`, a note somebody left, in a grey well with radius 10. `neutral` is
the grey well; `warn` and `bad` take the amber and red of the status language for something that needs the reader.

### `StepBar` and `Timeline`

```tsx
<StepBar label="Progress" current={1} steps={[{ key: "paid", label: "Paid", at: "13 Nov" }, …]} />
<Timeline label="History" entries={[{ key: "2", title: "Shipped", at: "14 Nov", note: "JNE" }, …]} />
```

`StepBar` is a record's road as a short horizontal bar for a screen with no room for the vertical one: the steps
behind ticked in green, the current one ringed (`aria-current="step"`), the rest hollow, each with the time it was
reached. The last step reached is done; `stopped` draws the current one red for a record that left the road there.
`Timeline` is what happened, as a thread of dots in the order given (the screen sorts, newest first), each with a
time, an optional note and an optional tone.

Both take the richer form below through optional props only; a call that uses none draws what it always drew.

**A richer `Timeline`.** On an entry: `state` (`done`, `current`, `upcoming`, `undone`, `gap`), `turn`
(`self` pulses, `other` is a ring: whose move it is, with `current`), `actor` (before the time), `dateTime` (draws
the time in a `<time>`), `amount` (at the end of the title's line, joined by a dotted leader) and `badge` (a
`StatusPill` under the entry). A `state` gives the dot its form, and says the state in words to assistive
technology ("Current: Packed"); `current` carries `aria-current="step"`. In the list, an item
`{ key, divider: "20 Nov", now?: true }` is a separator (a day, a stage, the line for now); `groupTimeline(entries,
groupOf)` inserts one before each run of entries that share a group without reordering them. On the list:
`connector="dotted"` draws the thread as dots, `loading` hollows every dot and sets `aria-busy`.

```tsx
<Timeline
  label="History"
  connector="dotted"
  entries={[
    { key: "u", divider: "Upcoming" },
    { key: "3", title: "Delivered", state: "upcoming", at: "About 22 Nov" },
    { key: "n", divider: "Now", now: true },
    ...groupTimeline(
      [{ key: "2", title: "Packed", state: "current", turn: "self", actor: "Alex", at: "10:42" }, …],
      (e) => dayOf(e), // "20 Nov", or null for none
    ),
  ]}
/>
```

**A richer `StepBar`.** A step may say its own `state` (`done`, `current`, `upcoming`, `failed`), which wins over
the `current` index (now optional) and is also said in words ("Shipped, failed"). `framed` sets the bar in a sunken
well for a card or a sheet; `compact` tightens it. Words are the i18n keys `shared.timeline.*`, in English and
Indonesian.

### `Locked` and `Lock`: a control the person may not use

```tsx
// One control: the function gets the props to spread on it (disabled, described by the reason).
<Locked locked={useLacks("order:refund")} reason="Only an owner can refund">
  {(lock) => <Button {...lock}>Refund</Button>}
</Locked>

// A section: the form controls inside are switched off together, dimmed, with the reason above.
<Locked locked={useLacks("store:pay")} reason="Payout details are for owners">
  <PayoutForm />
</Locked>
```

A locked part stays in its place with a sentence saying why, instead of being left out: a person who sees a
missing button has nothing to ask about, one who sees "Only an owner can refund" knows whom to ask. Not locked,
`Locked` draws nothing of its own (a function child is called with no props), so a screen wraps a control without
a branch. `locked` is `true` unless told otherwise, for a part locked for everyone. `reason` is the product's
own words (it defaults to the generic "You do not have access to this."); the skeleton knows no roles.
`Lock` alone is the glyph and the sentence.

`lacks(can, ...permissions)` and `useLacks(...permissions)` (`src/auth/locks.ts`) are the one test for it: true
when the signed-in caller misses any permission. Use the same call in the menu, so a screen and its entry agree:
`{ key: "refunds", locked: () => lacks(can, "order:refund") }` ([menu-registry](menu-registry.md), `MenuItem.locked`).
A disabled fieldset and a pointer rule are UX only; the service still refuses the change. Inside a
`ReadOnlyScope`, a read-only screen needs no `Locked` on each control: `Locked` is for one part among live ones.

### `PhotoStrip`

```tsx
<PhotoStrip label="Proof" photos={[{ src: proof.url, alt: "Proof of delivery" }]} />
```

A record's photos as small tiles in a row (a proof, a damage report, a receipt). A tile is a button that opens its
photo large over the page, titled by its `alt`; a photo that cannot be loaded shows the "no photo" tile of
`ImagePreview`. It draws nothing when there are no photos. `size` sets the tile's side (72px by default).

`onBroken(photo)` fires when a tile or the open large view fails to load, so a screen whose photo addresses lapse (a
signed link that expires) can read the record again and pass the same photo with a fresh `src`: the tile and the open
view then load it. The strip never retries by itself; the screen keeps its own count so a bad link cannot loop.

### `TextLink`

```tsx
<TextLink to={paths.record("billing", "payment", id)} arrow>See the payment</TextLink>
<TextLink href="tel:+62812345678">0812-345-678</TextLink>
<TextLink onClick={() => setChanging(true)}>Change</TextLink>
```

A link inside a card's text, so it reads as one: the accent colour, underlined on hover, and with `arrow` a
trailing arrow for a link that opens another record. `to` makes a router link, `href` a plain one (`tel:`,
`mailto:`, another site), and neither a button for something done in place. A page's way back stays a `BackLink`
and a page's moves stay buttons.

A plain Mantine `Anchor` wears the same face through the theme: the indigo of links, focus and selection,
darker and underlined on hover. A colour given to one link (`c="dimmed"` on a quiet way back) still wins. Buttons
and the menu's rows keep the primary fill (`--bb-primary-fill`, the ink by default); they are never Anchors.

### `setStatusTones`

```ts
import { setStatusTones } from "@/components/theme/tone"; // a start-up call: not the barrel
setStatusTones({ requested: "warn" });
setStatusTones({ paid: "warn" }, "ticket"); // only the "ticket" resource's states
```

A product gives its own states a tone, or changes the one the skeleton reads off a word ("requested", a state
that waits on the reader, in the amber of "needs you"). Keys are stored values or words; a translated word
(`valueLabels`) follows its stored value. Call it once at startup.

With a resource name as the second argument, the tones hold for that resource's states only, for a value that
means one thing in one list and another elsewhere: "paid" is work waiting on one list and a finished payout on
another. A resource's tone wins over a product-wide one. The list cells, the list's filter and group words, the
record panel and the record page read the resource's tones; a hand-built screen passes the resource to
`toneOf(status, resource)` and gives `StatusPill` the `tone` it returns.

Besides the five meanings (`good`, `info`, `warn`, `bad`, `neutral`) there are two hues, `purple` and `orange`, for
states a design colours apart from those: an order ready to hand over, one in transit. No word takes them on its
own; a product gives them (`setStatusTones({ ready: "purple", delivering: "orange" }, "order")`). They draw from
`--bb-purple*` and `--bb-orange*` in `tokens.css`.

## 7. `StickyActionBar`

The bar a page's main action lives in. On a phone (under 640px) it is pinned to the foot, above the home
indicator, with the primary action as a full-width pill 48px tall, an optional secondary beside it and an
optional "⋯" menu. On a wide screen it is inline at the foot of the page, right-aligned, at the normal size,
with `summary` on its left.

```tsx
<StickyActionBar
  primary={{ label: "Save changes", type: "submit", form: "product-form", loading: saving }}
  secondary={{ label: "Cancel", onClick: back }}
  more={[{ label: "Delete draft", onClick: askToDelete }]}
  summary="3 unsaved changes"
/>;
```

The pinned bar spans the page's 16px gutter. A shell with a bottom tab bar sets `--bb-bottom-inset` to that
bar's height so this one rests on it. The shell's scroll area says how deep its padding is
(`--bb-main-pad-top`, `--bb-main-pad-bottom`), so the pinned bar sits on the screen's edge rather than a
padding's height above it. A danger action is a neutral pill or a "⋯" item; red is only for the confirm
button of its dialog.

`pinned` keeps the bar in view at every width: a rounded strip floating at the foot of the content column on a
wide screen, and on a phone the summary keeps its own line above the buttons. The save bar is built on it.

`alternate` is a second committing action, a neutral pill just before the primary, for a bar with two ways to
finish ("Save as draft" beside "Save and show"); the save bar's `secondary` uses it.

An action with `held: true` looks disabled and is announced as disabled (`aria-disabled`), yet still takes a
press: its `onClick` then explains why it cannot act ("Add a photo first", scrolling to the photos). Use it
instead of `disabled` when a press should point at what is missing. A held or disabled primary stays near-black,
faded, so the bar still shows which way is the main one. On a wide screen the buttons never shrink: a long
summary wraps instead.

A page made of several cards does not put a save in each card: it saves through one `SaveBar`, which appears
only when something changed, and warns before leaving. See [save-bar-and-settings.md](save-bar-and-settings.md).

## 8. Money, time and numbers

### `MoneyInput`

```tsx
<MoneyInput label="Price" value={price} onChange={setPrice} currency="IDR" />;
```

The currency's own prefix (`Rp`), separators and decimal scale (IDR has none, USD two, KWD three), grouped
while typing and after. `value` and `onChange` are numbers or `null`, rounded to the scale, so no float noise
reaches the form. Not negative unless `allowNegative`. `CurrencyInput` (the generic form's input) now takes its
scale from the currency the same way.

### `MinorMoneyInput`: money as integer minor units

```tsx
<MinorMoneyInput label="Shipping fee" currency="IDR" locale="id-ID" value={fee} onChange={setFee} min={0} max={5_000_000_00} />;
```

**The contract.** `value` is a safe integer count of minor units (cents, sen) or `null`, and `onChange` gives the
same. No floating-point number is made on the way: the text is read and written by integer arithmetic and handed
to `Intl` as an exact decimal string, so "12,50" is `1250` and `0.1 + 0.2` cannot happen. It is for a service that
stores money as integers; `MoneyInput` (a number in major units) stays for forms whose service holds major units.

Two numbers describe a currency: the `exponent` (minor units per major unit as a power of ten: how the integer is
read) and `decimals` (digits written when the fraction is zero). They differ for rupiah, which is counted in
hundredths and written whole:

| Currency | exponent | decimals | `19_600_000` reads | `19_600_050` reads |
| -------- | -------- | -------- | ------------------ | ------------------ |
| IDR      | 2        | 0        | `Rp 196.000`       | `Rp 196.000,50`    |
| USD      | 2        | 2        | `$196,000.00`      | `$196,000.50`      |
| JPY      | 0        | 0        | `¥19,600,000`      | (no fraction)      |
| KWD      | 3        | 3        | `KWD 19,600.000`   | `KWD 19,600.050`   |

A fraction that is not zero is always shown in full, never rounded away; a value that carries one is kept as it is.
`exponent` and `decimals` override the currency's own when a service differs. A list of currencies the platform
writes short but counts finer (IDR, IQD, …) is built in, so the exponent does not depend on the browser's data.

- **Typing:** digits, the locale's one decimal mark (none for a currency with no decimals) and, with
  `allowNegative`, a leading minus. Digits are grouped as you type; the caret stays past the same digits. Text
  pasted with a decimal where the currency has none is cut at the mark (never read as 1250 for "12,50"). A
  half-typed "-" or "12," is held and sent as nothing until it is an amount. An amount past a safe integer is
  not sent. Leaving the field writes it in full ("12.5" becomes "12.50").
- **Limits:** `min` and `max` are minor units; `min` is 0 unless `allowNegative`. `clampBehavior="blur"` (default)
  holds an amount inside on blur; `"none"` keeps it, marks the field invalid and names the limit ("Must be at most
  $100.00.").
- **The symbol** is drawn beside the digits on the side the locale puts it (`showSymbol={false}` to leave it out).
  `locale` and `currency` default to `VITE_LOCALE` and `VITE_CURRENCY`.
- A plain controlled component; for react-hook-form wrap it with a controller.

The pure layer is exported too (`@/components/shared`, `src/lib/minorMoney.ts`): `formatMinor(minor, opts)` for a
cell or a label, `parseMinor` / `readMinor(text, opts)` (status `ok`, `empty`, `partial`, `invalid`, `overflow`),
`decimalFromMinor` / `minorFromDecimal` (exact decimal strings for an API that wants one; a JS number is refused on
purpose), `moneyUnits`, `moneyMarks`, `limitBroken` and `clampMinor`. Add minor amounts as plain integers.

The part has a fixture screen (`src/test/screens/PartsScreen.tsx`): run `pnpm dev` and open `/fixtures.html`
(`?look=dark`, `?lang=id`, `?role=owner`, `?w=375`). `vite build` does not include it.

### `DateTimeInput` and the store's time zone

Instants are stored and exchanged in UTC. A store reads them in its own zone. A webapp sets the zone once at
startup, before the first render:

```ts
import { setTimezone } from "@/lib/format";
setTimezone("Asia/Jakarta");
```

It defaults to the browser's zone. Every date formatter in `format.ts` (`formatDate`, `formatDateTime`,
`formatTime`, `formatDay`, …) reads it: an ISO string with `Z` or an offset is an instant and is converted; a
bare stored date ("2026-09-01") is kept as written.

```tsx
<DateTimeInput label="Starts" value={startsAt} onChange={setStartsAt} />;
```

The field is Mantine's `DateTimePicker` (a calendar and a time field in one dropdown), styled like every other
field. It shows and accepts the store's wall-clock time, carries the zone's short label inside the field on the
right (WIB, WITA and WIT for the Indonesian zones, else the platform's abbreviation such as PST) and commits a UTC
ISO string with a `Z` (`"2026-11-19T03:00:00.000Z"` for 10:00 in Jakarta), or `null` when cleared. The generic
form's date-time field (`RHFDateTimeInput`, the `dateTime` input token) is this field. A list cell keeps the
browser's own `datetime-local` editor. The conversions are exported for screens that need them without the
field: `toZonedPicker` and `fromZonedPicker` (the picker's `"YYYY-MM-DD HH:mm:ss"`), `toZonedInput` and
`fromZonedInput` (a `datetime-local` value), and `zoneLabel`. A time the zone skips
(a spring-forward hour) is moved forward; one it repeats reads as the first.

### `NumberWithUnit`

```tsx
<NumberWithUnit
  label="Weight"
  unit="g"
  value={grams}
  onChange={setGrams}
  hint={grams ? `= ${grams / 1000} kg` : undefined}
/>;
```

A number with its unit at the right of the field, thousands grouped by the locale, and a quiet hint under it.

## 9. Small editors

### `CopyField`

```tsx
<CopyField label="Webhook address" value={url} />;
```

A read-only value and a Copy button that says "Copied" for two seconds. It uses `navigator.clipboard`; where
that is missing or refused it selects the text, tries the browser's copy command, and otherwise says to press
Ctrl+C.

`CopyIconButton` is the small form for a value already on screen as text (a number in a heading, a tracking
number in a line): the copy mark, a check for two seconds, and "Copied" said to assistive technology.

```tsx
<CopyIconButton value={order.number} label="order number" />;
```

### `SlotPicker`

```tsx
<SlotPicker
  label="When should the courier collect it?"
  slots={slots}
  value={at}
  onChange={setAt}
/>;
```

One moment chosen from a few offered slots (`{ id, label, hint?, value }`, the value a UTC instant), as pills in a
radio group (arrow keys move the choice, every pill at least 40px tall), with "Other time" / "Waktu lain" for a
moment of the person's own through `DateTimeInput`. Which slots to offer is the screen's; the part only shows and
picks.

### `ScanCodeButton`

```tsx
<TextInput label="Tracking number" rightSection={<ScanCodeButton onScan={setTracking} />} />;
```

Reads a barcode or QR code with the camera (the rear one on a phone) through the browser's own `BarcodeDetector`:
no library, nothing sent anywhere. Where the browser has none (`canScanCodes()` is false: Safari and Firefox
today) it renders nothing and the field stays a typed one. The first code read closes the dialog and is handed
over; the camera is released whatever closes it, and a refused camera is said in the dialog.

### `RowsEditor`

```tsx
<RowsEditor
  columns={[
    { key: "bank", label: "Bank" },
    { key: "number", label: "Account number", inputMode: "numeric" },
  ]}
  rows={rows}
  onChange={setRows}
  what="bank account"
  addLabel="Add bank account"
  max={5}
  errors={{ "1.number": "Digits only" }}
/>;
```

Rows of text or select cells on one grid, each ending in the remove button (`RemoveButton`, named "Remove bank
account 2"), a small Add under the list until `max`. Column labels sit once above the first row; in a narrow
container (a phone) the header drops, each row becomes a small bordered block, and each field carries its label.

A column can bring a field of its own with `render(cell)` (money, a number with its unit): the cell gives the text
value, `onChange`, the label, the `aria-label` and the `classNames` that hide the label under a header. The cell
stays text; the screen reads numbers where it saves.

Rows stack under 440px of room. A row of many fields needs more to sit on one line: `stackAt="wide"` stacks it
under 680px. Where rows stack, columns marked `half: true` pair up on one line (two that follow each other share
it; any other column takes a whole line), so a block of five fields takes three lines. A column label that is wider
than its column is cut with an ellipsis, never wrapped.

A read-only editor (`readOnly`, or inside a `ReadOnlyScope`) shows the rows with their fields off and leaves the
Add and Remove buttons out, so there is nothing to press.

### `RemoveButton`

```tsx
<RemoveButton label="Remove zone Java" onClick={() => removeZone(i)} />;
```

The one remove control for anything a person takes out of a list they are editing (a row, a price tier, a
zone): a bare cross, quiet until pointed at, in a 40px round tap target, named by `label`. It holds no rules: validate where you save and hand
errors back keyed `"<row>.<column>"` (the row from 0). `blankRow`, `withCell` and `withoutRow` are exported for
code that edits the rows itself.

### `ImageDropzone` on a phone

```tsx
<ImageDropzone multiple camera onUpload={send} />;
```

A phone cannot drop a file. With `camera`, a phone or touch screen gets two 48px buttons under the area: "Take
photo" / "Ambil foto" opens the rear camera (`capture="environment"`) and "Gallery" / "Galeri" the photo picker,
several at once with `multiple`. What they bring is checked and sent like a dropped file. A laptop never shows
them.

### `ImagePreview`

```tsx
<ImageDropzone
  variant="tile"
  size={72}
  preview={logo ? <ImagePreview src={logo} alt="Current logo" onBroken={setBroken} /> : undefined}
  onUpload={send}
/>;
{
  broken ? <Text c="var(--bb-dim)">{t("shared.image.broken")}</Text> : null;
}
```

A stored image filling the box it is put in (`fit`: `contain` for a logo, `cover` for a photo). When it cannot
be loaded, the browser's broken mark never shows: the box becomes the grey tile with a crossed-out photo mark,
named "The image could not be loaded" / "Gambar tidak bisa dimuat", and `onBroken(true)` lets the screen say so
in words beside it. A new `src` is tried again.

### `RecordFilesField` and `RecordGallery`: a record's photos

```tsx
const ProductPhotos = (p: CrudFieldInputProps) => (
  <RecordFilesField
    {...p}
    spec={{ table: "products", directory: "products/image", max: 5, keyField: "code" }}
  />
);
export const fields = [{ field: "images", input: ProductPhotos }];
```

A record's photos when the backend keeps them as files of their own, each naming its record (salt's `files`), rather
than as a column: a product's gallery, a shop's logo (`max: 1`, where a new photo replaces the old one). The field
is a list the record carries (a relation read with it, typed as a list of objects so the form gives it this input);
the files themselves never travel in the record's own request.

- **Upload on pick.** Each photo is shrunk in the browser first (`resizeImage`: the longer side to 1600 px, JPEG and
  WebP at 0.82; `resize: false` sends it as it is), then uploaded at once into the first place no other photo holds,
  so a gap left by a removed photo is filled before a new place is taken. Remove is immediate too, and so is a new
  order (drag a tile, or Space, the arrows and Space), where the backend can reorder (`RecordFilesAdapter.reorder`);
  without it the tiles do not move. The first photo is marked as the main one.
- **A record not saved yet.** Its photos are filed under a key the form holds for it (`keyField`, a code the backend
  moves to the new record's id when it saves). The key is made the first time a photo is picked, so an untouched
  form stays unchanged. Without a `keyField`, photos can be added once the record exists.
- **The save decides.** The screen around the form hosts an upload session (`useUploadSessionHost` and
  `UploadSessionProvider`; the create page, the form dialog and the record page do it already). Uploads made in the
  form wait on the save: `saved()` keeps them, `failed()` removes them and the gallery stops drawing them, and leaving
  the screen unsaved removes them too. Pending uploads are kept in the tab's session storage, so ones a reload left
  behind are removed when the next form opens; a closed tab takes that storage with it, and what it left stays stored. The record page saves a field as soon as it is left,
  so its session is `final`: an upload there is kept at once. A screen of its own (a full-page editor) hosts a
  session the same way and calls `saved` or `failed` when its save settles.
- **The backend.** `RecordFilesAdapter` (`list`, `upload`, `remove`, optional `reorder`) comes with the flavour
  (`recordFiles`, see [transport adapters](transport-adapters.md)); a flavour without one shows "Photo uploads are not
  available on this service." / "Unggah foto tidak tersedia di layanan ini." in place of the gallery.

- **Videos.** `media: "video"` (on the spec, or `RecordGallery`'s own prop) makes it a field of videos: MP4 by
  default (`types` takes others), 50 MB by default (`maxBytes`), sent as picked (never shrunk), uploaded with the
  owner's `kind: "video"` (salt's `type=video`), and drawn as players (`VideoPreview`: the first frame, the browser's
  controls, nothing downloaded until played). The words follow: "Add video", "Replace video", "Remove video 1".

`RecordGallery` is the gallery alone, for a screen that is not a generic form: it takes the owner, the adapter, the
limit, the files it opens with and the session, and reports each change.

### `ChecklistPicker`

```tsx
<ChecklistPicker
  label="Regions"
  options={regions.map((r) => ({
    value: r.id,
    label: r.name,
    disabled: taken(r),
    hint: takenBy(r),
  }))}
  value={chosen}
  onChange={setChosen}
  presets={[{ label: "North", values: north }]}
  target={<Button variant="default">Change</Button>}
/>;
```

Many choices out of a long list, picked in a popover instead of a page of checkboxes: a search box (every word
typed, case and accents ignored), quick picks for named sets ("Select all North", pressed again "Clear North"),
then the list. A choice taken elsewhere stays in the list, disabled, with its `hint`. The value changes as each
box is ticked, so a save bar counts it at once; "Done" only closes, and "Clear" empties it. `matchOptions` and
`togglePreset` are the pure rules. The screen writes the summary beside it ("6 regions: North, East…").

### `ChipInput`

```tsx
<ChipInput label="Keywords" value={keywords} onChange={setKeywords} maxItems={10} reorderable />;
```

Values as chips. Enter or a comma adds what is typed (so does leaving the field); Backspace in the empty field
removes the last chip; pasting a comma list or lines adds each one; a repeat in any case is ignored.
`reorderable` lets a chip be dragged into place, or moved from the keyboard (Space, arrows, Space), through
`SortableGrid`.

### `OutlineEditor`

```tsx
<OutlineEditor<Link>
  label="Footer links"
  value={links}
  onChange={setLinks}
  describe={(l) => ({ name: l.title, summary: l.to })}
  createItem={(kind) => ({ id: crypto.randomUUID(), title: "", to: "" })}
  onEdit={(item) => openSheet(item.id)}
  maxItems={3}
  maxChildren={10}
  addItemLabel="Add link"
  addGroupLabel="Add column"
  addChildLabel="Add link"
/>;
```

An ordered list whose items may each hold an ordered list of children: two levels (a footer's columns and their
links, or one flat row of links). It edits the order and the shape and knows nothing of what an item is. An item is
`{ id, children? }` plus whatever fields the caller keeps; an item with a `children` list (even an empty one) is a
group. A row shows what `describe` returns (`name`, a one-line `summary`, a `chip` slot, an `error`); pressing it
calls `onEdit(item, level)`, so the caller opens its own sheet or popover and sends the changed list through
`onChange` (`updateItem` is the helper). An entry just added also calls `onEdit` (`editOnAdd`, default on).
`value` and `onChange` are the caller's, so a page's save scope sees every change.

Limits are props: `maxItems` (top level, groups included), `maxGroups`, `maxChildren` (per group) and
`allowChildren` (`false` is one flat level: no group or sub-item buttons). At a limit the add button is off and a
line says so. A list loaded over a limit is shown whole, never cut.

A row is moved by dragging its grip: with a mouse, by press and hold on touch (so the page still scrolls), or
Space, the arrows and Space from the keyboard, each move announced (`SortableGrid`). Dragging stays inside one
level. The row's "⋯" menu does the same without dragging (move up, move down) and the moves a drag cannot make:
into another group, and out to the top level; plus remove (a group goes with its children). A group that holds
children cannot go into another group, so there are never three levels. Read-only (`readOnly`, or inside a
`ReadOnlyScope`) draws rows only.

The rules are plain functions over the list, each returning the same list when a change is refused: `addItem`,
`addGroup`, `addChild`, `removeItem`, `updateItem`, `moveBy`, `reorderLevel`, `moveTo`, `moveTargets`,
`canAdd*` and `canMoveTo`, `findItem`.

### `WeekdayPicker` and `DateListInput`

```tsx
<WeekdayPicker label="Open days" value={days} onChange={setDays} />;
<DateListInput label="Holidays" value={dates} onChange={setDates} maxItems={366} />;
```

`WeekdayPicker` is the seven days as toggle chips, Monday first (`value` holds ISO weekdays, 1 for Monday to 7 for Sunday), named in the interface's language
(`weekdayName(day, "short" | "long")`); `onChange` gets the chosen days sorted. `DateListInput` is a list of
calendar dates kept sorted: a date is picked in the browser's own date control and added with the button, and each
date is a pill that removes itself when pressed. Its values are `YYYY-MM-DD` strings with no time zone, so a day
stays the day it was picked.

### `Checklist`

```tsx
<Checklist
  label="Before it can open"
  title="Ready to open?"
  items={[
    { key: "point", label: "A point on the map", done: true },
    {
      key: "prices",
      label: "A price list",
      done: false,
      hint: "Add at least one row.",
      action: <TextLink to="#prices">Add prices</TextLink>,
    },
  ]}
/>;
```

What must hold before something is switched on: one line per condition, ticked when it holds, hollow when not,
with the count ("1 of 2 done") at the right of the title. A step still open shows its `hint` and its `action`, the
one control that goes to where it is fixed (a phone puts it under the words). It only reports; the switch it
guards stays the screen's, disabled with the reason until every item is done. Each line says done or not done in
text for a screen reader, never by colour alone.

### `LocationPicker` and the `geo-pin` molecule

`LocationPicker` (`src/components/map/`) is a map to choose a place on (OpenStreetMap's public raster tiles unless `setMapTiles` says otherwise, see below): tap or drag the pin, press
"Use my location" (a 44px button; the map then zooms in on the person), or type the latitude and longitude (the
point changes only once both boxes hold a number). A point typed or located out of view is brought into view; a
tapped point never shifts the map. `readOnly` shows the pin and nothing to move it. It carries Leaflet, so a
screen does not import it from `@/components/shared`; the `geo-pin` molecule loads it on demand:

```ts
export const fieldGroups = [
  { title: "Location", component: "geo-pin", fields: ["latitude", "longitude"] },
];
```

**Tiles.** Where the background comes from is one choice, made once with `setMapTiles` (`src/components/map/mapTiles.ts`)
or written into the page the host serves as `<meta name="map-tiles" content='{"pmtiles":"https://tiles.example.com/id.pmtiles","lang":"id"}'>`
(a call wins over the tag; a malformed tag is ignored). Without either, the pickers use OpenStreetMap's public raster
tiles, as before. With `pmtiles` (any `http(s)` address of one PMTiles vector archive on a host that answers range
requests and CORS) the pickers draw that file themselves with `protomaps-leaflet`, loaded on first use, and fetch
nothing else: no third party sees where a person looks. Optional keys: `flavor` (`light`, `dark`, `white`,
`grayscale`, `black`; default `light`), `lang` (label language, default `en`), `attribution` (HTML), `maxZoom`
(default 19), and `url` for another raster template. A page whose content security policy sets `connect-src` must
allow the archive's origin. When the archive cannot be read (wrong address, no range support, blocked), the picker
says so under the map; the typed latitude and longitude, the locate button and the place search keep working.

**Place search.** Give the pickers a search box with `setMapPlaceSearch` (`src/components/map/placeSearch.ts`), once
at start-up:

```ts
setMapPlaceSearch(async (query, signal) => {
  const rows = await findPlaces(query, { signal });
  return rows.map((r) => ({ label: r.label, latitude: r.lat, longitude: r.lng, level: "village" }));
});
```

The box sits above the map, waits 250 ms after the last key, asks for at least two characters, aborts the stale
question (`signal`), and is a keyboard-driven combobox (arrows, Enter, Escape). Picking a result flies the map
there (zoom 16 for `level: "village"`, 14 `"district"`, 12 `"city"`, 9 `"region"`; no level means 16) and moves the
pin, with a note that the position is approximate until the person taps or drags the pin. A failing search shows
"No places found". With no provider there is no box; `<LocationPicker placeSearch={fn} />` overrides it for one
picker and `placeSearch={false}` leaves it out. A read-only picker never shows it.

Where `geo-point` is two plain boxes, `geo-pin` is the map form of the same pair of fields. On a record screen (each
value saved as it changes) it shows the pin with a "Change the point" button; the new point is written, both fields
together, only when "Save the point" is pressed, and "Cancel" puts the old one back. A molecule opts into that through
`editsInline` in `moleculeTokens.tsx`, and receives `commit(names)` to ask the engine to write them.

## 10. A list beside its item: inboxes and threads

### `MasterDetail`

```tsx
<MasterDetail
  list={<ConversationList … />}
  detail={selected ? <Thread … /> : null}
  empty={<EmptyState title="Choose a conversation" />}
  context={selected ? <AboutTheSender … /> : undefined}
  contextTitle="Sender"
  onBack={() => navigate({ to: "/support/inbox" })}
/>;
```

A list, the item chosen from it and an optional side pane about that item, filling the content area edge to edge
(it gives back the shell's padding, `--bb-main-pad-*`), each pane scrolling on its own (`PaneScroll`). The layout
follows the frame's own width (`data-layout`): all three side by side when the side pane fits beside a 320px list
and an item of 480px; below that the side pane lies over the item's edge and closes with Escape; under 640px
(a phone) the list alone, then the item alone in a layer fitted to the visible page, so a field at its foot rides
above the on-screen keyboard (`useVisualViewport`), with the side pane as a `BottomSheet`. `contextOpen` left
undefined opens the side pane only where it fits. A pane reads its frame with `useMasterDetail()`: the layout,
the side pane's state, and `back`, the way back to the list on a phone.

### `ThreadView`, `Bubble`, `DayDivider`, `ThreadNotice`

```tsx
<ThreadView count={messages.length} label="Messages with Budi">
  {groupByDay(messages, (m) => m.at).map((day) => (
    <Fragment key={day.key}>
      <DayDivider label={day.label} />
      {day.items.map((m) => (
        <Bubble key={m.id} side={m.mine ? "end" : "start"} meta="10:24">
          {m.text}
        </Bubble>
      ))}
    </Fragment>
  ))}
</ThreadView>;
```

A thread on the ground colour that opens at its newest item, follows new ones while the reader is at the end, and
otherwise says "2 new messages" / "2 pesan baru" in a pill over its foot until the reader comes down
(`useStickToBottom`). Days are named in the store's zone: "Today", "Yesterday", "13 Nov" ("Hari ini", "Kemarin").
A bubble is at most 72% wide with 16px corners, the one nearest the sender cut to 4px: the other party's white
with a hairline on the left, the reader's own near-black on the right. A notice from the system is a quiet centred
line. All of that is tokens a product's brand file sets ([appearance](appearance.md#a-products-brand-file)): the
corners (`--bb-r-bubble`), one's own bubble and what is written on it (`--bb-bubble-out`,
`--bb-on-bubble-out`, `--bb-on-bubble-out-dim`), the other side's (`--bb-bubble-in`, `--bb-bubble-in-edge`) and the
thread's ground (`--bb-thread-ground`).

Every addition below is an optional prop or slot; leave them out and a thread draws as it always did. A fixture
screen shows them all on invented data: `pnpm dev`, then `/chat-kit.fixture.html` (`?scheme=dark`, `?status=`,
`?off=1`, `?reply=0`, `?collision=0`, `?reactions=0`).

- **Delivery states.** `<Bubble side="end" delivery="sending|sent|read|failed" onRetry={…}>`. Sending is a clock and a
  dimmed bubble; sent and read are one and two ticks; failed keeps the text, draws a red edge and a "Not sent."
  line with "Try again" when `onRetry` is given. `seen` keeps working and `delivery` wins over it. Which bubble shows
  which state is the rule `deliveryLines(lines, readUpTo)`: every one of the reader's own messages shows its own
  state, sending or failed while on its way, else read (the other party's read mark names it or a later line) or sent.
  `nextDelivery(state, event)` moves a state on (`ack`, `fail`, `retry`, `read`) and never backwards.
- **Quote.** `quote={{ from, text, deleted?, onClick? }}` shows the message a bubble answers; `deleted` swaps the line
  for "Message deleted"; `onClick` makes it a button to the original.
- **Runs.** `position` from `groupPositions(senders, times?)` (`single`, `first`, `mid`, `last`) closes the gap inside
  a run of one sender and cuts the sender's corner on the last bubble only. With `times` (milliseconds, one per item,
  `null` when not known) a run also ends where the sender pauses for more than five minutes (`GROUP_WINDOW_MS`),
  measured from the bubble before. A `null` in `senders` is an item that is not a bubble (a notice, a note) and ends
  the run. `startsRun(position)` is true for the bubble that opens a run, the one to put the sender's name over, once.
- **Typing.** `<Typing who="Budi" />` is three dots in the other party's bubble, named "Budi is typing" for assistive
  technology, still under reduced motion. Put it last among a thread's children.
- **Event tones.** `<ThreadNotice tone="warn" icon={<IconX />}>`: a `Tone` of the status table turns the quiet line into
  a small pill in that tone's wash and ink; `icon` leads either form.
- **Staff note.** `<StaffNote author="Dina" time="08:21">` is a full-width block with a dashed edge in the note
  colours and "Internal note · Only your team sees this", for text the other party never sees. `label` and `hint` word it.
- **Collision banner.** `<CollisionBanner who="Dina" action={…} />` is the one-line strip "Dina is replying to this
  conversation" (`count` picks is or are; `children` replaces the sentence). `ThreadView`'s `banner` slot holds it above
  the messages, where it does not scroll away.
- **Message menu and reactions.** `<Bubble menu={{ items, reactions, preview }} reactions={pills} onReaction={…}>`.
  `menu` opens by right click, a long press on touch, Shift+F10 or the Menu key on the message, and by a small "⋯"
  button beside the bubble that shows on hover and keyboard focus (it is left out on a device that cannot hover).
  It is a Mantine popover, so it flips to stay on screen; it keeps focus inside while open and gives it back on
  close; Escape and any row's action close it. It is a prop on `Bubble`, like `quote` and `delivery`, because the
  menu belongs to the message it opens on and a message without one is drawn exactly as before.
  - `items`: `{ id, label, icon?, onSelect, danger?, disabled? }[]`, drawn in order. The kit builds none in:
    Copy, Report, Reply, Delete are the product's rows, with its words and its confirmations. `danger` draws the
    row in the warning colour; `disabled` leaves it inert.
  - `reactions`: `{ options: { id, label, glyph }[], mine?, onReact(id), label? }`, a row of buttons at the top of
    the menu. The screen passes the set; the kit has no emoji or reaction names. `mine` is the id of the reader's
    own, drawn pressed (`aria-pressed`); a press calls `onReact(id)` and closes (the screen decides whether it adds,
    moves or takes back). `glyph` is any node, so a product can draw its own mark and fill it when it is the reader's.
  - `preview`: a node at the top of the menu (a short excerpt of the message, say). `label` names the menu and its
    button (catalogue: "Message actions" / "Aksi pesan"). `opened` and `onOpenChange` make it controlled, so a screen
    can keep one menu open at a time; left out, each menu keeps its own state.
  - With no `items` and no reaction options there is nothing to open, and the bubble draws as if it had no `menu`.
    A screen leaves `menu` out for a message that cannot be acted on yet (one still sending, or one that failed).
  - `reactions` (the pills) is `{ id, label, glyph, count, mine }[]` under the text, in the bubble's own ink so it
    reads on both sides; nothing is drawn when it is empty. A pill is a button, `aria-pressed` when `mine`, that
    calls `onReaction(id)`; without `onReaction` the pills show but cannot be pressed. A pill is named by the
    catalogue as "{reaction}, {count} people" (`shared.thread.reactionPill`, a plural message with `{reaction}` and
    `{count}`); `reactionLabel(pill)` words it differently. `ReactionPills` is exported for a screen that draws
    them elsewhere.
  - What stays the product's: the reaction set and its glyphs, every row and its words, what a reaction means for
    its data (one per reader or many, who may react), and when a message has a menu at all.
- **Status line.** `<PaneTitle title="Budi" status="Waiting for you · 3 min" tone="attention" lead={…} />` in a
  `PaneHeader` is the name with one line under it; `tone` is `plain`, `live` (green dot), `attention` (amber) or `danger` (red).
- **Composer.** `reply={{ from, text, onCancel }}` draws the strip "Replying to Budi" over the box with a cancel button
  (the screen keeps the message and sends it with the text); `offReason` says under a `disabled` box why one cannot write.

The look reads these tokens, each with a fallback equal to what the kit drew before, so a product sets them in its
brand file or leaves them: `--bb-bubble-out` (own bubble fill, fallback `--bb-ink`), `--bb-on-bubble-out` and
`--bb-on-bubble-out-dim` (what is written on it, fallbacks `--bb-on-ink`, `--bb-on-ink-dim`), `--bb-r-bubble` (bubble
radius, 16px), `--bb-note-fill`, `--bb-note-edge`, `--bb-note-ink` and `--bb-note-label` (a staff note, fallbacks the
warning wash, its edge, `--bb-ink` and `--bb-warn`), and the existing `--bb-bubble-in`, `--bb-bubble-in-edge` and
`--bb-thread-ground`.

The message menu and the pills add no token of their own. They read the ones the kit already has: `--bb-ink` and
`--bb-muted` for their words, `--bb-row-hover`, `--bb-surface-alt` and `--bb-rule` for the hover, the pressed
reaction and the line under the reaction bar, `--bb-bad` for a `danger` row, and `--bb-accent` for the focus ring.

#### Rules shared with another chat kit

A product may also ship a lighter chat kit of its own (an embeddable widget, a customer's own inbox) that has to
group, number and mark messages the same way. The two kits share the pure rules by test, not by code: the file
`src/components/inbox/threadRules.vectors.json` is data only (no words, no zone, no clock), and each kit runs it
unchanged in its own tests. Keep the copies byte-equal; to change a rule, change the vector first, in both.

| Vector group | Rule | What it fixes |
|---|---|---|
| `groupPositions` | `groupPositions(senders, times)` | A run of one sender is `first`, `mid`..., `last`; a lone bubble is `single`; senders that alternate never group; the same sender pausing more than five minutes (`minutes` in the vector) starts a new run, a bubble with no known time does not end one |
| `deliveryLines` | `deliveryLines(lines, readUpTo)` | Every own bubble shows a state: sending and failed their own, the stored ones read or sent; a read mark names that line or a later one; a mark that names no line reads nothing |
| `dayBreaks` | `dayDividers(times, labelOf)` | A divider stands where the day changes; an item with no time takes none and does not end the day before it; a day that returns after another is named again |

Not shared (this kit's own, tested in `threadRules.test.ts`): `nextDelivery`, the `null` run break of
`groupPositions`, and the words and zone of the day names (`groupByDay`, `dayLabel`).

A thread that holds only its latest page passes `hasEarlier`, `loadingEarlier` and `onLoadEarlier`: a quiet
"Earlier messages" / "Pesan sebelumnya" button heads it, and `onLoadEarlier` is called when it is pressed or the reader
scrolls up to it (never twice while a page loads). With `newestKey` (the id of the newest item) the older page goes
in above without moving what the reader sees, and it is not counted as new messages (`isEarlierPage`).

### `Composer`

```tsx
<Composer
  value={text}
  onChange={setText}
  onSend={send}
  label="Reply to Budi"
  tools={<ComposerTool label="Saved replies" onClick={openPicker}><IconBolt /></ComposerTool>}
  popover={picker ? <SuggestionList … /> : null}
  onSlash={(query) => setPicker(query)}
  onKeyIntercept={pickerKeys}
  maxLength={4000}
  counterFrom={3800}
/>;
```

The box at a thread's foot: tools on the left (36px, 40px on a phone), a grey well that grows from one line to six,
and a round near-black send button. Enter sends and Shift+Enter starts a line (`composerKey`; a phone keyboard's
key reads "Send"); a fine pointer sees the hint under the box. A "/" at the start of a line hands the screen what
follows (`slashQuery`) so it can show a `SuggestionList` over the box; `onKeyIntercept` gives that list ↑, ↓,
Enter and Escape first, and `replaceSlash` puts the pick in place of the "/query". `reply` and `offReason` add a reply
strip over the box and a line saying why it is off (see the list above).

### `RecordPicker` and `RecordCard`

```tsx
<RecordPicker
  opened={open}
  onClose={() => setOpen(false)}
  title="Attach a record"
  tabs={[
    {
      key: "plans",
      label: "Plans",
      searchLabel: "Search plans",
      read: async ({ term, page }) => fetchPlans(term, page), // { rows, hasMore }
      rowKey: (plan) => plan.id,
      rowLabel: (plan) => plan.name,
      render: (plan) => <RecordCard flat title={plan.name} lines={plan.state} />,
      onPick: (plan) => attach(plan),
    },
  ]}
/>;
```

A chooser for one record out of lists the product supplies. It is a dialog on a wide screen and a `BottomSheet` under
`RECORD_PICKER_SHEET_BELOW` (640px): a tab for each list (none drawn for a single list), a search box that reads
again 300 ms after the typing stops, the rows, "Load more" while `read` says `hasMore`, and the loading, empty and
failed states. The product owns what the chooser cannot know: how a page is read (`read`, `page` counts from 1),
how a row looks (`render`), and what choosing it does (`onPick`; the chooser stays open, so the caller closes it).
Put in `key` whatever the rows depend on (the buyer's id for that buyer's orders) so another record's rows are never
shown. Tabs of different row types go in one list; each tab keeps its own row type. It needs a `QueryClientProvider`.

#### Choosing several (`multiple`)

```tsx
<RecordPicker
  opened={open}
  onClose={close}
  title="Add products"
  tabs={[{ key: "products", label: "Products", read, rowKey: (p) => p.id, rowLabel: (p) => p.name, render }]}
  multiple={{
    onConfirm: (products) => { add(products); close(); },
    isChosen: (product) => chosenIds.has(product.id),
  }}
  header={(selection) => (
    <BrandFilter onTakeAll={async (brand) => selection.select(await allOfBrand(brand))} />
  )}
/>;
```

With `multiple` each row has a tick instead of being pressed, and `onPick` is left out. What is ticked stays ticked across
searches, tabs and pages (so `rowKey` must be unique across the tabs) until the foot's button, "Add (3)", hands every
ticked row to `onConfirm` in the order they were ticked; the chooser stays open, so the caller closes it. The foot also
says "3 chosen" and has Cancel. A closed chooser keeps no ticks.

| Option                    | Meaning                                                                                     |
| ------------------------- | ------------------------------------------------------------------------------------------- |
| `multiple.onConfirm`      | Receives every ticked row                                                                   |
| `multiple.isChosen`       | Rows chosen before it opened: shown ticked, out of reach, never counted                     |
| `multiple.confirmLabel`   | The button's words for a count of ticked rows; "Add (3)" / "Tambah (3)" by default          |
| `multiple.selectAll`      | The "Select all" tick over the rows loaded (default on); it never touches a chosen row       |
| `multiple.max`            | The most rows that may be ticked (chosen rows not counted): the others cannot be ticked until one is unticked, "Select all" is left out and the foot reads "2 of 3 chosen" |
| `header`                  | The product's own controls between the search and the list; given `{ count, select(rows), clear() }` to tick rows for the person (a filter, "take everything the brand has") |

A filter that changes what `read` returns goes in the tab's `key`, which names the rows' cache, so each filter has
rows of its own.

`RecordCard` is the small card the chooser's rows, a message bubble and a composer's strip share: `picture`,
`title` (two lines at most) and `lines` of facts under it. With `to` it is a link to a screen of the app; without,
plain, which is what a person sees for a record they may not open. `block` fills the width given, `flat` drops
the card's own edge for a row of a list. Both are product-neutral: the product writes the words.

### `RequestedFiles`: ask for a file, wait, fetch it while it lives

For a file the service builds in the background and keeps for a limited time (a copy of someone's data, an archive).
The panel draws a request button (with an optional short note, such as a reason), then the files asked for so far:
"Being prepared…" with a spinner while one is built, then "Ready", its size, "Available until {date}" and a
Download button, and "No longer available" once it has gone (no button; the person asks again). The list is read
again every two seconds while a file is pending, and no more once none is, or once one has waited ten minutes
(`REQUESTED_FILES_STALL_MS`), when the panel says it is taking longer than usual. The button waits while a file
is being built, so a second request cannot pile up behind the first.

The product supplies the calls and the words, and nothing here knows a service:

```tsx
<RequestedFiles
  queryKey={["export", id]}
  list={async () => (await readExports(id)).map(toRequestedFile)}
  request={(note) => askForExport(id, note)}
  download={(file) => downloadFile(`.../${file.id}/download`, file.name ?? "export.json")}
  title="Copy of the data"
  requestLabel="Make a copy"
  hint="The file is kept for 72 hours."
  noteLabel="Reason (optional)"
/>
```

`RequestedFile` is `{ id, status: "pending" | "done" | "failed", name?, bytes?, requestedAt?, expiresAt? }`; the
product maps its service's answer to it. Gate the panel with `callerHolds` where the product needs a permission.
`ReportExport` is the other way to a queued file: a button on a report page that waits and saves in one go, with
no list and no end date.

### `Stars`, `BottomSheet`

`<Stars value={4} />` draws a rating in gold (`--bb-star`, a value and never a state) and reads "4 of 5 stars".
`BottomSheet` is the phone sheet the list's sort and filters use, for anything that rises from the foot of a phone.

## 11. Checklist for a custom screen

1. Frame it in `Page` with a `width`; do not set a title size or a max-width of your own.
2. Group content in `Card`s; do not use `Paper` with a radius.
3. Say what is empty with `EmptyState`, what is loading with a skeleton, what failed with `LoadError`.
4. Show every state with `StatusPill`; never a `Badge` with a colour of your own.
5. Put the page's save in a `StickyActionBar`; a page of several cards saves through one `SaveBar` (a settings
   page through `SettingsPage`, see [save-bar-and-settings.md](save-bar-and-settings.md)).
6. Take money, date-times, weights, keys, lists and tags from the inputs above, not a bare `TextInput`.
7. A record's own screen lays out in `Columns`, says what comes next in a `Callout`, and shows its road and
   history with `StepBar` and `Timeline`.
