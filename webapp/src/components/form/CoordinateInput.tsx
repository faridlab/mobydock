import type { FieldValues } from "react-hook-form";
import { COORDINATE_MARKS } from "@/lib/numberMarks";
import { RHFNumberInput } from "./inputs";

/**
 * A latitude or longitude: a number written as a map writes it (`-6.2088`), never grouped, whatever the locale. The
 * decimals are left as typed: the schema, not the input, says how fine a coordinate may be.
 */
export function RHFCoordinateInput<T extends FieldValues>(
  props: Parameters<typeof RHFNumberInput<T>>[0],
) {
  return <RHFNumberInput hideControls inputMode="decimal" {...COORDINATE_MARKS} {...props} />;
}
