import { callerHolds } from "@/auth/callerGrants";
import type { Permission } from "@/auth/rbac";
import { valueWord } from "@/crud/fieldLabels";
import { resourceLabels } from "@/crud/labels";
import { t } from "@/lib/i18n/core";
import { midSentence } from "@/lib/words";
import type { ActionRole, AnyResourceDescriptor, RecordAction } from "./types";

type Row = Record<string, unknown>;

/** The record's lifecycle state, when the resource declares a lifecycle. */
export function lifecycleStateOf(
  d: Pick<AnyResourceDescriptor, "lifecycle">,
  row: Row,
): string | undefined {
  const field = d.lifecycle?.field;
  if (!field) return undefined;
  const v = row[field];
  return typeof v === "string" && v !== "" ? v : undefined;
}

/** What a move is to the record; an action that names no role is a neutral one. */
export function roleOf<T>(a: RecordAction<T>): ActionRole {
  return a.role ?? "neutral";
}

/**
 * Whether the caller may make a move: it names no `permission`, or the caller holds it. A move the caller may not
 * make is out of sight everywhere (the record's buttons, a list row, the selection bar), never shown disabled.
 */
export function permitted(move: { permission?: Permission }): boolean {
  return !move.permission || callerHolds(move.permission);
}

/**
 * The actions a list row may offer as its next move: the forward ones not kept off the list (`inList: false`),
 * and a neutral one the resource puts on it (`inList: true`). A danger move is never a row's next move.
 */
export function listActions<T>(actions: readonly RecordAction<T>[] | undefined): RecordAction<T>[] {
  return (actions ?? []).filter((a) => {
    if (!permitted(a)) return false;
    const role = roleOf(a);
    if (role === "danger" || a.inList === false) return false;
    return role === "forward" || a.inList === true;
  });
}

/** Whether a record draws its lifecycle as a road: its states are a sequence (`lifecycle.sequence`) of two or more. */
export function drawsRoad(d: AnyResourceDescriptor): boolean {
  const lc = d.lifecycle;
  return Boolean(lc?.sequence) && (lc?.states?.length ?? 0) >= 2;
}

/** One action as the record stands: open, or in sight with why it is not. */

export interface ActionOffer {
  action: RecordAction<Row>;
  /** Present when it cannot run yet: what it waits for, in a sentence. */
  why?: string;
  /** The state that opens it, when it waits for one the record has not reached. */
  opensAt?: string;
  /** Its `when` rules it out for this record (`whyNot` says why). */
  ruledOut?: boolean;
}

/**
 * The actions a record shows in the state it is in.
 *
 * Open: its `from` names the state (or it names none) and its `when` holds.
 * In sight but not open, with the reason:
 * - one the record has not reached yet — its `from` lies ahead in the
 *   lifecycle's order — says which state opens it;
 * - one whose `when` fails says its `whyNot`, when it has one.
 * Out of sight: one the record has moved past, every action of a finished
 * record, a failed `when` with nothing to say (another route was taken), and
 * one the caller may not make (`permission`).
 *
 * Offering one is not permission: the service still decides when it runs,
 * and says so when it refuses.
 */
export function actionOffers(d: AnyResourceDescriptor, row: Row): ActionOffer[] {
  const state = lifecycleStateOf(d, row);
  const order = d.lifecycle?.states ?? [];
  const terminal = new Set(d.lifecycle?.terminal ?? []);
  const offers: ActionOffer[] = [];
  for (const action of d.actions ?? []) {
    if (!permitted(action)) continue;
    let why: string | undefined;
    let opensAt: string | undefined;
    let ruledOut: boolean | undefined;
    if (action.from && (state === undefined || !action.from.includes(state))) {
      const at = state === undefined ? -1 : order.indexOf(state);
      if (at < 0 || terminal.has(state as string)) continue;
      const next = action.from
        .filter((s) => order.indexOf(s) > at && !terminal.has(s))
        .sort((a, b) => order.indexOf(a) - order.indexOf(b))[0];
      if (!next) continue;
      opensAt = next;
      why = t("actions.run.opensOnce", {
        noun: midSentence(resourceLabels(d).singular),
        state: valueWord(d, d.lifecycle?.field, next).toLowerCase(),
      });
    }
    if (action.when) {
      let holds: boolean;
      try {
        holds = action.when(row);
      } catch {
        // A condition that cannot be read for this row offers nothing, rather
        // than an action the row may not be in a state for.
        continue;
      }
      if (!holds) {
        let said: string | undefined;
        try {
          said = typeof action.whyNot === "function" ? action.whyNot(row) : action.whyNot;
        } catch {
          said = undefined;
        }
        if (!said) continue;
        why = said;
        opensAt = undefined;
        ruledOut = true;
      }
    }
    offers.push({ action, why, opensAt, ruledOut });
  }
  return offers;
}

/** The actions that can run now (`actionOffers` without the ones waiting). */
export function availableActions(d: AnyResourceDescriptor, row: Row): RecordAction<Row>[] {
  return actionOffers(d, row)
    .filter((o) => !o.why)
    .map((o) => o.action);
}
