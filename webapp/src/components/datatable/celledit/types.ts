import type { FieldMeta } from "@/crud/types";
import type { PercentScale } from "@/lib/percent";

/**
 * What a per-kind cell editor is told about the field it edits. The draft, the keyboard, saving and errors come
 * from the frame it sits in (`useCellEditor()` in ./CellEditorFrame), never from here, so a built-in editor and
 * a resource's own one work the same way.
 */
export interface CellEditorProps {
  /** The snake_case field (for a relation, its FK). */
  field: string;
  /** The resource, so an enum reads in the resource's own words. */
  resource?: string;
  meta?: FieldMeta;
  enumValues?: string[];
  relation?: { resource: string; labelField: string };
  /** The whole row: a money field reads its currency from it. */
  row?: Record<string, unknown>;
  /** How a percent field stores its number. */
  percent?: PercentScale;
}

/** The narrowest each kind of editor may be, so a select never shows a clipped word. */
export const EDITOR_MIN_WIDTH = {
  select: 160,
  dateTime: 240,
  date: 160,
  money: 140,
  number: 112,
  text: 200,
} as const;
