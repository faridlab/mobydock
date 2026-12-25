import { NumberInput } from "@mantine/core";
import { fromPercent, type PercentScale, toPercent } from "@/lib/percent";
import { useCellEditor } from "./CellEditorFrame";
import type { CellEditorProps } from "./types";

/**
 * percent: a person types the percent (12,5) whatever the field stores, a fraction (0.125), a percent (12.5) or
 * basis points (1250); the draft is kept in the field's own shape. Held between 0 and 100.
 */
export function PercentCell({ percent }: CellEditorProps) {
  const scale: PercentScale = percent ?? "percent";
  const { draft, setDraft, fieldProps } = useCellEditor();
  const shown = toPercent(draft, scale);
  return (
    <NumberInput
      {...fieldProps}
      value={shown ?? ""}
      onChange={(v) => setDraft(v === "" ? null : fromPercent(v, scale))}
      suffix="%"
      min={0}
      max={100}
      clampBehavior="strict"
      decimalScale={scale === "bps" ? 2 : 4}
      hideControls
      inputMode="decimal"
    />
  );
}
