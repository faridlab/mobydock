# Reference: event feed (`useEventFeed`)

`src/lib/query/useEventFeed.ts` follows a feed of changes: a cursor, and the events after it. A screen
uses it to read again what changed instead of polling every list on a timer. The hook asks through the
shared `api` client and knows nothing of what the events mean; the screen maps each event to the queries
it invalidates.

```ts
const feed = useEventFeed({
  url: "api/v1/admin/things/events", // the feed's address, without its cursor
  key: window.location.host, // scopes the cursor (a tenant, a host)
  onEvents: (events) => { /* invalidate what each event names */ },
  onReset: () => { /* read again everything shown */ },
});

useQuery({ …, enabled: feed.settled, refetchInterval: feed.healthy ? 60_000 : 8_000 });
```

## Options

| Option         | Default | Meaning                                                                                           |
| -------------- | ------- | ------------------------------------------------------------------------------------------------- |
| `url`          | —       | The feed's address, without `since`                                                               |
| `enabled`      | `true`  | Off, it asks nothing, is not healthy and is `settled`                                             |
| `intervalMs`   | `2500`  | The wait between two asks while the feed is quiet                                                 |
| `maxBackoffMs` | `30000` | The longest wait after failures                                                                   |
| `onEvents`     | —       | Events that arrived, oldest first. Not called for the head, nor for a reset. A throw is swallowed |
| `onReset`      | —       | The feed lost its place: read again everything shown                                              |
| `key`          | `""`    | Scopes the cursor. A new key drops the cursor and asks the head again                             |

The callbacks are read fresh on each event, so inline functions do not restart the feed. A change of
`url`, `enabled`, `intervalMs`, `maxBackoffMs` or `key` makes the screen leave its feed and join another.

## One feed per address and key

Screens that follow the same `url` and `key` at once (a list screen and a shell badge, say) share one
feed: one timer, one cursor, one ask per interval. Every screen's `onEvents` and `onReset` runs for each
signal, and a throw in one does not reach the others. A screen that joins a feed whose head is already
known is `settled` at once; it only sees events from then on, which is all it needs as it reads what it
shows after joining. `intervalMs` and `maxBackoffMs` are those of the screen that started the feed. The
feed stops when its last screen leaves, and the next screen to follow it asks the head again.

## Returns

| Field      | Meaning                                                                                                           |
| ---------- | ----------------------------------------------------------------------------------------------------------------- |
| `healthy`  | The feed has answered and has not failed twice in a row. False until the first answer                             |
| `failures` | Failed asks in a row; zero after any answer                                                                       |
| `cursor`   | Where the feed stands (a string or a number), held in memory only (never storage); `null` until the head is known |
| `settled`  | The head is known, or asking for it failed, or the feed is off                                                    |

`healthy` is the cue to slow a screen's own polling (a safety net) and to go back to its short interval
when false. `settled` is the cue to read what the screen shows: read after it, so no change falls between
the read and the head.

## The feed it expects

`GET <url>?since=<cursor>` answers `{ data: [{ id, type, … }], meta: { cursor, reset, more } }`.

1. **Head first.** The first ask has no `since`; it answers the current cursor and no events.
2. **Then poll** with `since=<cursor>` every `intervalMs`, taking the cursor from each answer's `meta`.
3. **`more: true`** means ask again at once (the hook follows up to 50 answers in a row before yielding to
   the timer).
4. **`reset: true`** means the cursor was too old: `onReset` runs, and the hook carries on from the cursor
   the answer returned. Events are not delivered for it.
5. An answer without `meta.cursor` counts as a failure.

Events are signals: each says "this changed", with ids, and the screen reads the record again.

## Behaviour

- **Visibility.** While `document.hidden` nothing is asked; when the page shows again the next ask runs at
  once.
- **Backoff.** After a failure the wait is `intervalMs * 2^failures`, capped at `maxBackoffMs`; the first
  answer resets it. The cursor is kept through failures.
- **Cleanup.** The last screen to leave aborts the ask in flight and stops the timer.

Tests: `src/lib/query/useEventFeed.test.ts` (the api client replaced by a script of answers, fake timers).
