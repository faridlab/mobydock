/**
 * The words a stored value is shown in.
 *
 * Records keep their values in the shape the database wants — `own_account`,
 * `self_service`, `PENDING`, a UUID — and every screen that printed them as
 * they came showed a person the storage format. This is the one place a value
 * becomes words: a short registry for the values whose plain reading would be
 * wrong or clumsy, then a general rule (snake_case and SHOUTING become a
 * sentence), and a guard so an id never reaches the screen at all.
 *
 * Pure and framework-free: cells, filter chips, drawers and exports all call it,
 * so a value reads the same wherever it appears.
 */

import { t } from "@/lib/i18n/core";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** True for a canonical UUID — a value that must never be shown as words. */
export const isUuid = (v: unknown): boolean => typeof v === "string" && UUID.test(v.trim());

/**
 * Values whose general reading would be wrong or clumsy. Keyed by the value;
 * a field-scoped entry (`field:value`) wins where one field means something
 * different by the same word.
 */
const LABELS: Record<string, string> = {
  // who paid
  own_account: "Paid by the employee",
  company_account: "Paid by the company",
  // where a punch came from
  self_service: "Self-service",
  kiosk: "Kiosk",
  // where a request stands
  pending: "Waiting",
  submitted: "Waiting for approval",
  in_progress: "In progress",
  no_show: "No-show",
  // who approves
  specific_employee: "A named person",
  manager_of_requester: "Their manager",
  department_head: "Department head",
  // leave parts of a day
  "part:full": "Full day",
  "part:am": "Morning",
  "part:pm": "Afternoon",
  // timesheet entry kinds
  "entry_type:work": "Ordinary time",
  "entry_type:timeoff": "Time off",
};

/** The general rule: `in_progress` → "In progress", `REJECTED` → "Rejected". */
export function humanizeValue(raw: string): string {
  const spaced = raw.trim().replace(/[_-]+/g, " ").replace(/\s+/g, " ");
  if (!spaced) return "";
  const lower = spaced === spaced.toUpperCase() ? spaced.toLowerCase() : spaced;
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

/**
 * A stored value in words. `field` (the column name) lets one field read a word
 * its own way. Empty and UUID values come back as an em dash: an unresolved id
 * is a bug to fix, never something to show.
 */
export function valueLabel(value: unknown, field?: string): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean") return value ? t("common.yes") : t("common.no");
  const raw = String(value);
  if (isUuid(raw)) return "—";
  const key = raw.trim().toLowerCase();
  return (field ? LABELS[`${field}:${key}`] : undefined) ?? LABELS[key] ?? humanizeValue(raw);
}
