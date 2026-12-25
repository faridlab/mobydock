import type { DeskTone } from "@/components/desk/ToneChip";

/** How one thing stands, as `mobydock status --json` says it. */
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

/** The last line of `mobydock status`, in the same words. */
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
