import { NumberInput, type NumberInputProps, Text } from "@mantine/core";
import type { ReactNode } from "react";
import { numberMarks } from "@/lib/numberMarks";

export interface NumberWithUnitProps
  extends Omit<NumberInputProps, "value" | "defaultValue" | "onChange" | "rightSection"> {
  value: number | null | undefined;
  onChange: (value: number | null) => void;
  /** The unit, kept at the right edge of the field: "g", "kg", "cm". */
  unit: string;
  /** A line under the field, quiet: "= 6 kg" for 6000 g. */
  hint?: ReactNode;
}

/**
 * A number with its unit at the right of the field, thousands separated by the locale's own mark ("1.500" in
 * Indonesian, "1,500" in English), and an optional hint under it such as "= 6 kg".
 *
 * The value is a plain number, or null when the field is empty. Bounds and decimals are the screen's
 * (`min`, `max`, `decimalScale`).
 */
export function NumberWithUnit({
  value,
  onChange,
  unit,
  hint,
  decimalScale,
  ...rest
}: NumberWithUnitProps) {
  return (
    <div>
      <NumberInput
        hideControls
        {...rest}
        decimalScale={decimalScale}
        thousandSeparator={numberMarks().thousandSeparator}
        decimalSeparator={numberMarks().decimalSeparator}
        value={value ?? ""}
        onChange={(next) => {
          if (typeof next === "number") onChange(next);
          else if (next === "") onChange(null);
        }}
        rightSectionWidth={Math.max(40, unit.length * 9 + 22)}
        rightSectionPointerEvents="none"
        rightSection={
          <Text component="span" fz={13} c="var(--bb-dim)">
            {unit}
          </Text>
        }
      />
      {hint ? (
        <Text fz={12} c="var(--bb-dim)" mt={4}>
          {hint}
        </Text>
      ) : null}
    </div>
  );
}
