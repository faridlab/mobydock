# Reference: the offline queue (`src/lib/offline/queue`)

The skeleton is read-only offline: the CRUD engine refuses a write with no signal (`assertOnline`). A screen whose
work is done in the field (a courier, an inspector, a surveyor) cannot live with that. It may keep its **moves** on
the device and send them, in order, when the signal is back. This is an opt-in seam for such a screen; nothing in
the engine uses it.

## The model

A **move** is one thing the person did: one request, or a few in order (a photo, then the step that needs it). The
queue keeps it first, then sends it. It leaves the queue when the service took it.

```ts
const queue = new OfflineQueue<MyMeta>({
  storage: idbQueueStorage("my-product-queue"), // memoryQueueStorage() in tests
  send: sendWithApi,                             // the app's `api` client: sign-in, refresh, tenant, language
  owner: () => currentUserId,                    // another person on the device never sees or sends these
});

const result = await queue.submit({
  kind: "delivery.step",
  subject: deliveryId,                           // what it is about, for the screen
  meta: { move: "delivered" },                   // the product's own data for the screen
  build: ({ id, occurredAt }) => [               // called once; put the id and the moment in the bodies
    { method: "POST", path: `api/v1/x/${deliveryId}/proof`, form: { photo } },
    { method: "POST", path: `api/v1/x/${deliveryId}/delivered`, json: { move_id: id, occurred_at: occurredAt } },
  ],
});
// { status: "sent" } | { status: "queued", entry } | throws the service's refusal (nothing is kept)
```

In a component: `const view = useOfflineQueue(queue, userId)` gives `pending`, `refused`, `flushing`, `retry(id)` and
`discard(id)`, and runs the queue while the screen is mounted. `<OfflineQueueBadge count={view.pending.length}
sending={view.flushing} />` is the "Waiting for signal (N)" pill. `queue.on("sent" | "refused", fn)` lets the screen
read its lists again.

## Rules the queue keeps

- **Kept before sent.** `submit` writes the move to IndexedDB before the first request, so a closed app loses nothing.
  If it cannot be kept, `submit` throws: a move that is not kept must not look as if it were.
- **In order.** Moves go in the order they were made, one request at a time. A move made while others wait goes
  behind them, signal or not. A move that cannot go (no answer, the service busy) stops the ones behind it.
- **Safe to send twice.** Every move has an id the phone made (`build` gets it). A product puts it in the body as the
  service expects (`move_id`) and the service makes the move once however often it arrives. The queue also sends it
  as `Idempotency-Key` (`<id>` for a one-request move, `<id>:<n>` for the n-th request of a longer one). A move whose
  first request was taken keeps its place (`done`), so a photo is not sent again when only the step after it failed.
- **The moment it happened.** `build` also gets `occurredAt`, the time the person made the move on the device (ISO
  8601 UTC). The service decides what bounds it accepts.
- **What failure means.** No answer (status 0): wait, nothing is held against the move. 401: wait for the next
  sign-in, as the same person. 408, 425, 429, 5xx: try again after a wait (5, 15, 30, then 60 seconds, the last repeating; `retryDelaysMs`); after `maxRetries`
  (6) the move is given up as refused so a poison move does not hold the rest. Any other 4xx: the service said no,
  the move is kept as `refused` with its words (`failure.status`, `code`, `message`) for the person to read, and the
  moves after it still go: the service judges each against the state it has now.
- **A refusal seen at once is thrown, not kept.** When `submit` sends the move right away (online, nothing waiting)
  and the service refuses it, the person is looking at the screen: `submit` throws the refusal, so the sheet can show
  it and let them fix it. Only a move that waited is kept as `refused`.
- **Whose.** Entries carry their `owner`. `owner()` returning `null` shows and sends nothing. The queue is a store of its own
  (`backbone-offline-queue` by default), so a sign-out that clears the query cache does not lose a person's waiting moves.
  A sign-out leaves them in place, to be sent at the next sign-in as the same person. A product that wants one
  person's moves gone (an account removed from the device) calls `queue.discardOwner(userId)`, which drops every move
  that person has, waiting or refused, and no one else's. A move with a request in flight when it is called is
  dropped as well; the request itself cannot be called back, but a move with several requests sends none after it, nothing is written
  back for the move, and no `sent` or `refused` event fires for it.
- **How long they stay.** A move older than `retentionMs` (30 days by default, counted from when it was made) is
  dropped, whoever it belongs to, when the queue loads and before each send, so a person who never signs in again does
  not leave their moves and photos on the device for good. `retentionMs: null` keeps moves until they are sent or
  discarded.

## Storage

`idbQueueStorage(dbName)` keeps one record per move in an IndexedDB database of its own; files are kept as files.
`memoryQueueStorage()` is for tests. Anything with `all`, `put` and `remove` is a `QueueStorage`. Tests of a product's
queue use `fake-indexeddb` (a dev dependency here) when they need IndexedDB itself.
