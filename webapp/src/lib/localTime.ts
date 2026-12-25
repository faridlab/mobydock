/** A UTC instant as the value of a `datetime-local` field, in the browser's own time; blank for none. */
export function toLocalInput(iso: string | null | undefined): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const two = (n: number): string => String(n).padStart(2, "0");

  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}T${two(date.getHours())}:${two(date.getMinutes())}`;
}

/** A `datetime-local` value as a UTC instant, or null when blank. */
export const instant = (local: string): string | null =>
  local ? new Date(local).toISOString() : null;
