import type { Names } from "./panel/states";
import type { Asker } from "./panel/types";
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
  /** Who asked for it; left out when that was not written down. */
  by?: Asker | null;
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
  by?: Asker | null;
}

/** Changes of version, oldest first; `next` is what to ask with for the older ones, when there are some. */
export interface History {
  attempts: Attempt[];
  next?: number | null;
}

export interface Job extends JobHead {
  /** How many lines before the ones given are not in the answer. */
  left_out?: number;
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
    /** How long to wait before the next try, when the answer says so. */
    readonly retryAfter: number | null = null,
  ) {
    super(message);
  }

  /** What has to happen first, when a refusal says so. */
  get needs(): "confirm" | "authenticator" | null {
    if (this.status !== 403) return null;
    if (this.message === '{"needs":"confirm"}') return "confirm";
    return this.message === '{"needs":"authenticator"}' ? "authenticator" : null;
  }
}

export type Method = "GET" | "POST" | "PATCH" | "DELETE";

/**
 * How many requests of this page are on the way at a time. The server takes eight of one person, over every
 * tab, and a few are left for the others.
 */
export const AT_ONCE = 5;
/** Lets `most` through at a time, and the others in the order in which they came; `first` goes ahead. */
function gate(most: number) {
  let underWay = 0;
  const queue: (() => void)[] = [];
  return {
    async enter(first: boolean) {
      if (underWay < most) underWay += 1;
      else
        await new Promise<void>((go) => {
          if (first) queue.unshift(go);
          else queue.push(go);
        });
    },
    // A place that is given up goes straight to the next one.
    leave() {
      const next = queue.shift();
      if (next) next();
      else underWay -= 1;
    },
  };
}

const page = gate(AT_ONCE);
const lanes = new Map<string, ReturnType<typeof gate>>();

/**
 * What runs programs of a stack: the server takes two of those of one person at a time. Each tab asks them in two
 * rows, one request at a time in each: what the page asks by itself (how it is, then what it uses), and what a
 * person opened (a log or a check), which so never waits for the other.
 */
function laneOf(path: string) {
  const found = /^stacks\/(\d+)\/(status|usage|check|logs)\b/.exec(path);
  if (!found) return null;
  const [, stack, what] = found;
  const opened = what === "check" || what === "logs";
  const name = `${stack} ${opened ? "opened" : "looks"}`;
  const lane = lanes.get(name) ?? gate(1);
  lanes.set(name, lane);
  return { lane, opened };
}

/** One request. Without a bearer it is for one of the addresses that are for nobody. */
export async function request(path: string, method: Method, bearer: string | null, body?: unknown) {
  const row = laneOf(path);
  // What a person ordered or opened does not wait behind what the page asks by itself.
  const first = method !== "GET" || row?.opened === true;
  await row?.lane.enter(false);
  await page.enter(first);
  try {
    return await sendOne(path, method, bearer, body);
  } finally {
    page.leave();
    row?.lane.leave();
  }
}

function sendOne(path: string, method: Method, bearer: string | null, body: unknown) {
  return fetch(`api/v1/${path}`, {
    method,
    headers: {
      ...(bearer === null ? {} : { Authorization: `Bearer ${bearer}` }),
      // Orcargo takes a change only as JSON, which another website cannot send without asking.
      ...(method === "GET" ? {} : { "Content-Type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
  });
}

export async function answerOf<T>(answer: Response): Promise<T> {
  if (!answer.ok) {
    const wait = Number(answer.headers.get("Retry-After"));
    throw new Refused(answer.status, await answer.text(), wait > 0 ? wait : null);
  }
  return (await answer.json()) as T;
}

/** How a request is sent: with the key of `orcargo web`, or with the session of a person. */
export type Sender = <T>(path: string, method: Method, body?: unknown) => Promise<T>;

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

async function withKey<T>(path: string, method: Method, body?: unknown): Promise<T> {
  // Only characters a header can hold, or the browser would refuse to ask at all.
  const answer = await request(path, method, key.replace(/[^0-9a-f]/gi, ""), body);
  if (answer.status === 401 && kept() && kept() !== key) {
    key = kept();
    return withKey(path, method, body);
  }
  const value = await answerOf<T>(answer);
  keep();
  return value;
}

let sender: Sender = withKey;

/** Chooses who the requests are from; without one, whoever holds the key. */
export function sendWith(given: Sender | null): void {
  sender = given ?? withKey;
}

export const send: Sender = (path, method, body) => sender(path, method, body);

function ask<T>(path: string, body?: unknown): Promise<T> {
  return send<T>(path, body === undefined ? "GET" : "POST", body);
}

export const api = {
  stacks: () => ask<Stack[]>("stacks"),
  addresses: () => ask<Names>("addresses"),
  status: (stack: number) => ask<Report>(`stacks/${stack}/status`),
  check: (stack: number) => ask<Report>(`stacks/${stack}/check`),
  usage: (stack: number) => ask<Usage[]>(`stacks/${stack}/usage`),
  history: (stack: number, before?: number) =>
    ask<History>(`stacks/${stack}/history${before === undefined ? "" : `?before=${before}`}`),
  logs: (stack: number, name: string) => ask<LogLine[]>(`stacks/${stack}/logs?name=${name}`),
  jobs: (stack: number) => ask<JobHead[]>(`stacks/${stack}/jobs`),
  /** One change, or the last one without an `id`. */
  job: (stack: number, after: number, id?: number) =>
    ask<Job>(`stacks/${stack}/job?after=${after}${id === undefined ? "" : `&id=${id}`}`),
  act: (stack: number, order: Order) => ask<{ id: number }>(`stacks/${stack}/act`, order),
  reply: (stack: number, job: number, question: number, yes: boolean) =>
    ask<object>(`stacks/${stack}/reply`, { job, question, yes }),
};

/** The person closed the question for their password, so nothing was sent again. */
export class Cancelled extends Error {}

/** A sentence for the person, whatever went wrong. */
export function problemOf(error: unknown): string {
  if (error instanceof Cancelled) return "Nothing was done: your password was not given.";
  if (!(error instanceof Refused)) {
    return "Orcargo gives no answer. Is it still running, and the SSH tunnel open?";
  }
  if (error.needs === "confirm") return "Give your password again, then repeat this.";
  if (error.needs === "authenticator") return "Set up an authenticator app first.";
  return error.message;
}
