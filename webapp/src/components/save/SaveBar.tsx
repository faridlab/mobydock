import { useMediaQuery } from "@mantine/hooks";
import { notifications } from "@mantine/notifications";
import { useState } from "react";
import { getErrorMessage } from "@/lib/api/client";
import { useT } from "@/lib/i18n";
import { openConfirm } from "../confirm";
import { PHONE_QUERY, StickyActionBar } from "../page/StickyActionBar";
import { useSaveScope } from "./SaveScope";
import type { SaveOutcome } from "./saveStore";
import s from "./settings.module.css";

/** From this many unsaved changes on, Discard asks before it throws them away; below it, it puts them back at once. */
export const DISCARD_ASKS_FROM = 3;

/** A second way to save: the same save of every changed section, then a step of the page's own. */
export interface SaveBarSecondary {
  label: string;
  /**
   * Runs after every section saved (never when one failed), with what saved. Publishing the record, opening the
   * new one. A failure it throws is shown as a notification; the sections stay saved.
   */
  onSave: (outcome: SaveOutcome) => Promise<void> | void;
  /** Held back while the page is not ready for the step (a record that cannot go live yet). */
  disabled?: boolean;
  /** Why it is held back, said under the summary while `disabled`: "Set a price above 0 to publish." */
  hint?: string;
  /**
   * `"primary"` makes this the page's main action: it takes the dark pill at the end of the bar and Save turns
   * into the quiet one before it. For a page whose usual way to finish is the second one (a create page where
   * "Save and show" is the common path and "Save as draft" the exception). Cmd+S still runs the plain Save.
   */
  emphasis?: "primary";
  /**
   * Pressed while `disabled`: show the person what is missing (scroll to it, mark the fields). With it, the held
   * button and its hint still take a press instead of ignoring it; the save and the step do not run.
   */
  onBlocked?: () => void;
}

/**
 * The one save of a page made of several cards. It appears when anything in its `SaveScope` changed and says
 * how much ("3 unsaved changes · Discard · Save"); Save runs the changed sections in order, Discard puts them
 * all back (asking first from three changes on). While saving, every button waits. When a section fails, the
 * bar says how many did ("1 section failed to save") and offers Try again, which runs only what is still
 * unsaved; the sections that saved stay saved. When every failed section only refused its own values (a field to
 * correct), the bar says so instead ("Check the highlighted fields") and its button stays Save.
 *
 * `secondary` adds a second way to save beside Save, which saves the same way and then runs its own step
 * ("Save as draft" next to "Save and show"). On a phone Discard then moves into the bar's "⋯" menu. With
 * `emphasis: "primary"` the second way is the dark main button and Save the quiet one beside it.
 *
 * Place it last in the page's body: it stays in view at the foot of the content column at every width (a
 * floating strip on a wide screen, the phone's pinned bar above the home indicator).
 */
export function SaveBar({
  saveLabel,
  discardLabel,
  secondary,
}: {
  /** The save button's words, when "Save" is not the clearest ("Save and publish"). */
  saveLabel?: string;
  discardLabel?: string;
  secondary?: SaveBarSecondary;
}) {
  const t = useT();
  const scope = useSaveScope();
  const phone = useMediaQuery(PHONE_QUERY, false, { getInitialValueInEffect: false });
  const [stepRunning, setStepRunning] = useState(false);
  const failed = scope.failed.length;
  if (!scope.dirty && !scope.saving && !stepRunning && failed === 0) return null;

  const busy = scope.saving || stepRunning;
  // A section that refused its own values has something to fix, not something to retry: the bar says what to
  // do ("Check the highlighted fields", the section keeps its own sentence about which) and its button stays Save.
  const fixFirst = failed > 0 && scope.failed.every((section) => section.invalid);
  const summary = busy
    ? t("shared.save.saving")
    : fixFirst
      ? t("shared.save.invalid")
      : failed > 0
        ? t("shared.save.failed", { count: failed })
        : t("shared.save.changes", { count: scope.changeCount });

  const discard = () => {
    const count = scope.changeCount;
    if (count < DISCARD_ASKS_FROM) {
      scope.discard();
      return;
    }
    openConfirm({
      title: t("shared.save.discardTitle", { count }),
      labels: { confirm: t("shared.save.discardConfirm"), cancel: t("common.cancel") },
      // The one red in the flow: the button that throws the changes away.
      confirmProps: { color: "red" },
      onConfirm: scope.discard,
    });
  };

  const saveThen = async (step: SaveBarSecondary) => {
    const outcome = await scope.save();
    if (!outcome.ok) return;
    setStepRunning(true);
    try {
      await step.onSave(outcome);
    } catch (error) {
      notifications.show({ color: "red", message: getErrorMessage(error) });
    } finally {
      setStepRunning(false);
    }
  };

  const discardAction = {
    label: discardLabel ?? t("shared.save.discard"),
    onClick: discard,
    disabled: busy,
  };
  // Three buttons do not fit a phone's row: with a second save, Discard waits in the "⋯" menu.
  const discardInMenu = Boolean(secondary) && phone;
  // Held back, but able to say why when pressed.
  const held = Boolean(secondary?.disabled && secondary.onBlocked) && !busy;

  const saveAction = {
    label: failed > 0 && !fixFirst ? t("common.retry") : (saveLabel ?? t("shared.save.save")),
    onClick: () => void scope.save(),
    loading: scope.saving && !stepRunning,
    disabled: busy,
  };
  const stepAction = secondary
    ? {
        label: secondary.label,
        onClick: held ? secondary.onBlocked : () => void saveThen(secondary),
        loading: stepRunning,
        disabled: busy || (Boolean(secondary.disabled) && !held),
        held,
      }
    : undefined;
  const stepLeads = Boolean(stepAction) && secondary?.emphasis === "primary";

  return (
    <StickyActionBar
      pinned
      role="region"
      aria-label={t("shared.save.bar")}
      data-save-bar={failed > 0 ? "failed" : busy ? "saving" : "dirty"}
      summary={
        <>
          <span role="status" aria-live="polite">
            {summary}
          </span>
          {secondary?.disabled && secondary.hint ? (
            held ? (
              <button type="button" className={s.hint} data-save-hint onClick={secondary.onBlocked}>
                {secondary.hint}
              </button>
            ) : (
              <span className={s.hint} data-save-hint>
                {secondary.hint}
              </span>
            )
          ) : null}
        </>
      }
      secondary={discardInMenu ? undefined : discardAction}
      more={discardInMenu ? [discardAction] : undefined}
      alternate={stepLeads ? saveAction : stepAction}
      primary={stepLeads && stepAction ? stepAction : saveAction}
    />
  );
}
