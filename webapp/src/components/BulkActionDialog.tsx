import { Button, Modal } from "@mantine/core";
import {
  IconAlertTriangle,
  IconArrowRight,
  IconCircleCheck,
  IconCircleX,
} from "@tabler/icons-react";
import { useEffect, useMemo, useState } from "react";
import { ReasonField } from "@/components/verb/ReasonField";
import {
  missingFields,
  useTouched,
  VerbInput,
  type VerbValues,
} from "@/components/verb/VerbFields";
import {
  bulkConfirm,
  bulkDefaults,
  bulkFields,
  bulkHint,
  bulkProblems,
  outcomeSaid,
  splitRows,
} from "@/crud/bulkActions";
import { resourceLabels } from "@/crud/labels";
import type { BulkAction, BulkOutcome, BulkScope } from "@/crud/types";
import { useBulkRun } from "@/crud/useBulkRun";
import { getErrorMessage } from "@/lib/api/client";
import { useT } from "@/lib/i18n";
import { ActionBrief } from "./ActionBrief";
import s from "./recordActions.module.css";

type Row = Record<string, unknown>;

/** A selected row: the record as the service sent it, and the name the list gives it. */
export interface BulkRow {
  id: string;
  name: string;
  raw: Row;
}

/**
 * The dialog a bulk move asks in: how many of the selected rows it reaches (and how many it leaves out), what it
 * will do, the facts and reason it needs, and a button named for the move. It runs the rows in turn and says how it
 * went in place: how many were done, and the service's own words for each row it refused, with the dialog left
 * open to read them. The same shape as a record's own action dialog (`RecordActions`).
 */
export function BulkActionDialog({
  descriptor,
  action,
  rows,
  onClose,
  onDone,
}: {
  /** The list the move runs on: a resource's descriptor, or a screen's own `BulkScope`. */
  descriptor: BulkScope;
  /** The move being asked about; null keeps the dialog closed. */
  action: BulkAction<Row> | null;
  rows: readonly BulkRow[];
  onClose: () => void;
  /** After a run that did something: the list clears its selection. */
  onDone: (outcome: BulkOutcome) => void;
}) {
  const tr = useT();
  const run = useBulkRun(descriptor);
  const [reason, setReason] = useState("");
  const [values, setValues] = useState<VerbValues>({});
  const [outcome, setOutcome] = useState<BulkOutcome | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const touched = useTouched();
  const [progress, setProgress] = useState<{ done: number; of: number } | null>(null);

  const raws = useMemo(() => rows.map((r) => r.raw), [rows]);
  const split = useMemo(
    () => (action ? splitRows(descriptor, action, raws) : { apply: [], skipped: 0 }),
    [descriptor, action, raws],
  );
  // Opening afresh starts from the move's own defaults.
  const actionId = action?.id;
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset once per move that opens
  useEffect(() => {
    if (!action) return;
    setReason("");
    setValues(bulkDefaults(action, split.apply));
    touched.reset();
    setOutcome(null);
    setRefusal(null);
    setProgress(null);
  }, [actionId]);

  const fields = action ? bulkFields(action) : undefined;
  const missing = fields ? missingFields([...fields], values) : [];
  const problems = action ? bulkProblems(action, values, split.apply) : undefined;
  const problem = problems?.line;
  const hint = action ? bulkHint(action, values, split.apply) : undefined;
  const said = action ? bulkConfirm(action, split.apply) : undefined;
  const Aside = action?.aside;
  const danger = action?.role === "danger";
  const nothing = split.apply.length === 0;
  const blocked =
    nothing ||
    (action?.reason === "required" && !reason.trim()) ||
    missing.length > 0 ||
    !!problems?.blocked;
  const noun = resourceLabels(descriptor).plural;
  const busy = run.isPending;

  const submit = async () => {
    if (!action) return;
    setRefusal(null);
    try {
      const result = await run.mutateAsync({
        action,
        rows: split.apply,
        skipped: split.skipped,
        input: { reason: reason.trim() || undefined, values },
        onProgress: (done, of) => setProgress({ done, of }),
      });
      setOutcome(result);
      if (result.done > 0) onDone(result);
    } catch (err) {
      setRefusal(getErrorMessage(err, tr("actions.run.failed")));
    }
  };

  const finished = outcome !== null;
  const tone = finished ? (outcome.failed.length ? "bad" : "good") : danger ? "bad" : "calm";

  return (
    <Modal
      opened={action !== null}
      onClose={busy ? () => {} : onClose}
      withCloseButton={false}
      centered
      radius="lg"
      padding={0}
      size={480}
      aria-label={action?.label}
    >
      {action ? (
        <div className={s.dialog}>
          <header className={s.head}>
            <span className={s.headMark} data-tone={tone} aria-hidden>
              {finished && !outcome.failed.length ? (
                <IconCircleCheck size={18} />
              ) : finished ? (
                <IconCircleX size={18} />
              ) : danger ? (
                <IconAlertTriangle size={18} />
              ) : (
                <IconArrowRight size={18} />
              )}
            </span>
            <div className={s.headText}>
              <h2 className={s.title}>{action.label}</h2>
              <div className={s.subtitle}>
                {tr("actions.selection.count", { count: rows.length })} · {noun}
              </div>
            </div>
          </header>

          <div className={s.body}>
            {finished ? (
              <>
                <div className={s.callout} data-tone={tone} role="status">
                  {outcome.failed.length ? (
                    <IconCircleX size={17} />
                  ) : (
                    <IconCircleCheck size={17} />
                  )}
                  <div>
                    <b>{outcome.failed.length ? tr("actions.run.notDone") : tr("common.done")}</b>
                    <p>{outcomeSaid(action, outcome)}</p>
                  </div>
                </div>
                {outcome.failed.length ? (
                  <div>
                    <p className={s.problem} style={{ color: "var(--bb-text)" }}>
                      {tr("actions.bulk.refusedFor")}
                    </p>
                    <ul data-bulk-failures style={{ margin: "6px 0 0", paddingLeft: 18 }}>
                      {outcome.failed.map((f) => (
                        <li key={f.id} style={{ fontSize: 13 }}>
                          <b>{rows.find((r) => r.id === f.id)?.name ?? f.id}</b>: {f.said}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </>
            ) : (
              <>
                <p style={{ margin: 0, fontSize: 13, color: "var(--bb-text)" }} data-bulk-reach>
                  {nothing
                    ? tr("actions.bulk.none")
                    : tr("actions.bulk.reaches", { count: split.apply.length, total: rows.length })}
                  {split.skipped > 0 && !nothing ? (
                    <>
                      {" "}
                      <span style={{ color: "var(--bb-muted)" }}>
                        {tr("actions.bulk.skipNote", { count: split.skipped })}
                      </span>
                    </>
                  ) : null}
                </p>
                <ActionBrief consequence={said} danger={danger} />
                {refusal ? (
                  <div className={s.callout} data-tone="bad" role="status">
                    <IconCircleX size={17} />
                    <div>
                      <b>{tr("actions.run.notDone")}</b>
                      <p>{refusal}</p>
                    </div>
                  </div>
                ) : null}
                {fields?.map((f) => (
                  <VerbInput
                    key={f.key}
                    field={f}
                    value={values[f.key]}
                    error={touched.has(f.key) ? problems?.fields[f.key] : undefined}
                    onBlur={() => touched.touch(f.key)}
                    onChange={(v) => {
                      touched.touch(f.key);
                      setValues((cur) => ({ ...cur, [f.key]: v }));
                    }}
                  />
                ))}
                {action.reason ? (
                  <ReasonField
                    id="bulk-action-reason"
                    value={reason}
                    onChange={setReason}
                    required={action.reason === "required"}
                    presets={action.reasons}
                  />
                ) : null}
                {hint ? (
                  <p className={s.hint} data-verb-hint>
                    {hint}
                  </p>
                ) : null}
                {Aside ? <Aside values={values} rows={split.apply} /> : null}
                {problem ? <p className={s.problem}>{problem}</p> : null}
                {busy && progress ? (
                  <p style={{ margin: 0, fontSize: 12.5, color: "var(--bb-muted)" }} role="status">
                    {tr("actions.bulk.progress", { done: progress.done, total: progress.of })}
                  </p>
                ) : null}
              </>
            )}
          </div>

          <footer className={s.foot}>
            {finished ? (
              <Button h={36} variant="default" ml="auto" onClick={onClose}>
                {tr("common.close")}
              </Button>
            ) : (
              <>
                <Button variant="default" h={36} disabled={busy} onClick={onClose}>
                  {danger ? tr("actions.run.keep") : tr("common.cancel")}
                </Button>
                <Button
                  h={36}
                  color={danger ? "red" : undefined}
                  disabled={blocked}
                  loading={busy}
                  onClick={() => void submit()}
                >
                  {refusal ? tr("common.retry") : action.label}
                </Button>
              </>
            )}
          </footer>
        </div>
      ) : null}
    </Modal>
  );
}
