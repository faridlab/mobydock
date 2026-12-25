/**
 * Percentages, whichever way a field stores them.
 *
 * A rate reaches the screen in one of three shapes: a fraction (0.125), a plain percent (12.5) or basis points
 * (1250, a `*_bps` column, which keeps a rate exact as an integer). A person always reads and types the percent;
 * these turn the stored number into that and back, so the three shapes edit and show alike.
 */
export type PercentScale = "fraction" | "percent" | "bps";

/** How many stored units make one percent, per shape. */
const PER_PERCENT: Record<PercentScale, number> = { fraction: 0.01, percent: 1, bps: 100 };

/** A field named `*_bps` keeps basis points; any other is told its shape by its resource. */
export function percentScaleOf(field: string): PercentScale | undefined {
  return /(^|_)bps$/i.test(field) ? "bps" : undefined;
}

/** The stored number as the percent a person reads: 1250 bps is 12.5, 0.125 as a fraction is 12.5. */
export function toPercent(stored: unknown, scale: PercentScale): number | null {
  if (stored == null || stored === "") return null;
  const n = Number(stored);
  if (!Number.isFinite(n)) return null;
  // Rounded to the shape's own precision, so 0.07 as a fraction reads 7 and not 7.000000000000001.
  return Math.round((n / PER_PERCENT[scale]) * 10_000) / 10_000;
}

/**
 * The percent a person typed as the number the field stores: 12.5 is 1250 bps, 0.125 as a fraction. Basis points
 * are whole numbers, so a percent finer than a hundredth is rounded to the nearest one.
 */
export function fromPercent(percent: unknown, scale: PercentScale): number | null {
  if (percent == null || percent === "") return null;
  const n = Number(percent);
  if (!Number.isFinite(n)) return null;
  const stored = n * PER_PERCENT[scale];
  if (scale === "bps") return Math.round(stored);
  return Math.round(stored * 1_000_000) / 1_000_000;
}
