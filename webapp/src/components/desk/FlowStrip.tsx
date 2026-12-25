import { type MessageKey, useT } from "@/lib/i18n";
import { t as tNow } from "@/lib/i18n/core";
import { useGo } from "@/paths";
import s from "./desk.module.css";

/** One step of a longer piece of work. */
export interface FlowStep {
  key: string;
  label: string;
  /** Whose step it is — "you", "manager", "payroll". */
  who: string;
  /** The screen that works this step; absent when no screen does. */
  to?: string;
}

/** Whose step it is, said as a role a person reads — never a bare pronoun. */
const WHO: Record<string, MessageKey> = {
  you: "inputs.flow.you",
  them: "inputs.flow.them",
  people: "inputs.flow.people",
  "the system": "inputs.flow.system",
};
export const whoLabel = (who: string) =>
  WHO[who] ? tNow(WHO[who]) : who.charAt(0).toUpperCase() + who.slice(1);

/**
 * The flow stepper: where a piece of work that crosses days and people
 * stands. Steps before the current one read as done, the current one is
 * ringed, and every step with a screen is a link to it — so the stepper is the
 * route between screens, not decoration above one.
 *
 * `current` should come from the record the stepper describes. When nothing
 * says where the work stands, pass `null`: every step reads as still to come
 * and none is ringed, because a ring in the wrong place is worse than none.
 */
export function FlowStrip({
  title,
  steps,
  current,
}: {
  title: string;
  steps: readonly FlowStep[];
  /** The key of the step the work stands at; `null` when nothing says. */
  current: string | null;
}) {
  const t = useT();
  const go = useGo();
  const at =
    current === null
      ? -1
      : Math.max(
          0,
          steps.findIndex((x) => x.key === current),
        );
  return (
    <nav className={s.flow} aria-label={title}>
      <div className={s.flowTitle}>{title}</div>
      <div className={s.flowCompact}>
        {at >= 0 ? (
          <>
            {t("inputs.flow.stepOf", { n: at + 1, total: steps.length })} ·{" "}
            <b>{steps[at]?.label}</b> · {whoLabel(steps[at]?.who ?? "")}
          </>
        ) : (
          t("inputs.flow.steps", {
            count: steps.length,
            list: steps.map((x) => x.label).join(" → "),
          })
        )}
      </div>
      <ol className={s.flowSteps}>
        {steps.map((step, n) => {
          const state = n < at ? "done" : n === at ? "now" : "todo";
          const hint = `${step.who === "you" ? t("inputs.flow.yourStep") : t("inputs.flow.with", { who: whoLabel(step.who) })}${step.to ? "" : ` · ${t("inputs.flow.noScreen")}`}`;
          const inner = (
            <>
              <span className={s.stepDot} aria-hidden="true">
                {n < at ? "✓" : n + 1}
              </span>
              <span className={s.stepLabel}>
                {step.label}
                <span className={s.stepWho}>{whoLabel(step.who)}</span>
              </span>
            </>
          );
          return (
            <li key={step.key} className={s.step} data-state={state}>
              {step.to && n !== at ? (
                <button
                  type="button"
                  className={s.stepBtn}
                  title={hint}
                  onClick={() => go(step.to as string)}
                >
                  {inner}
                </button>
              ) : (
                <span
                  className={s.stepBtn}
                  title={hint}
                  aria-disabled={step.to ? undefined : "true"}
                  aria-current={n === at ? "step" : undefined}
                >
                  {inner}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
