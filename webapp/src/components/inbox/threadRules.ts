/**
 * The pure rules of a chat thread: how consecutive bubbles group into runs, which delivery line a bubble shows,
 * where a day divider goes, and how a message's delivery state moves. No words, no clock and no component is
 * read here, so the rules stay equal wherever a thread is drawn.
 *
 * `groupPositions` (with its five-minute rule), `deliveryLines` and `dayDividerLabels` have shared test vectors
 * (`threadRules.vectors.json`): a second chat kit that keeps the same rules runs the same file, and the two cannot
 * drift apart unseen. `nextDelivery` and the run breaks at an item that is not a bubble are this kit's own and are
 * tested in `threadRules.test.ts` only.
 */

/** Where a bubble sits in a run of bubbles from the same sender. */
export type GroupPosition = "single" | "first" | "mid" | "last";

/**
 * Who sent each bubble, in order: any value that is equal for one sender (a boolean for "mine", a user id).
 * `null` is an item that is not a bubble (an event line, a note): it ends the run before it and starts a new one
 * after it, and takes `single`.
 */
export type SenderKey = string | number | boolean | null;

/** How long a pause ends a run: the same sender, written more than this after the bubble before, starts a new run. */
export const GROUP_WINDOW_MS = 5 * 60 * 1000;

/** A time in milliseconds since the epoch, or null / undefined (or NaN) for a bubble whose time is not known. */
export type GroupTime = number | null | undefined;

/**
 * For each bubble, its place in its run of same-sender bubbles. A run is the same sender with no pause longer than
 * `GROUP_WINDOW_MS` between one bubble and the next (`times`, one per item, in the same order). A bubble whose
 * time is not known, or whose neighbour's is not, does not end the run on that account. A different sender, and an
 * item that is not a bubble (`null`), always end it.
 */
export function groupPositions(
  senders: readonly SenderKey[],
  times: readonly GroupTime[] = [],
): GroupPosition[] {
  const joins = (i: number): boolean => {
    const here = senders[i];
    const before = senders[i - 1];
    if (i <= 0 || here === undefined || before === undefined || here === null || here !== before) {
      return false;
    }
    const at = times[i];
    const was = times[i - 1];
    if (at == null || was == null || Number.isNaN(at) || Number.isNaN(was)) return true;
    return at - was <= GROUP_WINDOW_MS;
  };
  return senders.map((sender, i) => {
    if (sender === null) return "single";
    const prev = joins(i);
    const next = joins(i + 1);
    if (prev && next) return "mid";
    if (prev) return "last";
    if (next) return "first";
    return "single";
  });
}

/** Whether a bubble opens its run: the one that carries the sender's name and the time, once per run. */
export const startsRun = (position: GroupPosition): boolean =>
  position === "first" || position === "single";

/**
 * The delivery state of one of the reader's own messages:
 * `sending` (posted, no answer yet), `failed` (the post failed; the text stays in the bubble with a retry),
 * `sent` (stored) and `read` (the other party has read up to it or past it).
 */
export type Delivery = "sending" | "failed" | "sent" | "read";

/** One line of a thread, as far as delivery is concerned. */
export interface DeliveryLine {
  id: string;
  /** The reader's own message. */
  mine: boolean;
  /** Only the reader's own lines carry a state; a stored line carries none or `sent`. */
  state?: "sending" | "failed" | "sent" | undefined;
}

/**
 * Which bubbles show a delivery line, and which one: every one of the reader's own messages shows its own state.
 * A message on its way is `sending` or `failed`; a stored one is `read` when the other party's read mark names it
 * or a later line, else `sent`. `readUpTo` is the id of the latest read mark, or null; a mark that names no line of
 * the thread reads nothing. The other party's lines show none.
 */
export function deliveryLines(
  lines: readonly DeliveryLine[],
  readUpTo: string | null,
): Array<Delivery | null> {
  const readAt = readUpTo ? lines.findIndex((line) => line.id === readUpTo) : -1;
  return lines.map((line, i) => {
    if (!line.mine) return null;
    if (line.state === "sending") return "sending";
    if (line.state === "failed") return "failed";
    return readAt >= i ? "read" : "sent";
  });
}

/**
 * The day divider before each item of a thread, from the name of the day each item fell on (`labels`, "" for an
 * item with no known time): the name where the day changes, null elsewhere. An item with no time never starts a
 * day and does not end the one before it.
 */
export function dayDividerLabels(labels: readonly string[]): Array<string | null> {
  let last = "";
  return labels.map((label) => {
    if (label === "" || label === last) return null;
    last = label;
    return label;
  });
}

/**
 * The same, from the items' times: `labelOf` names the day an instant falls on, in the zone and the language the
 * product reads it in, and gives "" for a time it cannot read. A missing time takes no divider.
 */
export function dayDividers(
  times: ReadonlyArray<string | null | undefined>,
  labelOf: (at: string) => string,
): Array<string | null> {
  return dayDividerLabels(times.map((at) => (at ? labelOf(at) : "")));
}

/** What happens to a message of one's own on its way: the post answered, failed or was tried again, or was read. */
export type DeliveryEvent = "ack" | "fail" | "retry" | "read";

/**
 * Where a message's delivery state goes next. A post that is answered is `sent`, one that is not is `failed` and
 * waits for a retry, a retry is `sending` again; a read mark moves only a `sent` message to `read`. Anything else
 * leaves the state as it is: a `read` message never goes back, and a late failure cannot undo a stored message.
 */
export function nextDelivery(state: Delivery, event: DeliveryEvent): Delivery {
  switch (event) {
    case "ack":
      return state === "sending" ? "sent" : state;
    case "fail":
      return state === "sending" ? "failed" : state;
    case "retry":
      return state === "failed" ? "sending" : state;
    case "read":
      return state === "sent" ? "read" : state;
  }
}
