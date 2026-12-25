import { type MessageKey, t } from "@/lib/i18n/core";

/**
 * Status → tone mapping, lifted verbatim from the design canvas.
 *
 * Every list, board, and badge in the design colours a status from this one
 * table, so a status string that appears in two apps reads identically in both.
 * `toneOf` falls back to the neutral chip for anything unmapped rather than
 * inventing a colour.
 *
 * A tone belongs to the stored value (`in_progress`), never to the words it is shown in: the words change with the
 * language and with what a resource calls a state. The English words below are aliases of the values, so a value
 * (`out_of_stock`, `out-of-stock`) and its words ("Out of stock") read the same; a word in another language is
 * taught (`teachTone`) from the resource that words it, and the engine's own words are read from the dictionary
 * (`ENGINE_STATES`). A screen that holds the stored value asks by it, not by the word it drew.
 */

/**
 * `purple` and `orange` are hues rather than meanings: no state takes them by its word alone. A product gives them
 * to states its design colours apart from the five meanings (`setStatusTones({ ready: "purple" })`), such as an
 * order ready to hand over and one in transit.
 */
export type Tone = "good" | "info" | "warn" | "bad" | "neutral" | "purple" | "orange";

const TONE_BY_STATUS: Record<string, Tone> = {};

/**
 * Words a resource gave a state in another language ("Menunggu pembayaran"), by the stored value they stand for,
 * so a translated state keeps the tone its stored value has, including a tone the product set later.
 */
const RAW_BY_TRANSLATION: Record<string, string> = {};

/** Teach `toneOf` that `word` is how some language says the stored value `raw`. */
export function teachTone(word: string, raw: string): void {
  const key = word.trim().toLowerCase();
  if (key !== raw.trim().toLowerCase()) RAW_BY_TRANSLATION[key] = raw;
}

/**
 * The state words the engine writes itself, by the dictionary key that words them and the stored value they stand
 * for: the "Active" shown for a record whose resource has no state of its own. Read in the language in use, so
 * they keep their tone in every language without being listed word by word.
 */
const ENGINE_STATES: readonly (readonly [key: MessageKey, value: string])[] = [
  ["list.status.active", "active"],
];

/** The stored value an engine word (in the language in use) stands for. */
function engineStateOf(word: string): string | undefined {
  return ENGINE_STATES.find(([key]) => t(key).trim().toLowerCase() === word)?.[1];
}

/** The tones a product set for its own states, over the table and patterns below. */
const TONE_BY_PRODUCT: Record<string, Tone> = {};

/** The tones a product set for one resource's states, over every other source. */
const TONE_BY_RESOURCE: Record<string, Record<string, Tone>> = {};

/**
 * Give states of the product's own a tone, or change the one the skeleton reads off a word: a state that waits
 * on the person reading it ("requested") in the amber of "needs you". Keys are stored values or words, in any
 * case; a translated word taught by `teachTone` follows its stored value. With `resource`, the tones hold for
 * that resource's states only, for a value that means one thing in one list and another elsewhere ("paid" is
 * work waiting on one list and a finished payout on another). Call it once at startup.
 */
export function setStatusTones(tones: Record<string, Tone>, resource?: string): void {
  let into = TONE_BY_PRODUCT;
  if (resource !== undefined) {
    into = TONE_BY_RESOURCE[resource] ?? {};
    TONE_BY_RESOURCE[resource] = into;
  }
  for (const [state, tone] of Object.entries(tones)) {
    // A value and its words are one state: `handed_over` also reads as "handed over".
    const key = state.trim().toLowerCase();
    into[key] = tone;
    into[spacedOf(key)] = tone;
  }
}

/** Forget the product's tones (a test seam). */
export function resetStatusTones(): void {
  for (const key of Object.keys(TONE_BY_PRODUCT)) delete TONE_BY_PRODUCT[key];
  for (const key of Object.keys(TONE_BY_RESOURCE)) delete TONE_BY_RESOURCE[key];
}

const assign = (tone: Tone, statuses: string[]) => {
  for (const s of statuses) TONE_BY_STATUS[s.toLowerCase()] = tone;
};

assign("good", [
  "Active",
  "Approved",
  "Paid",
  "Shipped",
  "Won",
  "Customer",
  "In stock",
  "On track",
  "Received",
  "Solved",
  "Enabled",
  "Succeeded",
  "Open ", // trailing-space guard: never matches, keeps the list explicit
  "Matched",
  "Operational",
  "Done",
  "Completed",
  "Delivered",
  "Finished",
]);
assign("info", [
  "Open",
  "Live",
  "Sent",
  "Packing",
  "Issued",
  "Posted",
  "Submitted",
  "Running",
  // The words `valueLabel` gives a submitted record and work under way.
  "Waiting for approval",
  "In progress",
]);
assign("warn", [
  "Pending",
  "Pending approval",
  "Probation",
  "On leave",
  "Low",
  "At risk",
  "Review",
  "Waiting",
  "Fit-out",
  "Maintenance",
  "Scheduled",
  "Invited",
  "Draft",
  "Queued",
  "Cold",
]);
assign("bad", [
  "Rejected",
  "Refused",
  "Overdue",
  "Out of stock",
  "Cancelled",
  "Blocked",
  "Suspended",
  "Churned",
  "Lost",
  "Revoked",
  "Offboarding",
  "Failed",
  "Closed",
  "Dormant",
  "Credited",
  "Unsubscribed",
]);

/** CSS custom-property pair backing a tone's wash + foreground. */
export const TONE_VARS: Record<Tone, { bg: string; fg: string }> = {
  good: { bg: "var(--bb-good-wash)", fg: "var(--bb-good)" },
  info: { bg: "var(--bb-accent-wash)", fg: "var(--bb-accent)" },
  warn: { bg: "var(--bb-warn-wash)", fg: "var(--bb-warn)" },
  bad: { bg: "var(--bb-bad-wash)", fg: "var(--bb-bad)" },
  neutral: { bg: "var(--bb-surface-sunken)", fg: "var(--bb-text)" },
  purple: { bg: "var(--bb-purple-wash)", fg: "var(--bb-purple)" },
  orange: { bg: "var(--bb-orange-wash)", fg: "var(--bb-orange)" },
};

/**
 * The words a desk's states use that the table above does not list, by
 * pattern: a raw value ("ready_to_ship") or its label, so a state reads in the
 * same tone wherever it is drawn.
 */
const TONE_BY_PATTERN: [RegExp, Tone][] = [
  [
    /^(approved|paid|posted|complete|completed|done|cleared|active|hired|accepted|valid|reimbursed|settled|published|certified|finalized|effective|applied|delivered|picked up)$/,
    "good",
  ],
  [
    /^(pending|submitted|in progress|sent|enrolled|open|computed|scheduled|calibrated|assessed|self review|issued|processing)$/,
    "info",
  ],
  [/^(overdue|late|expiring|on hold|sent back|disputed|contested|probation|medium)$/, "warn"],
  [
    /^(rejected|refused|declined|failed|expired|cancelled|withdrawn|absent|inactive|locked|high)$/,
    "bad",
  ],
];

/** A stored value written as words: `out_of_stock` and `out-of-stock` read as "out of stock". */
const spacedOf = (word: string): string => word.replace(/[_-]+/g, " ");

/**
 * The tone a word or stored value has by a table: the resource's, the product's, then the shared one. A value
 * (`on_leave`) is looked up as written and as words ("on leave"), so the table's words serve the values too.
 */
function listedTone(word: string, resource?: string): Tone | undefined {
  const forms = [word, spacedOf(word)];
  const byResource = resource ? TONE_BY_RESOURCE[resource] : undefined;
  for (const table of [byResource, TONE_BY_PRODUCT, TONE_BY_STATUS]) {
    if (!table) continue;
    for (const form of forms) if (table[form]) return table[form];
  }
  return undefined;
}

/**
 * The tone a product set for a word (`setStatusTones`), for this resource or for every resource, and none when it
 * set none: what a screen with its own colouring of the shared states must still give way to.
 */
export function productToneOf(
  status: string | undefined | null,
  resource?: string,
): Tone | undefined {
  if (!status) return undefined;
  const word = status.trim().toLowerCase();
  const forms = [word, spacedOf(word)];
  const byResource = resource ? TONE_BY_RESOURCE[resource] : undefined;
  for (const table of [byResource, TONE_BY_PRODUCT]) {
    if (!table) continue;
    for (const form of forms) if (table[form]) return table[form];
  }
  return undefined;
}

/** The tone a word has of its own: the resource's, the product's, the table's, then the patterns'. */
function directTone(word: string, resource?: string): Tone {
  return (
    listedTone(word, resource) ??
    TONE_BY_PATTERN.find(([re]) => re.test(spacedOf(word)))?.[1] ??
    "neutral"
  );
}

/**
 * The tone of a state, a stored value or the word shown for it. `resource` (its name) reads the tones that
 * product set for that resource first (`setStatusTones(tones, resource)`). Ask by the stored value where the
 * screen holds it: a word is only as good as the language and the resource that chose it.
 */
export function toneOf(status: string | undefined | null, resource?: string): Tone {
  if (!status) return "neutral";
  // By the word, whatever its case: a status reads "In progress" from the shared
  // value labels and "In Progress" from older screens, and both are the same state.
  const word = status.trim().toLowerCase();
  const own = listedTone(word, resource);
  if (own) return own;
  // A translated word reads as the stored value it stands for, when that has a tone.
  const raw = RAW_BY_TRANSLATION[word] ?? engineStateOf(word);
  const taught = raw === undefined ? "neutral" : directTone(raw.trim().toLowerCase(), resource);
  return taught !== "neutral" ? taught : directTone(word, resource);
}

/** Mantine palette name for a tone, for components that take `color`. */
export const TONE_COLOR: Record<Tone, string> = {
  good: "good",
  info: "accent",
  warn: "warn",
  bad: "bad",
  neutral: "ink",
  // Mantine's own hues, for a control given a tone's colour; the pills themselves read the tokens above.
  purple: "violet",
  orange: "orange",
};
