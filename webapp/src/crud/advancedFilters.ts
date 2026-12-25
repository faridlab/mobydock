/**
 * Whether the list offers its condition builder (field, operator, value, joined by AND or OR) beside the named
 * filters.
 *
 * The builder speaks the query language rather than the reader's, so a list leads with named filters and
 * keeps the builder out of sight. A product whose readers do build conditions (an internal data tool) turns
 * it back on once, at startup.
 */
let enabled = false;

/** Offer the condition builder on every list. Call it once, before the first render. */
export function setAdvancedFilters(on: boolean): void {
  enabled = on;
}

/** Whether the condition builder is offered. */
export function advancedFilters(): boolean {
  return enabled;
}
