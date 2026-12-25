import { Button } from "@mantine/core";
import type { ReactNode } from "react";
import { useT } from "@/lib/i18n";
import { useGo } from "@/paths";
import s from "./desk.module.css";

/** One numbered step of what follows. */
export interface NextStep {
  title: ReactNode;
  sub?: ReactNode;
  /** The screen that does this step. Absent means the step is told, not linked. */
  to?: string;
  onClick?: () => void;
  /** The button's words; "Open" when omitted. */
  label?: string;
  /** The one step worth doing first. At most one per card. */
  primary?: boolean;
  /** Already true — drawn with a tick, and its button stays for a re-check. */
  done?: boolean;
}

/**
 * What happens next: how a screen ends. Finishing something should never leave
 * a person staring at a success message wondering whose turn it is, so every
 * screen that is part of longer work closes with the steps that follow, in the
 * order they are worth doing, each opening the screen that does it.
 */
export function NextCard({
  kicker,
  title,
  sub,
  steps,
  foot,
  tone = "accent",
}: {
  kicker?: string;
  title: ReactNode;
  sub?: ReactNode;
  steps: NextStep[];
  foot?: ReactNode;
  tone?: "accent" | "good" | "warn";
}) {
  const t = useT();
  const go = useGo();
  return (
    <section className={s.next} data-tone={tone}>
      <div className={s.nextHead}>
        <span className={s.nextKicker}>{kicker ?? t("inputs.desk.nextKicker")}</span>
        <h2 className={s.nextTitle}>{title}</h2>
      </div>
      {sub ? <p className={s.nextSub}>{sub}</p> : null}
      <ol className={s.nextList}>
        {steps.map((step, n) => {
          const act = step.onClick ?? (step.to ? () => go(step.to as string) : undefined);
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: the steps are an ordered list
            <li key={n} className={s.nextStep} data-done={!!step.done}>
              <span className={s.nextN} aria-hidden="true">
                {step.done ? "✓" : n + 1}
              </span>
              <span className={s.nextBody}>
                <b>{step.title}</b>
                {step.sub ? <span>{step.sub}</span> : null}
              </span>
              {act ? (
                <Button
                  size="compact-sm"
                  variant={step.primary && !step.done ? "filled" : "default"}
                  fw={step.primary && !step.done ? 600 : 500}
                  onClick={act}
                >
                  {step.label ?? t("common.open")}
                </Button>
              ) : (
                <span />
              )}
            </li>
          );
        })}
      </ol>
      {foot ? <div className={s.nextFoot}>{foot}</div> : null}
    </section>
  );
}
