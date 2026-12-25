import { httpRequest } from "@/generated/shared/http";
import type { AnyResourceDescriptor } from "../types";

/**
 * A resource's import, through its service (`imports: true`):
 *
 * - `GET {resource}/import/template` → the columns a file is read by;
 * - `POST {resource}/import/check` `{ rows, updateExisting }` → what importing would do, nothing written;
 * - `POST {resource}/import/apply` (same body) → writes the rows the check finds ready.
 *
 * Rows go as the file's titled rows; the service maps the titles to its fields and checks each row by its own rules.
 */

export interface ImportColumn {
  key: string;
  label: string;
  required: boolean;
  example?: string;
}

export interface ImportCheck {
  total: number;
  ready: number;
  create: number;
  update: number;
  /** The rows it would leave out, by their row number in the file (the title row is 1), with the reason. */
  skipped: { row: number; message: string }[];
}

type Raw = Record<string, unknown>;

function urlOf(d: AnyResourceDescriptor, path: string): string {
  const client = d.service?.() as unknown as { url?: (p: string) => string } | undefined;
  if (typeof client?.url !== "function") throw new Error(`${d.name} has no service to import into`);
  return client.url(path);
}

const dataOf = (body: unknown) => ((body as Raw | null)?.data ?? body) as Raw;

export async function importTemplate(d: AnyResourceDescriptor): Promise<ImportColumn[]> {
  const res = await httpRequest(urlOf(d, "/import/template"), { method: "GET" });
  const cols = dataOf(await res.json()).columns;
  return (Array.isArray(cols) ? (cols as Raw[]) : []).map((c) => ({
    key: String(c.key),
    label: String(c.label ?? c.key),
    required: c.required === true,
    example: c.example === undefined || c.example === null ? undefined : String(c.example),
  }));
}

export function parseImportCheck(body: unknown): ImportCheck {
  const d = dataOf(body);
  const n = (v: unknown) => Number(v ?? 0) || 0;
  return {
    total: n(d.total),
    ready: n(d.ready),
    create: n(d.create),
    update: n(d.update),
    skipped: (Array.isArray(d.skipped) ? (d.skipped as Raw[]) : []).map((s) => ({
      row: n(s.row),
      message: String(s.message ?? ""),
    })),
  };
}

async function send(
  d: AnyResourceDescriptor,
  step: "check" | "apply",
  rows: readonly Raw[],
  updateExisting: boolean,
): Promise<ImportCheck> {
  const res = await httpRequest(urlOf(d, `/import/${step}`), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ rows, updateExisting }),
  });
  return parseImportCheck(await res.json());
}

export const checkImport = (
  d: AnyResourceDescriptor,
  rows: readonly Raw[],
  updateExisting: boolean,
) => send(d, "check", rows, updateExisting);

export const applyImport = (
  d: AnyResourceDescriptor,
  rows: readonly Raw[],
  updateExisting: boolean,
) => send(d, "apply", rows, updateExisting);
