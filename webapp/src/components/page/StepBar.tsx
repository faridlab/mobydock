import { VisuallyHidden } from "@mantine/core";
import { IconCheck, IconX } from "@tabler/icons-react";
import type { ReactNode } from "react";
import { useT } from "@/lib/i18n";
import s from "./parts.module.css";

/** Where a step stands, when the screen says so itself instead of by the bar's `current` index. */
export type StepState = "done" | "current" | "upcoming" | "failed";

export interface StepBarStep {
  key: string;
  label: string;
  /** When the step was reached ("13 Nov 01.38"), under its label. */
  at?: ReactNode;
  /**
   * The step's own state, over the one the bar works out from `current`. Either way the state is said in words to
   * assistive technology ("Shipped, current"), as the bar draws it.
   */
  state?: StepState;
}

/** The word for each state as drawn ("todo" is a step still ahead). */
const WORD = {
  done: "shared.timeline.done",
  current: "shared.timeline.current",
  todo: "shared.timeline.upcoming",
  failed: "shared.timeline.failed",
} as const;

/**
 * A record's main road as a short horizontal bar: four or five steps, the ones behind ticked in green, the one it
 * stands on ringed, the rest hollow, each with the time it was reached. It is the compact form of the record's
 * road, for a screen that has no room for the vertical list.
 *
 * `current` is the index of the step the record stands on, `-1` before the first (and the default, for a bar whose
 * steps all say their own `state`). `stopped` draws that step in red, for a record that left the road there
 * (cancelled). A step may say its own `state`, including `failed`. `framed` sets the bar in a sunken well, for a
 * card or a sheet, and `compact` tightens it. The list is named by `label` for assistive technology, and the
 * current step carries `aria-current="step"`.
 */
export function StepBar({
  steps,
  current = -1,
  stopped = false,
  label,
  framed = false,
  compact = false,
}: {
  steps: StepBarStep[];
  current?: number;
  stopped?: boolean;
  label: string;
  framed?: boolean;
  compact?: boolean;
}) {
  const t = useT();
  return (
    <ol
      className={s.steps}
      aria-label={label}
      data-stopped={stopped || undefined}
      data-framed={framed || undefined}
      data-compact={compact || undefined}
      style={{ ["--n" as string]: steps.length }}
    >
      {steps.map((step, i) => {
        const computed = i < current ? "done" : i === current ? "current" : "todo";
        const own =
          step.state === undefined ? undefined : step.state === "upcoming" ? "todo" : step.state;
        const state: keyof typeof WORD = own ?? computed;
        // The last step reached is done, not waiting, unless the road stopped there.
        const shown =
          own === undefined && state === "current" && i === steps.length - 1 && !stopped
            ? "done"
            : state;
        return (
          <li
            key={step.key}
            className={s.step}
            data-state={shown}
            aria-current={state === "current" ? "step" : undefined}
          >
            <span className={s.dot} aria-hidden>
              {shown === "done" ? (
                <IconCheck size={10} stroke={3} />
              ) : shown === "failed" ? (
                <IconX size={10} stroke={3} />
              ) : null}
            </span>
            <span className={s.stepLabel}>
              {step.label}
              <VisuallyHidden>, {t(WORD[shown]).toLocaleLowerCase()}</VisuallyHidden>
            </span>
            {step.at ? <span className={s.stepAt}>{step.at}</span> : null}
          </li>
        );
      })}
    </ol>
  );
}
