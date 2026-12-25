/**
 * What a person chose for a list (its columns and row height), kept in this browser per account and list
 * (`bb.columns.<account>.<list>`). A preference: it names columns, no record, so it stays after sign-out
 * (`@/auth/deviceData`). An id the list no longer offers, or offers nobody without a permission, names no column and
 * so changes nothing. A column of the engine's own (`__…`: the tick box, the row's buttons) is never anyone's to
 * hide, so a kept choice that names one is dropped.
 */
import type { Density } from "@/components/datatable/DataTableToolbar";

export interface ColumnChoice {
  /** Columns the person hid (`true`) or showed (`false`), over what the list starts with. */
  hidden: Record<string, boolean>;
  /** Columns to keep on a wide list whatever room there is (`DataTable.shownColumns`). */
  shown: string[];
  /** Columns the person ticked, which a phone row writes with their names (`DataTable.phoneAsked`). */
  asked: string[];
  /** The row height the person picked; absent, the list's standard. */
  density?: Density;
}

const keyOf = (userId: string, list: string) => `bb.columns.${userId}.${list}`;

const ids = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v) => typeof v === "string") : [];

/** What was kept; nothing chosen when there is no account, no storage, or nothing that reads. */
export function loadColumnChoice(userId: string | undefined, list: string): ColumnChoice {
  try {
    const raw = userId ? JSON.parse(localStorage.getItem(keyOf(userId, list)) ?? "null") : null;
    return {
      hidden: Object.fromEntries(
        Object.entries(raw?.hidden ?? {}).filter(
          ([id, v]) => typeof v === "boolean" && !id.startsWith("__"),
        ),
      ) as Record<string, boolean>,
      shown: ids(raw?.shown),
      asked: ids(raw?.asked),
      density: raw?.density === "compact" ? "compact" : undefined,
    };
  } catch {
    return { hidden: {}, shown: [], asked: [] };
  }
}

/** Keep a choice, or forget the list's when `choice` is null (the standard). */
export function saveColumnChoice(
  userId: string | undefined,
  list: string,
  choice: ColumnChoice | null,
): void {
  if (!userId) return;
  try {
    if (choice) localStorage.setItem(keyOf(userId, list), JSON.stringify(choice));
    else localStorage.removeItem(keyOf(userId, list));
  } catch {
    // Not kept: the choice still holds for this visit.
  }
}
