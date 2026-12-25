import { Button, Checkbox, Modal, NumberInput, Select } from "@mantine/core";
import { IconArrowsUpDown, IconCircleCheck, IconCircleX } from "@tabler/icons-react";
import { useEffect, useMemo, useState } from "react";
import { getErrorMessage } from "@/lib/api/client";
import { useT } from "@/lib/i18n";
import s from "../recordActions.module.css";
import { ReasonField } from "../verb/ReasonField";
import {
  ADJUST_MODES,
  type AdjustChange,
  type AdjustField,
  type AdjustMode,
  type Adjustment,
  type AdjustRefusal,
  type AdjustTarget,
  adjustmentReady,
  BulkRefusedError,
  changesOf,
  isPercent,
  planAdjust,
} from "./adjust";
import a from "./adjust.module.css";

export interface BulkAdjustDialogProps {
  opened: boolean;
  onClose: () => void;
  title: string;
  /** Under the title: how many were selected, and of what. */
  subtitle?: string;
  fields: readonly AdjustField[];
  targets: readonly AdjustTarget[];
  /** The current figures are still being read: the dialog says so and waits. */
  loading?: boolean;
  /** A line the screen has to say before anything is chosen (what was left out, and why). */
  notice?: string;
  /** Preset reasons offered under the reason box, when a changed field asks for a reason. */
  reasons?: readonly string[];
  /**
   * Saves the changes together, as one call, and rejects with `BulkRefusedError` when the service refused rows (none
   * is then saved) or with any other error for the rest.
   */
  onSubmit: (changes: AdjustChange[], reason?: string) => Promise<void>;
  /** After a save: the screen clears its selection and reads again. */
  onDone: (changed: number) => void;
}

type Chosen = Record<string, Adjustment | undefined>;

/**
 * What a person typed into an amount box: a number, or the half-typed text a number cannot say yet ("-"). The box
 * keeps it as typed, so a refused sign stays in view instead of being dropped.
 */
type Typed = number | string;

/** Whether what was typed is a minus: an amount is never negative (the mode says which way it moves). */
const isMinus = (typed: Typed | undefined): boolean =>
  typeof typed === "number" ? typed < 0 : typeof typed === "string" && typed.trim().startsWith("-");

const modesOf = (field: AdjustField): readonly AdjustMode[] => field.modes ?? ADJUST_MODES;

/**
 * Changes one or more figures across a selection: for each field a person says how (set to, raise or lower by an
 * amount or a percent) and by how much, sees every row's figure before and after, can leave rows out, and saves them
 * all in one go. When the service refuses a row, nothing is saved and the refused rows say why in place. It knows
 * nothing about what the figures mean: the screen hands it the targets, the fields' limits and the call that saves.
 */
export function BulkAdjustDialog({
  opened,
  onClose,
  title,
  subtitle,
  fields,
  targets,
  loading,
  notice,
  reasons,
  onSubmit,
  onDone,
}: BulkAdjustDialogProps) {
  const tr = useT();
  const words = (key: string, vars?: Record<string, string | number>) =>
    tr(key as Parameters<typeof tr>[0], vars as never);
  const [on, setOn] = useState<Record<string, boolean>>({});
  const [chosen, setChosen] = useState<Chosen>({});
  const [typed, setTyped] = useState<Record<string, Typed | undefined>>({});
  const [out, setOut] = useState<ReadonlySet<string>>(new Set());
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<readonly AdjustRefusal[] | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [changed, setChanged] = useState<number | null>(null);

  // Opening afresh starts clean.
  useEffect(() => {
    if (!opened) return;
    setOn({});
    setChosen({});
    setTyped({});
    setOut(new Set());
    setReason("");
    setBusy(false);
    setRefused(null);
    setFailure(null);
    setChanged(null);
  }, [opened]);

  // A field switched on whose amount is a minus is invalid: it is left out of the preview and holds Apply off.
  const invalid = useMemo(
    () =>
      new Set(
        fields
          .filter((f) => !f.unavailable && on[f.key] && isMinus(typed[f.key]))
          .map((f) => f.key),
      ),
    [fields, on, typed],
  );
  const active = useMemo(
    () =>
      Object.fromEntries(
        fields.map((f) => [f.key, on[f.key] && !invalid.has(f.key) ? chosen[f.key] : undefined]),
      ),
    [fields, on, chosen, invalid],
  );
  const plan = useMemo(() => planAdjust(targets, fields, active), [targets, fields, active]);
  const included = useMemo(
    () => new Set(targets.filter((t) => !out.has(t.id)).map((t) => t.id)),
    [targets, out],
  );
  const changes = useMemo(() => changesOf(plan, included), [plan, included]);
  const touched = fields.filter((f) => !f.unavailable && adjustmentReady(active[f.key]));
  const needsReason = changes.some((c) => touched.some((f) => f.needsReason && f.key in c.values));
  const refusedBy = useMemo(() => {
    const byId = new Map<string, AdjustRefusal[]>();
    for (const r of refused ?? []) byId.set(r.id, [...(byId.get(r.id) ?? []), r]);
    return byId;
  }, [refused]);
  const labelOf = (key?: string) => fields.find((f) => f.key === key)?.label;
  const noFigure = words("shared.adjust.noFigure");
  const blocked =
    busy ||
    loading === true ||
    invalid.size > 0 ||
    changes.length === 0 ||
    (needsReason && !reason.trim());

  const toggleField = (f: AdjustField, value: boolean) => {
    setOn((cur) => ({ ...cur, [f.key]: value }));
    setChosen((cur) =>
      cur[f.key] ? cur : { ...cur, [f.key]: { mode: modesOf(f)[0] ?? "set", value: null } },
    );
  };
  const setMode = (f: AdjustField, mode: AdjustMode) =>
    setChosen((cur) => ({ ...cur, [f.key]: { value: null, ...cur[f.key], mode } }));
  const setValue = (f: AdjustField, next: Typed) => {
    const value = typeof next === "number" && Number.isFinite(next) ? next : null;
    setTyped((cur) => ({ ...cur, [f.key]: next }));
    setChosen((cur) => ({
      ...cur,
      [f.key]: { mode: modesOf(f)[0] ?? "set", ...cur[f.key], value },
    }));
  };
  const toggleTarget = (id: string, value: boolean) =>
    setOut((cur) => {
      const next = new Set(cur);
      if (value) next.delete(id);
      else next.add(id);
      return next;
    });

  const submit = async () => {
    setBusy(true);
    setRefused(null);
    setFailure(null);
    try {
      await onSubmit(changes, needsReason ? reason.trim() : undefined);
      setChanged(changes.length);
      onDone(changes.length);
    } catch (err) {
      if (err instanceof BulkRefusedError) setRefused(err.rows);
      else setFailure(getErrorMessage(err, tr("actions.run.failed")));
    } finally {
      setBusy(false);
    }
  };

  const grouped = plan.reduce<{ group?: string; rows: typeof plan }[]>((acc, row) => {
    const last = acc[acc.length - 1];
    if (last && last.group === row.target.group) last.rows.push(row);
    else acc.push({ group: row.target.group, rows: [row] });
    return acc;
  }, []);
  const anyChosen = touched.length > 0;

  return (
    <Modal
      opened={opened}
      onClose={busy ? () => {} : onClose}
      withCloseButton={false}
      centered
      radius="lg"
      padding={0}
      size={560}
      aria-label={title}
    >
      <div className={s.dialog} data-bulk-adjust>
        <header className={s.head}>
          <span
            className={s.headMark}
            data-tone={changed !== null ? "good" : refused || failure ? "bad" : "calm"}
            aria-hidden
          >
            {changed !== null ? (
              <IconCircleCheck size={18} />
            ) : refused || failure ? (
              <IconCircleX size={18} />
            ) : (
              <IconArrowsUpDown size={18} />
            )}
          </span>
          <div className={s.headText}>
            <h2 className={s.title}>{title}</h2>
            {subtitle ? <div className={s.subtitle}>{subtitle}</div> : null}
          </div>
        </header>

        <div className={s.body}>
          {changed !== null ? (
            <div className={s.callout} data-tone="good" role="status">
              <IconCircleCheck size={17} />
              <div>
                <b>{tr("common.done")}</b>
                <p>{words("shared.adjust.done", { count: changed })}</p>
              </div>
            </div>
          ) : loading ? (
            <p className={a.skeleton} role="status">
              {words("shared.adjust.loading")}
            </p>
          ) : targets.length === 0 ? (
            <>
              {notice ? <p className={s.hint}>{notice}</p> : null}
              <p className={a.skeleton}>{words("shared.adjust.nothing")}</p>
            </>
          ) : (
            <>
              {notice ? <p className={s.hint}>{notice}</p> : null}
              {refused || failure ? (
                <div className={s.callout} data-tone="bad" role="alert" data-bulk-refused>
                  <IconCircleX size={17} />
                  <div>
                    <b>{words("shared.adjust.notSaved")}</b>
                    <p>
                      {refused
                        ? words("shared.adjust.refusedLead", {
                            count: new Set(refused.map((r) => r.id)).size,
                          })
                        : failure}
                    </p>
                  </div>
                </div>
              ) : null}

              {fields.map((f) => {
                const current = chosen[f.key];
                const mode = current?.mode ?? modesOf(f)[0] ?? "set";
                const percent = isPercent(mode);
                return (
                  <div key={f.key} className={a.field} data-adjust-field={f.key}>
                    {f.unavailable ? (
                      <>
                        <b style={{ fontSize: 13, color: "var(--bb-ink)" }}>{f.label}</b>
                        <p className={a.fieldOff}>{f.unavailable}</p>
                      </>
                    ) : (
                      <Checkbox
                        label={words("shared.adjust.change", { field: f.label })}
                        checked={!!on[f.key]}
                        onChange={(e) => toggleField(f, e.currentTarget.checked)}
                        disabled={busy}
                      />
                    )}
                    {on[f.key] && !f.unavailable ? (
                      <div className={a.controls}>
                        <Select
                          aria-label={`${f.label}: ${words("shared.adjust.how")}`}
                          data={modesOf(f).map((m) => ({
                            value: m,
                            label: words(`shared.adjust.mode.${m}`),
                          }))}
                          value={mode}
                          allowDeselect={false}
                          comboboxProps={{ withinPortal: true }}
                          onChange={(v) => v && setMode(f, v as AdjustMode)}
                          disabled={busy}
                        />
                        <NumberInput
                          aria-label={`${f.label}: ${percent ? words("shared.adjust.percent") : words("shared.adjust.value")}`}
                          thousandSeparator="."
                          decimalSeparator=","
                          prefix={percent ? undefined : f.prefix}
                          suffix={percent ? " %" : undefined}
                          allowNegative
                          error={
                            invalid.has(f.key)
                              ? words("shared.adjust.negative", { field: f.label })
                              : undefined
                          }
                          allowDecimal={percent || (f.decimals ?? 0) > 0}
                          decimalScale={percent ? 2 : (f.decimals ?? 0)}
                          hideControls
                          value={typed[f.key] ?? current?.value ?? ""}
                          onChange={(v) => setValue(f, v)}
                          disabled={busy}
                        />
                      </div>
                    ) : null}
                  </div>
                );
              })}

              {needsReason ? (
                <ReasonField
                  id="bulk-adjust-reason"
                  value={reason}
                  onChange={setReason}
                  required
                  presets={reasons}
                />
              ) : null}

              <div>
                <p className={a.previewHead}>
                  {words("shared.adjust.preview")}
                  {anyChosen ? (
                    <span data-adjust-count>
                      {words("shared.adjust.willChange", { count: changes.length })}
                    </span>
                  ) : null}
                </p>
                {anyChosen ? null : (
                  <p className={s.hint} style={{ marginTop: 4 }}>
                    {words("shared.adjust.previewEmpty")}
                  </p>
                )}
              </div>
              <ul className={a.list} data-adjust-preview>
                {grouped.map((g) => [
                  g.group ? (
                    <li key={`g:${g.group}:${g.rows[0]?.target.id}`} className={a.group}>
                      {g.group}
                    </li>
                  ) : null,
                  ...g.rows.map((row) => {
                    const refusals = refusedBy.get(row.target.id);
                    const off = !included.has(row.target.id);
                    return (
                      <li
                        key={row.target.id}
                        className={a.row}
                        data-adjust-row={row.target.id}
                        data-off={off || undefined}
                      >
                        <Checkbox
                          mt={2}
                          aria-label={words("shared.adjust.include", { name: row.target.title })}
                          checked={!off}
                          onChange={(e) => toggleTarget(row.target.id, e.currentTarget.checked)}
                          disabled={busy}
                        />
                        <div className={a.rowText}>
                          <span className={a.rowTitle}>{row.target.title}</span>
                          {row.target.detail && row.target.detail !== row.target.title ? (
                            <span className={a.rowDetail}>{row.target.detail}</span>
                          ) : null}
                          {row.cells.map((cell) => {
                            const f = fields.find((x) => x.key === cell.key);
                            if (!f) return null;
                            const say = (n: number | null) => (n === null ? noFigure : f.format(n));
                            if (cell.locked)
                              return (
                                <span key={cell.key} className={a.cell} data-adjust-cell={cell.key}>
                                  <span className={a.cellLabel}>{f.label}</span>
                                  <span className={a.before}>{cell.locked}</span>
                                </span>
                              );
                            return (
                              <span key={cell.key} className={a.cell} data-adjust-cell={cell.key}>
                                <span className={a.cellLabel}>{f.label}</span>
                                <span className={a.before}>{say(cell.before)}</span>
                                <span aria-hidden>→</span>
                                <span className={a.after} data-same={!cell.changed || undefined}>
                                  {cell.after === null
                                    ? noFigure
                                    : cell.changed
                                      ? f.format(cell.after)
                                      : words("shared.adjust.unchanged")}
                                </span>
                                {cell.limited ? (
                                  <span className={a.note}>{words("shared.adjust.limited")}</span>
                                ) : null}
                              </span>
                            );
                          })}
                          {refusals?.map((r) => (
                            <p key={`${r.id}:${r.field ?? ""}`} className={a.refused} role="alert">
                              {labelOf(r.field) ? `${labelOf(r.field)}: ` : ""}
                              {r.said}
                            </p>
                          ))}
                        </div>
                      </li>
                    );
                  }),
                ])}
              </ul>
              <p className={s.hint}>{words("shared.adjust.allOrNothing")}</p>
            </>
          )}
        </div>

        <footer className={s.foot}>
          {changed !== null ? (
            <Button h={36} variant="default" ml="auto" onClick={onClose}>
              {tr("common.close")}
            </Button>
          ) : (
            <>
              <Button variant="default" h={36} disabled={busy} onClick={onClose}>
                {tr("common.cancel")}
              </Button>
              <Button h={36} disabled={blocked} loading={busy} onClick={() => void submit()}>
                {refused || failure
                  ? tr("common.retry")
                  : changes.length > 0
                    ? words("shared.adjust.applyCount", { count: changes.length })
                    : words("shared.adjust.apply")}
              </Button>
            </>
          )}
        </footer>
      </div>
    </Modal>
  );
}
