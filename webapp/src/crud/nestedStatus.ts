import { valueWord } from "./fieldLabels";

/**
 * Whether a child's state is its parent's: the same words, however each was written (`on_sale`, "On sale"). A
 * nested row says its state only when it differs, so a column of active variants under an active product does not
 * repeat "Active" on every line.
 */
export function sameState(
  child: string,
  parent: string | undefined,
  d: Parameters<typeof valueWord>[0],
  field: string | undefined,
): boolean {
  if (!parent) return false;
  const norm = (v: string) => v.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
  return norm(child) === norm(parent) || norm(valueWord(d, field, child)) === norm(parent);
}
