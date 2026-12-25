import { ActionIcon, Button, Menu, Modal, TextInput, Tooltip } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import {
  IconAlertTriangle,
  IconArrowRight,
  IconCheck,
  IconCircleCheck,
  IconCircleX,
  IconDots,
  IconX,
} from "@tabler/icons-react";
import { useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { ReasonField } from "@/components/verb/ReasonField";
import {
  bodyOf,
  missingFields,
  useTouched,
  useVerbFieldErrors,
  VerbInput,
  type VerbValues,
} from "@/components/verb/VerbFields";
import { actionLook } from "@/crud/actionLook";
import { actionDefaults, actionFields, actionHint, actionProblems } from "@/crud/actionSchema";
import { idempotencyKey, refusalEndsKey, releaseIdempotencyKey } from "@/crud/idempotency";
import { resourceLabels } from "@/crud/labels";
import { listLook } from "@/crud/listLook";
import { actionOffers, listActions, roleOf } from "@/crud/recordActions";
import type { ActionFact, AnyResourceDescriptor, RecordAction } from "@/crud/types";
import { useVerbCall, type VerbCall } from "@/crud/verbCall";
import { ApiError, getErrorMessage, toApiError } from "@/lib/api/client";
import { useT } from "@/lib/i18n";
import { OfflineError } from "@/lib/offline/OfflineError";
import { useGo } from "@/paths";
import { ActionBrief } from "./ActionBrief";
import s from "./recordActions.module.css";
import { useToast } from "./toastStore";

type Row = Record<string, unknown>;

/** How the record is named in the dialog: its title, a line under it, its state. */
export interface ActionIdentity {
  name?: string;
  sub?: string;
  status?: string | null;
}

/** One move a menu offers for a row: what it is called, and the call that starts it (its dialog, when it has one). */
export interface ActionMenuItem {
  id: string;
  label: string;
  role: ReturnType<typeof roleOf>;
  start: () => void;
}

/**
 * A record's own actions, in the state it is in (`descriptor.actions`).
 *
 * Only the moves that can run now are drawn: one the state does not allow yet,
 * or whose `when` fails, is left out rather than greyed (the record's road says
 * what opens later, and why a ruled-out move cannot run). By role
 * (`RecordAction.role`): the first forward move is the one filled pill, every
 * other move an outline pill, and a danger move always asks first, red only on
 * its dialog's final button.
 *
 * Each is a call to the module's verb, a file to fetch, or a screen to open.
 * One that changes something opens a dialog first when it has something to
 * say or ask: which record it acts on, the figures the decision rests on, what
 * running it will do, the facts it needs and the reason it takes, and a button
 * named for the move. The service's answer is shown in the same dialog — what
 * was done, or the refusal in the service's words with the dialog left open to
 * try again — rather than only as a passing notice.
 */
export function RecordActions({
  descriptor,
  row,
  identity,
  compact = false,
  menu,
  slot,
}: {
  descriptor: AnyResourceDescriptor;
  row: Row;
  identity?: ActionIdentity;
  /** A list row's next step: only the first move the list may offer (`listActions`) that can run now, as a
   *  small button. */
  compact?: boolean;
  /**
   * Draw the moves a row's ⋮ menu offers instead of buttons: those that name `inMenu`, as items that start the
   * same dialog. The dialog stays mounted here when the menu closes. What it returns is drawn in place of the
   * buttons, even when there are no items, so the menu keeps its generic entries.
   */
  menu?: (items: ActionMenuItem[]) => ReactNode;
  /**
   * The part of a record drawer (`setPanelLook({ chrome: "drawer" })`) these buttons stand in. `header`: the moves
   * placed there (`place: "header"`) as icon buttons, then every move the footer does not take behind a ⋯ button.
   * `footer`: the moves placed there as outline buttons, then the lead move (the first forward one that can run)
   * filled across the rest of the row.
   */
  slot?: "header" | "footer";
}) {
  const go = useGo();
  const tr = useT();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [asking, setAsking] = useState<RecordAction<Row> | null>(null);
  const [reason, setReason] = useState("");
  const [typed, setTyped] = useState("");
  const [values, setValues] = useState<VerbValues>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<{
    kind: "done" | "refused" | "lost";
    said: string;
    /** Heads a refusal in place of "Not done", or what was done in place of its first sentence. */
    title?: string;
  } | null>(null);
  // What else an action writes travels with its own call: a one-click action
  // runs without ever opening the dialog that would set `asking`.
  const call = useVerbCall({
    touches: [descriptor.name],
    refused: tr("actions.run.notDone"),
  });
  const touched = useTouched();
  const fieldErrors = useVerbFieldErrors(
    [...(asking ? (actionFields(asking, row) ?? []) : [])],
    call.error,
    asking !== null,
  );
  const onList = compact ? new Set(listActions(descriptor.actions)) : null;
  // A move kept for a list row (`place: "list"`) is offered by nothing else.
  const open = actionOffers(descriptor, row).filter(
    (o) => !o.why && (compact || o.action.place !== "list"),
  );
  // In a drawer, the lead is the first forward move no place was asked for; the footer fills its button.
  const drawerLead = slot
    ? open.find((o) => roleOf(o.action) === "forward" && !o.action.place)?.action.id
    : undefined;
  const inSlot = (a: RecordAction<Row>) =>
    slot === "footer"
      ? a.place === "footer" || a.id === drawerLead
      : a.place === "header"
        ? Boolean(a.icon)
        : a.id !== drawerLead && a.place !== "footer";
  const offers = open
    .filter((o) =>
      slot ? inSlot(o.action) : menu ? o.action.inMenu : !onList || onList.has(o.action),
    )
    .slice(0, compact && !menu ? 1 : undefined)
    // A drawer's footer reads its placed moves first and the lead last, filling the rest of the row.
    .sort((a, b) =>
      slot === "footer"
        ? Number(a.action.id === drawerLead) - Number(b.action.id === drawerLead)
        : 0,
    );
  // A record's own page (no list row, drawer part or menu) draws as buttons only the moves a list row's ⋮ menu
  // would not hold; the ones marked `inMenu` wait behind a ⋯ button, as they do on the list and in a drawer.
  const plainRecord = !menu && !slot && !compact;
  const shown = plainRecord ? offers.filter((o) => !o.action.inMenu) : offers;
  const tucked = plainRecord ? offers.filter((o) => o.action.inMenu) : [];
  // At most one filled pill: the first forward move that can run now. A list row fills its forward move only
  // when its resource asks for it (`descriptor.nextMove`), else when the product's list look does.
  const lead = slot
    ? drawerLead
    : compact
      ? (descriptor.nextMove ?? listLook().nextMove) === "lead"
        ? offers.find((o) => roleOf(o.action) === "forward")?.action.id
        : undefined
      : offers.find((o) => roleOf(o.action) === "forward")?.action.id;
  // An action that leaves the record with nothing more to offer still says its
  // outcome: the dialog stays mounted until it is closed.
  if (offers.length === 0 && asking === null && !menu) return null;

  const close = () => {
    setAsking(null);
    setOutcome(null);
    setTyped("");
  };

  const run = async (a: RecordAction<Row>, why?: string, filled: VerbValues = {}) => {
    if (a.to) {
      go(a.to(row));
      return;
    }
    // In the dialog the outcome is said in place; a one-click action says it as a notice. The plain look
    // (`setActionLook`) closes its dialog on success and says the outcome as a toast at the foot of the screen:
    // the row it started from may have left the list by then (an accepted order leaves "New"), and the dialog
    // with it.
    const inDialog = asking !== null;
    const toastIt = actionLook().dialog === "plain";
    const inPlace = inDialog && !toastIt;
    setBusy(a.id);
    setOutcome(null);
    const fields = actionFields(a, row);
    // The call whose idempotency key is held, and whether the service answered from what it had already done.
    let keyed: string | undefined;
    let replayed = false;
    try {
      let answer: unknown = null;
      if (a.verb) {
        const path = a.verb.path(row);
        const method = (a.verb.method?.toLowerCase() ?? "post") as VerbCall["method"];
        const body = (
          a.verb.body
            ? a.verb.body(row, { reason: why, values: filled })
            : fields
              ? bodyOf([...fields], filled)
              : undefined
        ) as Record<string, unknown> | undefined;
        if (a.idempotent) keyed = `${method} ${path}`;
        answer = await call.mutateAsync({
          path,
          method,
          body,
          ...(keyed
            ? {
                headers: { "Idempotency-Key": idempotencyKey(keyed, body) },
                onReplayed: () => {
                  replayed = true;
                },
              }
            : {}),
          said: typeof a.done === "string" ? a.done : undefined,
          quiet: inDialog || toastIt || typeof a.done === "function",
          touches: a.touches,
          settles: a.settle
            ? {
                resource: descriptor.name,
                id: (row as Record<string, unknown>)[descriptor.idField ?? "id"],
                patch: a.settle(row),
              }
            : undefined,
        });
      } else if (a.run) {
        answer = await a.run(row, { reason: why, values: filled });
        // A verb makes the lists stale through its call; a function the product wrote does the same, so the list
        // behind the dialog shows what it changed.
        await Promise.all(
          [descriptor.name, ...(a.touches ?? [])].map((key) =>
            queryClient.invalidateQueries({ queryKey: [key] }),
          ),
        );
        if (typeof a.done === "string" && !inDialog && !toastIt)
          notifications.show({ message: a.done });
      }
      if (keyed) releaseIdempotencyKey(keyed);
      const worded = typeof a.done === "function" ? a.done(answer, row) : a.done;
      const said = replayed ? tr("actions.run.already") : worded;
      if (toastIt) {
        const line = said ?? (inDialog ? tr("actions.run.doneSentence") : undefined);
        // What a function builds can carry a one-time value (a receipt number): it stays up longer, to be copied.
        if (line) toast(line, undefined, { long: typeof a.done === "function" });
        if (inDialog) close();
      } else {
        // What a function builds can carry a one-time value, so it is kept on screen long enough to be copied.
        if (typeof a.done === "function" && said && !inDialog) {
          notifications.show({ message: said, autoClose: 20_000 });
        }
        if (inPlace)
          setOutcome({
            kind: "done",
            said: said ?? tr("actions.run.doneSentence"),
            title: replayed ? said : undefined,
          });
      }
      setReason("");
      setTyped("");
      setValues({});
    } catch (err) {
      if (keyed && refusalEndsKey(err)) releaseIdempotencyKey(keyed);
      const code = toApiError(err).code;
      const running = code === "idempotency_in_flight";
      const own =
        a.refusal?.(code, row) ??
        (running
          ? tr("actions.run.inFlight")
          : code === "idempotency_key_reused"
            ? tr("actions.run.keyReused")
            : undefined);
      const said = own ?? getErrorMessage(err, tr("actions.run.failed"));
      const lost = a.sendOnce === true && answerLost(err);
      // The move may have been made: read the record again, so what is on screen says whether it was.
      if (lost)
        void Promise.all(
          [descriptor.name, ...(a.touches ?? [])].map((key) =>
            queryClient.invalidateQueries({ queryKey: [key] }),
          ),
        );
      if (inDialog)
        setOutcome({
          kind: lost ? "lost" : "refused",
          said,
          title: running ? tr("actions.run.stillRunning") : undefined,
        });
      // A verb's refusal outside a dialog is already said by the call; a custom run says its own.
      else if (!a.verb)
        notifications.show({ color: "red", title: tr("actions.run.notDone"), message: said });
    } finally {
      setBusy(null);
    }
  };

  const start = (a: RecordAction<Row>) => {
    // A danger move is never one click: its dialog is where it is taken, in red.
    if (
      roleOf(a) === "danger" ||
      confirmOf(a, row) ||
      a.reason ||
      a.confirmPhrase?.(row) ||
      actionFields(a, row)?.length ||
      a.facts
    ) {
      setReason("");
      setTyped("");
      setValues(actionDefaults(a, row));
      touched.reset();
      setOutcome(null);
      setAsking(a);
      return;
    }
    void run(a);
  };

  const askedFields = asking ? actionFields(asking, row) : undefined;
  const missing = askedFields ? missingFields([...askedFields], values) : [];
  const problems = asking ? actionProblems(asking, values, row) : undefined;
  const problem = problems?.line;
  const hint = asking ? actionHint(asking, values, row) : undefined;
  const phrase = asking?.confirmPhrase?.(row)?.trim();
  const blocked =
    (phrase !== undefined &&
      phrase !== "" &&
      typed.trim().toLowerCase() !== phrase.toLowerCase()) ||
    (asking?.reason === "required" && !reason.trim()) ||
    missing.length > 0 ||
    Boolean(problems?.blocked);
  const said = asking ? confirmOf(asking, row) : undefined;
  const facts = asking ? factsOf(asking, row) : [];
  const danger = asking ? roleOf(asking) === "danger" : false;
  const done = outcome?.kind === "done";
  const lost = outcome?.kind === "lost";
  const name = identity?.name || resourceLabels(descriptor).singular;
  // "Approved. The days are drawn from the balance." heads the dialog with its
  // first sentence and explains with the rest.
  const doneSaid = splitSaid(outcome?.kind === "done" ? outcome.said : "", tr("common.done"));
  const plain = actionLook().dialog === "plain";
  // The plain look's small dialog: a move that only asks to confirm.
  const simple =
    plain &&
    Boolean(asking) &&
    !askedFields?.length &&
    !phrase &&
    !asking?.reason &&
    facts.length === 0;
  const question = asking ? (titleOf(asking, row) ?? asking.label) : "";
  const Mark = asking?.icon ?? (danger ? IconAlertTriangle : IconCheck);
  const markTone = done ? "good" : outcome ? "bad" : danger ? "bad" : (asking?.tone ?? "info");
  const outcomeLine = done ? (
    doneSaid.rest ? (
      <div className={s.callout} data-tone="good" role="status">
        <IconCircleCheck size={17} />
        <div>
          <b>{tr("common.done")}</b>
          <p>{doneSaid.rest}</p>
        </div>
      </div>
    ) : null
  ) : outcome ? (
    <div className={s.callout} data-tone="bad" role="status">
      <IconCircleX size={17} />
      <div>
        <b>{outcome.title ?? tr(lost ? "actions.run.lost" : "actions.run.notDone")}</b>
        <p>{lost ? `${outcome.said} ${tr("actions.run.lostCheck")}` : outcome.said}</p>
      </div>
    </div>
  ) : null;
  // The plain look's buttons are the product's action height, as its other dialogs'.
  const buttonHeight = plain ? "var(--bb-action-height)" : 36;
  const buttons =
    done || lost ? (
      <Button h={buttonHeight} variant="default" data-move-case ml="auto" onClick={close}>
        {tr("common.close")}
      </Button>
    ) : (
      <>
        <Button variant="default" h={buttonHeight} data-move-case onClick={close}>
          {danger ? tr("actions.run.keep") : tr("common.cancel")}
        </Button>
        <Button
          h={buttonHeight}
          color={danger ? "red" : undefined}
          disabled={blocked}
          loading={busy === asking?.id}
          onClick={() => asking && void run(asking, reason.trim() || undefined, values)}
        >
          {outcome ? tr("common.retry") : asking?.label}
        </Button>
      </>
    );
  const inputs =
    asking && !done && !lost ? (
      <>
        {askedFields?.map((f) => (
          <VerbInput
            key={f.key}
            field={f}
            value={values[f.key]}
            error={
              fieldErrors.of(f.key) ?? (touched.has(f.key) ? problems?.fields[f.key] : undefined)
            }
            onBlur={() => touched.touch(f.key)}
            onChange={(v) => {
              fieldErrors.clear(f.key);
              touched.touch(f.key);
              setValues((cur) => ({ ...cur, [f.key]: v }));
            }}
          />
        ))}
        {phrase ? (
          <TextInput
            id="record-action-confirm-phrase"
            label={tr("actions.run.typeToConfirm", { phrase })}
            withAsterisk
            autoComplete="off"
            value={typed}
            onChange={(e) => setTyped(e.currentTarget.value)}
          />
        ) : null}
        {asking.reason ? (
          <ReasonField
            value={reason}
            onChange={setReason}
            required={asking.reason === "required"}
            presets={asking.reasons}
          />
        ) : null}
        {hint ? (
          <p className={s.hint} data-verb-hint>
            {hint}
          </p>
        ) : null}
        {problem ? <p className={s.problem}>{problem}</p> : null}
      </>
    ) : null;

  return (
    <>
      {menu
        ? menu(
            offers.map(({ action: a }) => ({
              id: a.id,
              label: a.label,
              role: roleOf(a),
              start: () => start(a),
            })),
          )
        : null}
      {slot === "header" ? (
        <HeaderMoves offers={offers.map((o) => o.action)} busy={busy} start={start} />
      ) : null}
      {(menu || slot === "header" ? [] : shown).map(({ action: a }) => (
        <Button
          key={a.id}
          h={slot ? 44 : compact ? 30 : 36}
          size={compact ? "xs" : undefined}
          // A danger move is an outline pill like a neutral one: the red waits for the
          // dialog's final button, where the step is taken.
          variant={a.id === lead ? "filled" : "default"}
          data-role={roleOf(a)}
          data-lead={a.id === lead || undefined}
          data-move-case
          style={slot && a.id === lead ? { flex: 1 } : undefined}
          loading={busy === a.id && asking === null}
          onClick={() => start(a)}
        >
          {a.label}
        </Button>
      ))}
      {tucked.length ? (
        <MoreMoves offers={tucked.map((o) => o.action)} busy={busy} start={start} />
      ) : null}
      <Modal
        opened={asking !== null}
        onClose={close}
        withCloseButton={false}
        centered
        radius="lg"
        padding={0}
        size={simple ? 440 : 480}
        aria-label={question || asking?.label}
      >
        {asking && plain && simple ? (
          // ── The plain look's small confirm: the mark, the question, what it does, the two buttons ──
          <div className={s.plain}>
            <div className={s.plainRow}>
              <span className={s.well} data-tone={markTone} aria-hidden>
                {done ? (
                  <IconCircleCheck size={24} />
                ) : outcome ? (
                  <IconCircleX size={24} />
                ) : (
                  <Mark size={24} />
                )}
              </span>
              <div className={s.plainText}>
                <h2 className={s.plainTitle}>{done ? doneSaid.head : question}</h2>
                {!outcome && said ? <p className={s.plainBody}>{said}</p> : null}
              </div>
            </div>
            {outcomeLine}
            <div className={s.plainButtons}>{buttons}</div>
          </div>
        ) : asking && plain ? (
          // ── The plain look with fields: the question as a header, what it does, the fields ──
          <div className={s.dialog}>
            <header className={s.plainHead}>
              <h2 className={s.plainTitle}>{done ? doneSaid.head : question}</h2>
              <ActionIcon
                variant="subtle"
                color="gray"
                aria-label={tr("common.close")}
                onClick={close}
              >
                <IconX size={20} />
              </ActionIcon>
            </header>
            <div className={s.body}>
              {!outcome && said ? <p className={s.plainBody}>{said}</p> : null}
              {facts.length ? <ActionBrief facts={facts} /> : null}
              {outcomeLine}
              {inputs}
            </div>
            <footer className={s.plainFoot}>{buttons}</footer>
          </div>
        ) : asking ? (
          <div className={s.dialog}>
            {/* ── What is being done, to which record ─────────────────────── */}
            <header className={s.head}>
              <span
                className={s.headMark}
                data-tone={done ? "good" : outcome || danger ? "bad" : "calm"}
                aria-hidden
              >
                {done ? (
                  <IconCircleCheck size={18} />
                ) : outcome ? (
                  <IconCircleX size={18} />
                ) : danger ? (
                  <IconAlertTriangle size={18} />
                ) : (
                  <IconArrowRight size={18} />
                )}
              </span>
              <div className={s.headText}>
                <h2 className={s.title}>{done ? doneSaid.head : asking.label}</h2>
                <div className={s.subtitle}>
                  {resourceLabels(descriptor).singular} · {name}
                </div>
              </div>
            </header>

            <div className={s.body}>
              <ActionBrief
                name={name}
                noun={resourceLabels(descriptor).singular}
                sub={identity?.sub}
                status={identity?.status}
                facts={facts}
                consequence={outcome ? undefined : said}
                danger={danger}
              />
              {/* ── The outcome, in place ──────────────────────────────────── */}
              {outcomeLine}
              {inputs}
            </div>

            <footer className={s.foot}>{buttons}</footer>
          </div>
        ) : null}
      </Modal>
    </>
  );
}

/**
 * The moves a record drawer's header holds: those placed there, as icon buttons named by their tooltip, then a ⋯
 * button with every other move the footer does not take.
 */
function HeaderMoves({
  offers,
  busy,
  start,
}: {
  offers: readonly RecordAction<Row>[];
  busy: string | null;
  start: (a: RecordAction<Row>) => void;
}) {
  const icons = offers.filter((a) => a.place === "header" && a.icon);
  const rest = offers.filter((a) => !(a.place === "header" && a.icon));
  return (
    <>
      {icons.map((a) => {
        const Icon = a.icon as NonNullable<RecordAction<Row>["icon"]>;
        return (
          <Tooltip key={a.id} label={a.label} openDelay={300}>
            <ActionIcon
              variant="default"
              size={36}
              radius={8}
              aria-label={a.label}
              loading={busy === a.id}
              onClick={() => start(a)}
            >
              <Icon size={20} stroke={1.6} />
            </ActionIcon>
          </Tooltip>
        );
      })}
      {rest.length ? <MoreMoves offers={rest} busy={busy} start={start} /> : null}
    </>
  );
}

/** A ⋯ button holding moves as menu items, each starting the same dialog its button would. */
function MoreMoves({
  offers,
  busy,
  start,
}: {
  offers: readonly RecordAction<Row>[];
  busy: string | null;
  start: (a: RecordAction<Row>) => void;
}) {
  const tr = useT();
  return (
    <Menu position="bottom-end" withinPortal>
      <Menu.Target>
        <ActionIcon
          variant="default"
          size={36}
          radius={8}
          aria-label={tr("record.preview.moreMoves")}
          loading={offers.some((a) => a.id === busy)}
        >
          <IconDots size={20} stroke={1.6} />
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown>
        {offers.map((a) => (
          <Menu.Item
            key={a.id}
            color={roleOf(a) === "danger" ? "red" : undefined}
            onClick={() => start(a)}
          >
            {a.label}
          </Menu.Item>
        ))}
      </Menu.Dropdown>
    </Menu>
  );
}

/** Whether a failed call may still have reached the service and been carried out. */
function answerLost(err: unknown): boolean {
  if (!(err instanceof ApiError) || err instanceof OfflineError) return false;
  return err.status === 0 || err.status === 408 || err.status >= 500;
}

/** The question an action's dialog puts for this row, or nothing (the label is used). */
function titleOf(a: RecordAction<Row>, row: Row): string | undefined {
  if (typeof a.title !== "function") return a.title;
  try {
    return a.title(row);
  } catch {
    return undefined;
  }
}

/** The warning an action gives before it runs, for this row. */
function confirmOf(a: RecordAction<Row>, row: Row): string | undefined {
  if (typeof a.confirm !== "function") return a.confirm;
  try {
    return a.confirm(row);
  } catch {
    return undefined;
  }
}

/** The first sentence of what was done, without its stop, and what follows it; `done` when nothing was said. */
function splitSaid(said: string, done: string): { head: string; rest: string } {
  const at = said.search(/\.\s/);
  if (at < 0) return { head: said.replace(/\.$/, "") || done, rest: "" };
  return { head: said.slice(0, at), rest: said.slice(at + 2).trim() };
}

/** The figures an action shows before it runs; a row that cannot answer shows none. */
function factsOf(a: RecordAction<Row>, row: Row): readonly ActionFact[] {
  if (!a.facts) return [];
  try {
    return a.facts(row).filter((f) => f.value !== "");
  } catch {
    return [];
  }
}
