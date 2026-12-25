import { createContext } from "react";

/**
 * Where a cell is drawn. A table row edits in place; a phone row only shows its values, and the row's "Ubah"
 * opens the edit sheet instead, so a tap on a value never turns into an editor inside a narrow card.
 */
export const CellSurface = createContext<"table" | "phone">("table");

/**
 * Whether the phone row a cell is drawn in carries its own edit button (the row's "Ubah", which opens the edit
 * sheet). The row's menu then leaves its own Edit out, so a card offers one way to edit, not two.
 */
export const PhoneRowEdits = createContext(false);
