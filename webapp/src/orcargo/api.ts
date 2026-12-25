import type { Report } from "./report";

/** One stack of the page, as `/api/v1/stacks` lists it. */
export interface Stack {
  /** What the API calls it; it stays when other stacks come and go. */
  number: number;
  name: string;
  environment: string;
  /** The version in the env file; null when the settings file names no setting for it. */
  version: string | null;
  can_update: boolean;
  /** Whether going back can also put the database back. */
  can_restore: boolean;
  /** Why it cannot be used now; then there is nothing to ask about it. */
  problem?: string;
}

export interface Usage {
  name: string;
  cpu: string;
  memory: string;
}

export interface LogLine {
  time: string;
  text: string;
}

/** One update, rollback or first start, as `orcargo history --json` prints it. Times are seconds since 1970. */
export interface Attempt {
  kind: "update" | "rollback" | "install";
  from: string;
  to: string;
  started: number;
  /** The moment before the database could change; null while it cannot have changed. */
  before: number | null;
  finished: number | null;
  ending: "succeeded" | "restored" | "failed" | null;
  message: string;
}

/** A change that was started from a page. Times are seconds since 1970. */
export interface JobHead {
  id: number;
  title: string;
  started: number;
  /** Null while it runs, and when it was interrupted. */
  finished: number | null;
  running: boolean;
  /** What went wrong; null while it runs and when it went well. */
  problem: string | null;
}

export interface Job extends JobHead {
  question: { number: number; text: string } | null;
  /** The lines from the number asked for on. */
  lines: string[];
  next: number;
}

export type Order =
  | { do: "start" | "stop" | "restart"; name: string }
  | { do: "start_all" | "stop_all" }
  | { do: "update"; version: string }
  | { do: "rollback"; database: "keep" | "restore" | null };

/** Orcargo answered, and said no. */
export class Refused extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const KEEP = "orcargo.key";
let key = "";

/** Takes the key out of the address, where a link or a screenshot could show it, and keeps it in this browser. */
export function takeKey(): void {
  const given = new URLSearchParams(location.hash.slice(1)).get("key");
  if (given) history.replaceState(null, "", location.pathname);
  key = given || kept();
}

function kept(): string {
  try {
    return localStorage.getItem(KEEP) ?? "";
  } catch {
    // Nothing is kept in this browser: the key lives as long as the page.
    return "";
  }
}

export function setKey(given: string): void {
  key = given.trim();
}

/** Only a key that works is kept, so a link of another website cannot throw the good one away. */
function keep(): void {
  if (kept() === key) return;
  try {
    localStorage.setItem(KEEP, key);
  } catch {
    // As above.
  }
}

async function ask<T>(path: string, body?: unknown): Promise<T> {
  const answer = await fetch(`api/v1/${path}`, {
    method: body === undefined ? "GET" : "POST",
    // Only characters a header can hold, or the browser would refuse to ask at all.
    headers: {
      Authorization: `Bearer ${key.replace(/[^0-9a-f]/gi, "")}`,
      // Orcargo takes a change only as JSON, which another website cannot send without asking.
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
  });
  if (answer.status === 401 && kept() && kept() !== key) {
    key = kept();
    return ask(path, body);
  }
  if (!answer.ok) throw new Refused(answer.status, await answer.text());
  keep();
  return (await answer.json()) as T;
}

export const api = {
  stacks: () => ask<Stack[]>("stacks"),
  status: (stack: number) => ask<Report>(`stacks/${stack}/status`),
  check: (stack: number) => ask<Report>(`stacks/${stack}/check`),
  usage: (stack: number) => ask<Usage[]>(`stacks/${stack}/usage`),
  history: (stack: number) => ask<{ attempts: Attempt[] }>(`stacks/${stack}/history`),
  logs: (stack: number, name: string) => ask<LogLine[]>(`stacks/${stack}/logs?name=${name}`),
  jobs: (stack: number) => ask<JobHead[]>(`stacks/${stack}/jobs`),
  /** One change, or the last one without an `id`. */
  job: (stack: number, after: number, id?: number) =>
    ask<Job>(`stacks/${stack}/job?after=${after}${id === undefined ? "" : `&id=${id}`}`),
  act: (stack: number, order: Order) => ask<{ id: number }>(`stacks/${stack}/act`, order),
  reply: (stack: number, job: number, question: number, yes: boolean) =>
    ask<object>(`stacks/${stack}/reply`, { job, question, yes }),
};

/** A sentence for the person, whatever went wrong. */
export function problemOf(error: unknown): string {
  return error instanceof Refused
    ? error.message
    : "Orcargo gives no answer. Is it still running, and the SSH tunnel open?";
}
