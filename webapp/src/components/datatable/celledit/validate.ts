import type { ZodIssue } from "zod";
import { issueWords } from "@/lib/errorText";
import { t } from "@/lib/i18n/core";

/** True when two values are equal for the purpose of skipping a no-op commit
 *  (treats null/undefined/"" as the same "empty"). */
export const sameValue = (a: unknown, b: unknown): boolean =>
  a === b ||
  ((a === null || a === undefined || a === "") && (b === null || b === undefined || b === ""));

type FieldZod = {
  safeParse: (v: unknown) => { success: boolean; error?: { issues?: ZodIssue[] } };
};

/** safeParse the coerced value against the field's slice of the update schema.
 *  Returns an error message (a schema's own words kept, Zod's stock English worded in the screen's language),
 *  or null when valid / no schema to check against. */
export function validateField(schema: unknown, field: string, value: unknown): string | null {
  try {
    // biome-ignore lint/suspicious/noExplicitAny: reaching into Zod internals like introspect.ts
    const s = schema as any;
    const shape: Record<string, FieldZod> =
      s?.shape ?? (typeof s?._def?.shape === "function" ? s._def.shape() : s?._def?.shape) ?? {};
    const fieldSchema = shape[field];
    if (!fieldSchema) return null;
    const res = fieldSchema.safeParse(value);
    if (res.success) return null;
    const issue = res.error?.issues?.[0];
    return issue ? issueWords(issue, value) : t("table.cell.invalid");
  } catch {
    return null;
  }
}
