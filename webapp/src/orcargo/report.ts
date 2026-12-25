import type { DeskTone } from "@/components/desk/ToneChip";

/** How one thing stands, as `orcargo status --json` says it. */
export type Outcome = "ok" | "unknown" | "warn" | "fail";

export interface Service {
  service: string;
  /** Empty when the service has no container. */
  container: string;
  version: string;
  state: string;
  health: string;
  since: string;
  /** The ports of the machine it holds; left out when there are none. */
  ports?: number[];
  outcome: Outcome;
}

export interface Finding {
  label: string;
  outcome: Outcome;
  detail: string;
}

/** What `status --json` and `check --json` print. `services` is left out when there are none. */
export interface Report {
  name: string;
  environment: string;
  outcome: Outcome;
  services?: Service[];
  findings: Finding[];
}

/** The word and the colour of an outcome. What could not be checked never looks good. */
export const OUTCOMES: Record<Outcome, { word: string; tone: DeskTone }> = {
  ok: { word: "Good", tone: "good" },
  unknown: { word: "Not checked", tone: "neutral" },
  warn: { word: "Look at this", tone: "warn" },
  fail: { word: "Fix this", tone: "crit" },
};

/** What the server writes in place of the text of a program, for who may only look. */
export const HIDDEN = "an operator can read why";

/**
 * For one card: its texts, with the line in place of a hidden one only where something is not good, and only once.
 */
export function hiddenOnce(): (text: string | null | undefined, bad: boolean) => string | null {
  let said = false;
  return (text, bad) => {
    if (text !== HIDDEN) return text || null;
    if (!bad || said) return null;
    said = true;
    return text;
  };
}

const STATES: Record<string, string> = {
  exited: "has stopped",
  dead: "has stopped",
  restarting: "keeps restarting",
  paused: "is paused",
  created: "is not started",
  "not started": "is not started",
};

/** How many of the services that should run do. One that finished its work and ended well is not counted. */
export function running(report: Report): string | null {
  const meant = (report.services ?? []).filter(
    (one) => one.state === "running" || one.outcome !== "ok",
  );
  if (meant.length === 0) return null;
  const up = meant.filter((one) => one.state === "running").length;
  return `${up} of ${meant.length} ${meant.length === 1 ? "service runs" : "services run"}`;
}

/** What is not good, by name. */
export function wrong(report: Report): string {
  const bad = (outcome: Outcome) => outcome === "fail" || outcome === "warn";
  const services = (report.services ?? [])
    .filter((one) => bad(one.outcome))
    .map((one) => {
      if (one.state !== "running")
        return `${one.service} ${STATES[one.state] ?? `is ${one.state}`}`;
      const unwell = one.health === "unhealthy" || one.health === "starting";
      return `${one.service} ${unwell ? `is ${one.health}` : "needs a look"}`;
    });
  const findings = report.findings
    .filter((one) => bad(one.outcome))
    .map((one) => `${one.label} ${one.outcome === "fail" ? "needs fixing" : "needs a look"}`);
  const all = [...new Set([...services, ...findings])];
  const unknown = [...(report.services ?? []), ...report.findings].filter(
    (one) => one.outcome === "unknown",
  );
  const more = all.length > 3 ? [`and ${all.length - 3} more`] : [];
  if (all.length > 0) return [...all.slice(0, 3), ...more].join(", ");
  return unknown.length > 0 ? `${unknown.length} not checked` : "Everything is good.";
}

/** The last line of `orcargo status`, in the same words. */
export function summary(report: Report): string {
  const all = [...(report.services ?? []), ...report.findings];
  const count = (outcome: Outcome) => all.filter((one) => one.outcome === outcome).length;
  const parts = [
    [count("fail"), "to fix"],
    [count("warn"), "to look at"],
    [count("unknown"), "not checked"],
  ]
    .filter(([number]) => number !== 0)
    .map(([number, words]) => `${number} ${words}`);
  return parts.length === 0 ? "Everything is good." : `${parts.join(", ")}.`;
}
