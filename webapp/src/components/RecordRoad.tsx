import { IconCheck, IconChevronDown, IconLock } from "@tabler/icons-react";
import { useMemo, useState } from "react";
import { ReferenceValue } from "@/components/form/molecules/ReferenceValue";
import { valueWord } from "@/crud/fieldLabels";
import { useResourceList } from "@/crud/hooks";
import { actionOffers, drawsRoad, lifecycleStateOf } from "@/crud/recordActions";
import { getResource } from "@/crud/registry";
import { relationTargetOf } from "@/crud/relations";
import type { AnyResourceDescriptor } from "@/crud/types";
import { useT } from "@/lib/i18n";
import s from "./recordRoad.module.css";
import { toneOf } from "./theme/tone";

type Row = Record<string, unknown>;

/** The key a record carries to the approval deciding it. */
const APPROVAL_KEY = "approval_request_id";

/**
 * The road from where a record stands to where it ends: the states in order,
 * the ones behind it ticked, the one it is in ringed with who it waits on, and
 * at each later state the moves that open there, locked. An action ruled out
 * for this record (its `whyNot`) is said once under the road, so "why can't
 * I?" is answered before anyone looks for the button.
 *
 * Drawn only for states that are a sequence (`lifecycle.sequence`): states
 * that are conditions (active, inactive, suspended) are no road, and the status
 * pill says them. A road that has ended folds to one line, opened on a tap.
 *
 * Read from the resource's own lifecycle and actions; nothing is decided here.
 */
export function RecordRoad({
  descriptor,
  values,
}: {
  descriptor: AnyResourceDescriptor;
  values: Row;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const lc = descriptor.lifecycle;
  const offers = useMemo(() => actionOffers(descriptor, values), [descriptor, values]);
  const ruled = offers.filter((o) => o.ruledOut && o.why);
  const current = lifecycleStateOf(descriptor, values);
  const terminal = new Set(lc?.terminal ?? []);
  // The main line leaves out the side-exits (refused, cancelled) unless the
  // record ended on one.
  const line = (lc?.states ?? []).filter((st) => !terminal.has(st) || st === current);
  const at = current ? line.indexOf(current) : -1;
  // Drawn when something lies ahead on it (a move that opens later) or the
  // record is already under way; a record at its start with nothing waiting
  // has no road worth reading (an active permanent contract).
  const hasRoad =
    drawsRoad(descriptor) &&
    line.length >= 2 &&
    at >= 0 &&
    (at > 0 || offers.some((o) => o.opensAt !== undefined));
  if (!hasRoad && ruled.length === 0) return null;

  const word = (st: string) => valueWord(descriptor, lc?.field, st);
  const ended = current !== undefined && terminal.has(current);
  // A road that reached its end well (completed, delivered) is finished, not
  // stopped: only an end whose word reads as a failure (cancelled, refused) is
  // drawn as one.
  const stopped = ended && toneOf(current) === "bad";
  const last = line.length - 1;
  // An ended road has nothing ahead: one line says how it ended, and the steps open on a tap.
  const folded = ended && at === last && !open;

  return (
    <section className={s.wrap} aria-label={t("record.road.title")}>
      {hasRoad ? (
        <div className={s.road}>
          <div className={s.head}>
            <b>
              {at !== last
                ? t("record.road.title")
                : stopped
                  ? t("record.road.stopped", { state: word(line[last] as string) })
                  : t("record.road.finished", { state: word(line[last] as string) })}
            </b>
            <span>
              {at === last && !stopped
                ? t("record.road.allDone", { done: last, count: last })
                : t("record.road.stepsDone", { done: at, count: last })}
            </span>
            {ended && at === last ? (
              <button
                type="button"
                className={s.toggle}
                aria-expanded={open}
                onClick={() => setOpen((o) => !o)}
              >
                {open ? t("record.road.hideSteps") : t("record.road.showSteps")}
                <IconChevronDown size={14} aria-hidden data-open={open || undefined} />
              </button>
            ) : null}
          </div>
          {folded ? null : (
            <ol className={s.steps} style={{ ["--n" as string]: line.length }}>
              <span className={s.fill} style={{ ["--done" as string]: at / last }} aria-hidden />
              {line.map((st, i) => {
                const state =
                  i < at
                    ? "done"
                    : i === at
                      ? stopped
                        ? "ended"
                        : ended
                          ? "done"
                          : "now"
                      : "later";
                const opening = offers.filter((o) => o.opensAt === st);
                return (
                  <li key={st} className={s.step} data-state={state}>
                    <span className={s.dot} aria-hidden>
                      {state === "done" ? <IconCheck size={12} stroke={3} /> : null}
                    </span>
                    <span className={s.name}>{word(st)}</span>
                    {state === "now" ? <Waiting values={values} /> : null}
                    {state === "ended" ? (
                      <span className={s.note}>{t("record.road.endedHere")}</span>
                    ) : null}
                    {opening.map((o) => (
                      <span key={o.action.id} className={s.lock} title={o.why}>
                        <IconLock size={12} aria-hidden />
                        {o.action.label}
                        <span className={s.hidden}> {t("record.road.opensHere")}</span>
                      </span>
                    ))}
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      ) : null}
      {ruled.map((o) => (
        <div key={o.action.id} className={s.ruled}>
          <IconLock size={15} aria-hidden />
          <div>
            <b>{o.action.label}</b>
            <span>{o.why}</span>
          </div>
        </div>
      ))}
    </section>
  );
}

/**
 * Who the record is waiting on, read from the approval deciding it: the first
 * open step's approver. Says nothing when no approval is open, rather than
 * guessing at a person.
 */
function Waiting({ values }: { values: Row }) {
  const t = useT();
  const requestId =
    typeof values[APPROVAL_KEY] === "string" ? (values[APPROVAL_KEY] as string) : "";
  const stepD = getResource("approval-step");
  const filters = useMemo(() => [{ field: "request_id", op: "eq", value: requestId }], [requestId]);
  // No approval, no read: the hook reads only when handed a resource.
  const steps = useResourceList(requestId ? stepD : null, {
    page: 1,
    pageSize: 20,
    filters,
    sort: [{ field: "step_no", dir: "asc" }],
    allFields: true,
  });
  if (!stepD || !requestId) return null;
  const open = ((steps.data?.data ?? []) as Row[]).find((r) => r.status === "pending");
  if (!open || typeof open.assigned_to !== "string" || !open.assigned_to) return null;
  return (
    <span className={s.note}>
      {t("record.road.waitingOn")}{" "}
      <b>
        <ReferenceValue
          variant="inline"
          resource={relationTargetOf(stepD, "assigned_to") ?? "employee"}
          id={open.assigned_to}
        />
      </b>
    </span>
  );
}
