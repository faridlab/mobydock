import type { RowData } from "@tanstack/react-table";
import type { ColumnFilterMeta } from "./types";

/**
 * Module augmentation (the composition-friendly extension mechanism for generated
 * TanStack types — we never edit the library or generated files). Lets each column
 * carry `meta.fieldMeta` so the per-column filter editor can pick the right input.
 */
declare module "@tanstack/react-table" {
  interface ColumnMeta<TData extends RowData, TValue> {
    fieldMeta?: ColumnFilterMeta;
    /** A column of amounts or counts with no field behind it: digits set flush right. */
    numeric?: boolean;
    /** How long the column holds its place as the table narrows: 1 longest, 3 first (`crud/columnFit.ts`). */
    priority?: 1 | 2 | 3;
    /** The width the column needs, in pixels; it is never drawn narrower while the table fits. */
    minWidth?: number;
    /** Never hidden for room (the record's name). */
    keep?: boolean;
    /** Drawn even when every row on the page leaves it empty (`DataTable.hideEmptyColumns`). */
    keepEmpty?: boolean;
    /** What the column is to a phone row: its title, or the status shown as a pill at the right. */
    role?: "title" | "status";
    /** The shape of the picture the title cell carries, so a loading row holds a tile of the same size. */
    picture?: "square" | "wide" | "round";
    /** On a phone row's meta line the value stands alone, without its header ("Rp 74.000", not "Price Rp 74.000"). */
    bare?: boolean;
    /**
     * A control the row keeps in reach (a switch, a link): a phone row draws it, live, on a line of its own under
     * its values, on every row, instead of letting it fall off the two values it shows.
     */
    control?: boolean;
    /**
     * A value a phone row shows on every row, beside the two that matter most (`ColumnOverride.phone`): one the
     * resource wants read at a glance on a phone although its priority would leave it off.
     */
    phone?: boolean;
  }
}
