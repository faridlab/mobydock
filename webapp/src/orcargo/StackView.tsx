import { IconExternalLink } from "@tabler/icons-react";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { ToneChip } from "@/components/desk/ToneChip";
import { Callout } from "@/components/page/Callout";
import { Card } from "@/components/page/Card";
import {
  type Attempt,
  api,
  type History,
  type Job,
  type JobHead,
  type Order,
  problemOf,
  type Stack,
} from "./api";
import { JobWindow } from "./JobWindow";
import { LogWindow } from "./LogWindow";
import s from "./page.module.css";
import { AddressLink } from "./panel/AddressLinks";
import type { Address } from "./panel/states";
import { who } from "./panel/who";
import { Button, Mark, moment, Window } from "./parts";
import { hiddenOnce, type Report, type Service, summary } from "./report";
import { useLook } from "./useLook";

/** How long the page waits before it looks again. */
export const EVERY = 30_000;

const clock = (at: Date) => at.toLocaleTimeString([], { hour12: false });

type Open =
  | { what: "job"; only?: number }
  | { what: "log"; name: string }
  | { what: "check" }
  | { what: "update" }
  | { what: "rollback"; last: Attempt }
  | { what: "sure"; order: Order; title: string; text: string; yes: string };

/** One stack: how it is, and everything that can be done with it. */
export function StackView({
  number,
  stack,
  addresses = [],
  onChange,
  mayOperate = true,
  change,
  onChangeClosed,
}: {
  number: number;
  stack: Stack;
  /** The names that lead to it. */
  addresses?: Address[];
  onChange: () => void;
  /** False for who may only look: nothing that changes the stack is offered, and no text of programs. */
  mayOperate?: boolean;
  /** A change to show at once, by its number. */
  change?: number;
  onChangeClosed?: () => void;
}) {
  const status = useLook(() => api.status(number), EVERY);
  const usage = useLook(() => api.usage(number), EVERY);
  const history = useLook(() => api.history(number), EVERY);
  // A viewer may not read one change, only the list of them.
  const job = useLook<Pick<Job, "running" | "title" | "question">>(
    () =>
      mayOperate
        ? api.job(number, Number.MAX_SAFE_INTEGER)
        : api.jobs(number).then((all) => {
            const one = all.find((head) => head.running);
            return { running: one !== undefined, title: one?.title ?? "", question: null };
          }),
    5_000,
  );
  const activity = useLook(() => api.jobs(number), EVERY);
  const [chosen, setOpen] = useState<Open | null>(
    change === undefined ? null : { what: "job", only: change },
  );
  // A window of something the role no longer allows closes by itself.
  const open = mayOperate ? chosen : null;
  const [problem, setProblem] = useState<string | null>(null);

  // Somebody else took the stack off the list: the list is read again, and this page stops asking.
  const listChanged = useRef(onChange);
  listChanged.current = onChange;
  useEffect(() => {
    if (status.status === 404) listChanged.current();
  }, [status.status]);

  const report = status.seen?.value;
  const services = report?.services ?? [];
  const { attempts, more, loadingMore, moreProblem, loadMore } = useChanges(
    number,
    history.seen?.value,
  );
  const last = attempts.at(-1);
  const unfinished =
    last !== undefined && last.ending !== "succeeded" && last.ending !== "restored";
  const changes = changesOf(attempts, activity.seen?.value ?? [], more);
  const running = job.seen?.value.running ?? false;
  const old = status.problem !== null;
  // What was seen before a change ended says nothing about now.
  const [ended, setEnded] = useState<Date | null>(null);
  const waiting = ended !== null && (status.seen?.at ?? 0) < ended && !old;
  // Nothing is offered on top of what may be old, or beside another change.
  const held = running || old || waiting || !report;
  const mayStart = !held && !unfinished;

  useEffect(() => {
    document.title = `${old ? "(?) " : report?.outcome === "fail" ? "(!) " : ""}${stack.name} ${stack.environment}`;
  }, [old, report, stack]);

  const begin = async (order: Order) => {
    setProblem(null);
    try {
      await api.act(number, order);
      setOpen({ what: "job" });
    } catch (error) {
      setOpen(null);
      setProblem(problemOf(error));
    }
    job.again();
  };
  const lookAgain = () => {
    status.again();
    usage.again();
    history.again();
    activity.again();
    job.again();
    onChange();
  };

  // A change ends in this window, in a closed one, or on another page: look again in every case.
  const refresh = useRef(lookAgain);
  refresh.current = lookAgain;
  const wasRunning = useRef(false);
  useEffect(() => {
    if (wasRunning.current && !running) {
      setEnded(new Date());
      refresh.current();
    }
    wasRunning.current = running;
  }, [running]);

  return (
    <div className={s.stack}>
      {addresses.length > 0 ? (
        <ul className={s.addresses} aria-label="Addresses">
          {addresses.map((one) => (
            <li key={one.name}>
              <AddressLink one={one} />
            </li>
          ))}
        </ul>
      ) : null}
      <div className={s.bar}>
        <p className={s.summary} role="status">
          {old || waiting ? (
            <ToneChip>Old</ToneChip>
          ) : report ? (
            <Mark outcome={report.outcome} />
          ) : null}
          <strong>{report && !waiting ? summary(report) : "Looking at the stack…"}</strong>
          {status.seen ? <span className={s.quiet}>Seen at {clock(status.seen.at)}</span> : null}
        </p>
        <div className={s.actions}>
          <Button onClick={lookAgain} disabled={status.looking}>
            {status.looking ? "Looking…" : "Look again"}
          </Button>
          {mayOperate ? (
            <>
              <Button onClick={() => setOpen({ what: "check" })}>Check</Button>
              <Button onClick={() => void begin({ do: "start_all" })} disabled={!mayStart}>
                Start all
              </Button>
              <Button
                disabled={held}
                onClick={() =>
                  setOpen({
                    what: "sure",
                    order: { do: "stop_all" },
                    title: `Stop all of ${stack.name}, ${stack.environment}?`,
                    text: "Nobody can use it until you start it again. The containers and their data stay.",
                    yes: "Stop all",
                  })
                }
              >
                Stop all
              </Button>
              {stack.can_update ? (
                <Button tone="main" disabled={held} onClick={() => setOpen({ what: "update" })}>
                  Update…
                </Button>
              ) : null}
            </>
          ) : null}
        </div>
      </div>

      {running && open?.what !== "job" ? (
        <Callout
          title={`${job.seen?.value.title ?? "A change"} is running`}
          action={
            mayOperate ? (
              <Button onClick={() => setOpen({ what: "job" })}>Show it</Button>
            ) : undefined
          }
        >
          {job.seen?.value.question ? "It waits for your answer." : null}
        </Callout>
      ) : null}
      {old ? (
        <Callout tone="bad" title="This may no longer be true" role="alert">
          {status.problem}
        </Callout>
      ) : null}
      {problem ? (
        <Callout tone="bad" title="Nothing was started" role="alert">
          {problem}
        </Callout>
      ) : null}
      {unfinished && !running && last ? (
        <Callout
          tone="bad"
          title={`The ${last.kind === "install" ? "first start" : last.kind} to ${last.to} did not finish`}
          action={
            last.kind === "install" || !mayOperate ? null : (
              <Button disabled={held} onClick={() => setOpen({ what: "rollback", last })}>
                Go back to {last.kind === "update" ? last.from : last.to}…
              </Button>
            )
          }
        >
          {last.message || "It was interrupted."}
          <br />
          {mayOperate ? "Update again or go back" : "An operator can update again or go back"}, and
          until then nothing can be started by hand.
        </Callout>
      ) : null}

      <div className={s.body} data-old={old || waiting || undefined}>
        {services.length > 0 ? (
          <Card title="Services" flush>
            <ul className={s.rows}>
              {services.map((one) => (
                <ServiceRow
                  key={`${one.service}/${one.container}`}
                  one={one}
                  usage={
                    usage.problem
                      ? undefined
                      : usage.seen?.value.find((u) => u.name === one.container)
                  }
                  mayStart={mayStart}
                  mayStop={!held}
                  mayOperate={mayOperate}
                  onLog={() => setOpen({ what: "log", name: one.container })}
                  onAct={(what) => {
                    const name = one.container || one.service;
                    const order: Order = { do: what, name };
                    if (what === "start") return void begin(order);
                    setOpen({
                      what: "sure",
                      order,
                      title: `${what === "stop" ? "Stop" : "Restart"} ${name}?`,
                      text:
                        what === "stop"
                          ? "What depends on it may stop working until you start it again."
                          : "It is away for a moment.",
                      yes: what === "stop" ? "Stop" : "Restart",
                    });
                  }}
                />
              ))}
            </ul>
          </Card>
        ) : null}
        {report ? (
          <Card title="Machine and application" flush>
            {/* The notice above already says why the last update did not finish. */}
            <Findings report={report} told={unfinished && !running ? "last update" : undefined} />
          </Card>
        ) : null}
        <Card
          title={stack.managed ? "Versions and activity" : "Activity"}
          flush
          actions={
            mayOperate &&
            last?.kind === "update" &&
            last.ending === "succeeded" &&
            stack.can_update ? (
              <Button disabled={held} onClick={() => setOpen({ what: "rollback", last })}>
                Go back to {last.from}…
              </Button>
            ) : null
          }
        >
          {activity.problem ? <p className={s.empty}>{activity.problem}</p> : null}
          {history.problem ? <p className={s.empty}>{history.problem}</p> : null}
          {changes.length > 0 ? (
            <ChangeList
              changes={changes}
              told={unfinished && !running ? last?.started : undefined}
              onOutput={mayOperate ? (job) => setOpen({ what: "job", only: job }) : undefined}
            />
          ) : activity.seen && history.seen ? (
            <p className={s.empty}>Nothing was done yet.</p>
          ) : null}
          {moreProblem ? (
            <p className={s.empty} role="alert">
              {moreProblem}
            </p>
          ) : null}
          {more ? (
            <div className={s.note}>
              <div className={s.actions}>
                <Button onClick={() => void loadMore()} disabled={loadingMore}>
                  {loadingMore ? "Loading…" : "Show older changes"}
                </Button>
              </div>
            </div>
          ) : null}
          {stack.can_update ? null : (
            <p className={s.empty}>
              Updates are not set up for this environment. Add `update` and `version_setting` to
              orcargo.yaml.
            </p>
          )}
        </Card>
      </div>

      {open?.what === "job" ? (
        <JobWindow
          key={open.only}
          stack={number}
          environment={stack.environment}
          only={open.only}
          onClose={() => {
            setOpen(null);
            onChangeClosed?.();
          }}
          onEnd={() => {
            // Reading an old one changes nothing.
            if (open.only !== undefined) return;
            setEnded(new Date());
            lookAgain();
          }}
        />
      ) : open?.what === "log" ? (
        <LogWindow stack={number} name={open.name} onClose={() => setOpen(null)} />
      ) : open?.what === "check" ? (
        <CheckWindow number={number} onClose={() => setOpen(null)} />
      ) : open?.what === "update" ? (
        <UpdateWindow stack={stack} onClose={() => setOpen(null)} onOrder={begin} />
      ) : open?.what === "rollback" ? (
        <RollbackWindow
          stack={stack}
          last={open.last}
          onClose={() => setOpen(null)}
          onOrder={begin}
        />
      ) : open?.what === "sure" ? (
        <Window
          title={open.title}
          onClose={() => setOpen(null)}
          footer={
            <Button tone="danger" onClick={() => void begin(open.order)}>
              {open.yes}
            </Button>
          }
        >
          <p>{open.text}</p>
        </Window>
      ) : null}
    </div>
  );
}

function ServiceRow({
  one,
  usage,
  mayStart,
  mayStop,
  mayOperate,
  onLog,
  onAct,
}: {
  one: Service;
  usage: { cpu: string; memory: string } | undefined;
  mayStart: boolean;
  mayStop: boolean;
  mayOperate: boolean;
  onLog: () => void;
  onAct: (what: "start" | "stop" | "restart") => void;
}) {
  const name = one.container || one.service;
  // A container that restarts again and again must be possible to stop.
  const up = one.state === "running" || one.state === "restarting";
  return (
    <li className={s.row}>
      <span className={s.mark}>
        <Mark outcome={one.outcome} />
      </span>
      <span className={s.what}>
        <span className={s.name}>
          {one.service}
          {one.container ? <span className={s.container}> {one.container}</span> : null}
        </span>
        <span className={s.quiet}>
          {[one.version, one.state, one.health, one.since]
            .filter((w) => w && w !== "-")
            .join(" · ")}
        </span>
        {usage ? (
          <span className={s.quiet}>
            {usage.cpu} of one core · {usage.memory}
          </span>
        ) : null}
      </span>
      <span className={s.actions}>
        {up
          ? one.ports?.map((port) => (
              <a
                key={port}
                className={s.link}
                href={`http://localhost:${port}`}
                target="_blank"
                rel="noreferrer"
              >
                :{port}
                <IconExternalLink size={14} stroke={1.8} aria-hidden />
              </a>
            ))
          : null}
        {one.container && mayOperate ? (
          <Button aria-label={`Log of ${name}`} onClick={onLog}>
            Log
          </Button>
        ) : null}
        {!mayOperate ? null : up ? (
          <>
            <Button
              aria-label={`Restart ${name}`}
              disabled={!mayStart}
              onClick={() => onAct("restart")}
            >
              Restart
            </Button>
            <Button aria-label={`Stop ${name}`} disabled={!mayStop} onClick={() => onAct("stop")}>
              Stop
            </Button>
          </>
        ) : (
          <Button aria-label={`Start ${name}`} disabled={!mayStart} onClick={() => onAct("start")}>
            Start
          </Button>
        )}
      </span>
    </li>
  );
}

function Findings({ report, told }: { report: Report; told?: string }) {
  const say = hiddenOnce();
  return (
    <ul className={s.rows}>
      {report.findings.map((one) => (
        <li key={`${one.label}/${one.detail}`} className={s.row}>
          <span className={s.mark}>
            <Mark outcome={one.outcome} />
          </span>
          <span className={s.what}>
            <span className={s.name}>{one.label}</span>
            <span className={s.quiet}>
              {one.label === told ? "See the notice above." : say(one.detail, one.outcome !== "ok")}
            </span>
          </span>
        </li>
      ))}
    </ul>
  );
}

const ENDINGS = {
  succeeded: { word: "Worked", tone: "good" },
  restored: { word: "Taken back", tone: "warn" },
  failed: { word: "Failed", tone: "crit" },
  open: { word: "Not finished", tone: "crit" },
} as const;

/** One thing that was done with the stack: a change of its version, or an order from a page. */
type Change = { at: number } & (
  | { attempt: Attempt; job: number | undefined }
  | { attempt?: undefined; order: JobHead }
);

/**
 * Both lists as one, newest first. An update that a page ordered is in both; it is shown once, as the change of
 * version, with the output of the order.
 */
/** The same change in two answers, also when it has ended in between. */
const keyOf = (one: Attempt) => `${one.started} ${one.kind} ${one.from} ${one.to}`;

/**
 * The changes of version that are shown: the newest ones, which are looked at again and again, and the older
 * ones that were asked for. What moves out of the newest ones while the older are shown stays among these.
 */
function useChanges(number: number, newest: History | undefined) {
  const [older, setOlder] = useState<History | null>(null);
  const [loadingMore, setLoading] = useState(false);
  const [moreProblem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    if (!newest) return;
    setOlder((was) => {
      if (!was) return was;
      const known = new Set(was.attempts.map(keyOf));
      // Nothing in common: more happened than one answer holds, so the older ones are asked for anew.
      if (!newest.attempts.some((one) => known.has(keyOf(one)))) return null;
      return { next: was.next, attempts: merged(was.attempts, newest.attempts) };
    });
  }, [newest]);

  const attempts = older
    ? merged(older.attempts, newest?.attempts ?? [])
    : (newest?.attempts ?? []);
  const next = older ? older.next : newest?.next;
  const loadMore = async () => {
    if (next == null || !newest) return;
    setLoading(true);
    setProblem(null);
    try {
      const page = await api.history(number, next);
      setOlder({ next: page.next, attempts: merged(page.attempts, attempts) });
    } catch (error) {
      setProblem(problemOf(error));
    }
    setLoading(false);
  };
  return { attempts, more: next != null, loadingMore, moreProblem, loadMore };
}

/** Both, oldest first, each change once and as the later list has it. */
function merged(first: Attempt[], later: Attempt[]): Attempt[] {
  const all = new Map([...first, ...later].map((one) => [keyOf(one), one]));
  return [...all.values()].sort((a, b) => a.started - b.started);
}

/**
 * The two lists as one. While older changes of version are not read, the orders from before the oldest one that
 * is read wait for them: one of those may be the order of a change that is not read yet.
 */
function changesOf(attempts: Attempt[], jobs: JobHead[], more: boolean): Change[] {
  const orders = [...jobs];
  const changes: Change[] = attempts.map((attempt) => {
    const found = orders.findIndex(
      (job) =>
        job.by?.kind === attempt.by?.kind &&
        job.started <= attempt.started &&
        (job.finished === null || job.finished >= attempt.started),
    );
    const job = found < 0 ? undefined : orders.splice(found, 1)[0]?.id;
    return { at: attempt.started, attempt, job };
  });
  const from = more ? (attempts[0]?.started ?? 0) : 0;
  changes.push(
    ...orders.filter((one) => one.started >= from).map((order) => ({ at: order.started, order })),
  );
  return changes.sort((a, b) => b.at - a.at);
}

function orderEnding(one: JobHead) {
  if (one.running) return { word: "Running", tone: "warn" } as const;
  if (one.problem === null) return { word: "Worked", tone: "good" } as const;
  return { word: one.finished === null ? "Interrupted" : "Failed", tone: "crit" } as const;
}

function nameOf(one: Attempt): string {
  if (one.kind === "install") return `First start of ${one.to}`;
  if (one.kind === "update") return `Update from ${one.from} to ${one.to}`;
  return `Back from ${one.from} to ${one.to}`;
}

function ChangeList({
  changes,
  told,
  onOutput,
}: {
  changes: Change[];
  /** When the change started whose reason is already said above. */
  told: number | undefined;
  onOutput?: (job: number) => void;
}) {
  const say = hiddenOnce();
  return (
    <ul className={s.rows}>
      {changes.map((change) => {
        const { word, tone } = change.attempt
          ? ENDINGS[change.attempt.ending ?? "open"]
          : orderEnding(change.order);
        const title = change.attempt ? nameOf(change.attempt) : change.order.title;
        const by = change.attempt ? change.attempt.by : change.order.by;
        const job = change.attempt ? change.job : change.order.id;
        const why =
          change.attempt && change.at !== told
            ? say(change.attempt.message, word !== "Worked")
            : null;
        return (
          <li key={`${change.at}-${title}`} className={s.row}>
            <span className={s.mark}>
              <ToneChip tone={tone}>{word}</ToneChip>
            </span>
            <span className={s.what}>
              <span className={s.name}>{title}</span>
              <span className={s.quiet}>
                {by ? `${who(by)} · ` : ""}
                {moment(change.at)}
              </span>
              {why ? <span className={s.quiet}>{why}</span> : null}
            </span>
            {onOutput && job !== undefined ? (
              <span className={s.actions}>
                <Button
                  aria-label={`Output of ${title}, ${moment(change.at)}`}
                  onClick={() => onOutput(job)}
                >
                  Output
                </Button>
              </span>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

function CheckWindow({ number, onClose }: { number: number; onClose: () => void }) {
  const { seen, problem, looking, again } = useLook(() => api.check(number), null);
  return (
    <Window
      title="Is this machine ready for the stack?"
      onClose={onClose}
      footer={
        <Button onClick={again} disabled={looking}>
          {looking ? "Checking…" : "Check again"}
        </Button>
      }
    >
      {problem ? (
        <Callout tone="bad" title="It could not be checked" role="alert">
          {problem}
        </Callout>
      ) : null}
      {seen && !problem ? (
        <>
          <p className={s.summary}>
            <Mark outcome={seen.value.outcome} />
            <strong>{summary(seen.value)}</strong>
          </p>
          <Findings report={seen.value} />
        </>
      ) : problem ? null : (
        <p className={s.quiet}>Checking…</p>
      )}
    </Window>
  );
}

/** The form of an image tag, as the program accepts it. */
const VERSION = "[A-Za-z0-9_][A-Za-z0-9_.\\-]{0,127}";

function UpdateWindow({
  stack,
  onClose,
  onOrder,
}: {
  stack: Stack;
  onClose: () => void;
  onOrder: (order: Order) => Promise<void>;
}) {
  const [version, setVersion] = useState("");
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void onOrder({ do: "update", version: version.trim() });
  };
  return (
    <Window
      title={`Update ${stack.name}, ${stack.environment}`}
      onClose={onClose}
      footer={
        <button type="submit" form="update" className={s.button} data-tone="main">
          Update
        </button>
      }
    >
      <form id="update" onSubmit={submit} className={s.form}>
        <label className={s.field}>
          <span>To version</span>
          <input
            value={version}
            onChange={(event) => setVersion(event.target.value)}
            required
            pattern={VERSION}
            title="Letters, digits, dots, dashes and underscores"
            autoComplete="off"
            spellCheck={false}
          />
        </label>
        {stack.version ? <p className={s.quiet}>The env file names {stack.version} now.</p> : null}
        <p>
          Orcargo checks the machine, backs up, migrates and starts the new version with the steps
          in orcargo.yaml. The stack may stop meanwhile. When it fails before the database can
          change, the old version starts again by itself.
        </p>
      </form>
    </Window>
  );
}

function RollbackWindow({
  stack,
  last,
  onClose,
  onOrder,
}: {
  stack: Stack;
  last: Attempt;
  onClose: () => void;
  onOrder: (order: Order) => Promise<void>;
}) {
  // An unfinished rollback goes on to where it was going.
  const to = last.kind === "rollback" ? last.to : last.from;
  const go = (database: "keep" | "restore" | null) => void onOrder({ do: "rollback", database });
  return (
    <Window title={`Go back to ${to}`} onClose={onClose}>
      {last.before === null ? (
        <>
          <p>The update never reached the database, so only the version changes.</p>
          <Button tone="danger" onClick={() => go(null)}>
            Go back to {to}
          </Button>
        </>
      ) : (
        <>
          <p>
            Going back changes the program, not the data. The update may have changed the database,
            so choose what happens to it.
          </p>
          <div className={s.choice}>
            <strong>Keep the database as it is now</strong>
            <p>Nothing is lost. Right only when {to} can work with the changed database.</p>
            <Button onClick={() => go("keep")}>Go back, keep the data</Button>
          </div>
          <div className={s.choice}>
            <strong>Put the database back to {moment(last.before)}</strong>
            <p>
              {stack.can_restore
                ? "Everything written since then is lost. Orcargo asks once more."
                : "Not possible here: orcargo.yaml has no `rollback.restore_database` steps."}
            </p>
            <Button tone="danger" disabled={!stack.can_restore} onClick={() => go("restore")}>
              Go back, lose what is newer
            </Button>
          </div>
        </>
      )}
    </Window>
  );
}
