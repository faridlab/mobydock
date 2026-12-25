/**
 * The rules of a "change these figures across a selection" dialog, kept apart from the component so they run (and are
 * tested) without a screen. Nothing here names a business: a target is an id and some figures, a field is a key and
 * its limits, an adjustment is "set to" or "raise / lower by an amount or a percent".
 */

/** How a figure moves: set to a value, or raised or lowered by an amount or by a percent of what it was. */
export type AdjustMode = "set" | "raise" | "lower" | "raisePercent" | "lowerPercent";

export const ADJUST_MODES: readonly AdjustMode[] = [
  "set",
  "raise",
  "lower",
  "raisePercent",
  "lowerPercent",
];

/** What the person chose for one field: how, and by how much (null while the box is empty). */
export interface Adjustment {
  mode: AdjustMode;
  value: number | null;
}

/** The limits a result is held to. */
export interface AdjustBounds {
  min?: number;
  max?: number;
}

/** What an adjustment makes of one figure. */
export interface Adjusted {
  after: number;
  /** The figure would have gone past a limit and was held at it. */
  limited: boolean;
}

export const isPercent = (mode: AdjustMode): boolean =>
  mode === "raisePercent" || mode === "lowerPercent";

const roundTo = (n: number, decimals: number): number => {
  const k = 10 ** decimals;
  return Math.round((n + Number.EPSILON) * k) / k;
};

/** Whether an adjustment has what it needs: a value that is a number, and not negative. */
export const adjustmentReady = (adjustment: Adjustment | undefined): adjustment is Adjustment =>
  !!adjustment &&
  typeof adjustment.value === "number" &&
  Number.isFinite(adjustment.value) &&
  adjustment.value >= 0;

/**
 * The figure after an adjustment. A relative move needs a figure to start from: with none (`before` null) there is no
 * result, and the row is left out. The result is rounded to `decimals` places and held within `bounds`. A lowering
 * (by an amount or a percent) is never taken below zero when the field gives no lower limit of its own: the dialog
 * accepts no negative amount, so a figure that would run below zero is held at zero and said to be limited.
 */
export function adjusted(
  before: number | null | undefined,
  adjustment: Adjustment,
  bounds: AdjustBounds = {},
  decimals = 0,
): Adjusted | null {
  if (!adjustmentReady(adjustment)) return null;
  const by = adjustment.value as number;
  let next: number;
  switch (adjustment.mode) {
    case "set":
      next = by;
      break;
    case "raise":
    case "lower":
    case "raisePercent":
    case "lowerPercent": {
      if (typeof before !== "number") return null;
      next =
        adjustment.mode === "raise"
          ? before + by
          : adjustment.mode === "lower"
            ? before - by
            : adjustment.mode === "raisePercent"
              ? before * (1 + by / 100)
              : before * (1 - by / 100);
      break;
    }
  }
  next = roundTo(next, decimals);
  const lowering = adjustment.mode === "lower" || adjustment.mode === "lowerPercent";
  const floor = bounds.min ?? (lowering ? 0 : Number.NEGATIVE_INFINITY);
  const ceiling = bounds.max ?? Number.POSITIVE_INFINITY;
  const held = Math.min(Math.max(next, floor), ceiling);
  return { after: held, limited: held !== next };
}

/** A figure the dialog can change: its key, and what it is held to. */
export interface AdjustField {
  key: string;
  label: string;
  /** Says a figure the way the screen does ("Rp 12.000", "4 pcs"). */
  format: (n: number) => string;
  /** The modes offered. All five by default. */
  modes?: readonly AdjustMode[];
  bounds?: AdjustBounds;
  /** Decimal places the result is kept to: 0 by default. */
  decimals?: number;
  /** Drawn before the typed amount ("Rp "). */
  prefix?: string;
  /** Asks for a reason when this field is changed. */
  needsReason?: boolean;
  /** Why the field cannot be changed now (no permission, no figures to read): the section says so and stays off. */
  unavailable?: string;
}

/** One thing the figures belong to: a row of the selection, or a part of one (a product's variant). */
export interface AdjustTarget {
  id: string;
  /** What the target hangs under (a product's name); targets with the same group sit together. */
  group?: string;
  title: string;
  detail?: string;
  /** The figures it holds now, by field key; null or missing is "no figure yet". */
  values: Record<string, number | null | undefined>;
  /** Fields that cannot be changed on this target, with the reason (shown in place of the figures). */
  locked?: Readonly<Record<string, string>>;
}

/** What one target's figures become: only the fields adjusted. */
export interface AdjustChange {
  id: string;
  values: Record<string, number>;
}

/** One cell of the preview: the figure before and after. */
export interface AdjustCell {
  key: string;
  before: number | null;
  after: number | null;
  changed: boolean;
  limited: boolean;
  /** Why this target's figure is left alone (`AdjustTarget.locked`). */
  locked?: string;
}

export interface AdjustPlanRow {
  target: AdjustTarget;
  cells: AdjustCell[];
  /** Whether any cell changes. */
  changed: boolean;
}

/**
 * The preview: for every target, each adjusted field's figure before and after. A target whose figures do not
 * change stays in the list (so the person sees it was reached) but is not sent.
 */
export function planAdjust(
  targets: readonly AdjustTarget[],
  fields: readonly AdjustField[],
  chosen: Readonly<Record<string, Adjustment | undefined>>,
): AdjustPlanRow[] {
  const active = fields.filter((f) => !f.unavailable && adjustmentReady(chosen[f.key]));
  return targets.map((target) => {
    const cells = active.map((f): AdjustCell => {
      const lock = target.locked?.[f.key];
      if (lock)
        return {
          key: f.key,
          before: null,
          after: null,
          changed: false,
          limited: false,
          locked: lock,
        };
      const raw = target.values[f.key];
      const before = typeof raw === "number" ? raw : null;
      const result = adjusted(before, chosen[f.key] as Adjustment, f.bounds, f.decimals ?? 0);
      return {
        key: f.key,
        before,
        after: result?.after ?? null,
        changed: result !== null && result.after !== before,
        limited: result?.limited ?? false,
      };
    });
    return { target, cells, changed: cells.some((c) => c.changed) };
  });
}

/** The changes to send: the targets that are included and change, with only the cells that change. */
export function changesOf(
  plan: readonly AdjustPlanRow[],
  included: ReadonlySet<string>,
): AdjustChange[] {
  const changes: AdjustChange[] = [];
  for (const row of plan) {
    if (!included.has(row.target.id)) continue;
    const values: Record<string, number> = {};
    for (const cell of row.cells)
      if (cell.changed && cell.after !== null) values[cell.key] = cell.after;
    if (Object.keys(values).length > 0) changes.push({ id: row.target.id, values });
  }
  return changes;
}

/** One refused row: which target, which field when the service names it, and its words. */
export interface AdjustRefusal {
  id: string;
  field?: string;
  said: string;
}

/**
 * Thrown by a dialog's `onSubmit` when the service refused some rows and so saved none of them: each row is named
 * with the service's words, and the dialog shows them under the rows.
 */
export class BulkRefusedError extends Error {
  constructor(
    public readonly rows: readonly AdjustRefusal[],
    message = "",
  ) {
    super(message || rows.map((r) => r.said).join("; "));
    this.name = "BulkRefusedError";
  }
}
