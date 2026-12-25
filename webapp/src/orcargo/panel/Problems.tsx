import { ToneChip } from "@/components/desk/ToneChip";
import { Callout } from "@/components/page/Callout";
import { Card } from "@/components/page/Card";
import s from "../page.module.css";
import { Button, moment } from "../parts";
import { hiddenOnce } from "../report";
import type { Look } from "../useLook";
import type { Watch } from "./types";

const WATCH = {
  on: "Watched.",
  behind: "Watching is behind: what is shown here may be old.",
  paused: "A change runs: alerts wait for its end.",
  off: "Nobody watches it now, so nothing is known.",
  unset: "Not watched: its orcargo.yaml has no `watch` part.",
};

/** The word for a stack. Only one that was looked at in time and has no problem is well. */
function state(one: Watch): { word: string; tone: "good" | "warn" | "crit" | "neutral" } {
  if (one.problems.length > 0) return { word: "Fix this", tone: "crit" };
  if (one.watch === "behind") return { word: "Old", tone: "warn" };
  if (one.watch === "on" && one.looked !== null) return { word: "No problem", tone: "good" };
  if (one.watch === "unset") return { word: "Not watched", tone: "neutral" };
  return { word: "Not known", tone: "neutral" };
}

/** What the alerts see now. */
export function Problems({ look }: { look: Look<Watch[]> }) {
  const all = look.seen?.value;
  return (
    <>
      <div className={s.bar}>
        <h1 className={s.title}>Problems</h1>
        <Button onClick={look.again} disabled={look.looking}>
          {look.looking ? "Looking…" : "Look again"}
        </Button>
      </div>
      {look.problem ? (
        <Callout tone="bad" title="This may no longer be true" role="alert">
          {look.problem}
        </Callout>
      ) : null}
      {all?.length === 0 ? <p className={s.quiet}>There are no stacks to watch.</p> : null}
      {all?.map((one) => {
        const { word, tone } = state(one);
        const say = hiddenOnce();
        const why = say(one.why, one.watch !== "on");
        return (
          <Card
            key={one.number}
            flush
            aria-label={`${one.name} ${one.environment}`}
            title={
              <a className={s.stackLink} href={`#/stacks/${one.number}`}>
                {one.name} <span className={s.quiet}>{one.environment}</span>
              </a>
            }
            actions={
              <ToneChip tone={look.problem ? "neutral" : tone}>
                {look.problem ? "Old" : word}
              </ToneChip>
            }
          >
            <div className={s.note}>
              <p>{WATCH[one.watch]}</p>
              {why ? <p className={`${s.quiet} ${s.why}`}>{why}</p> : null}
              {one.watch !== "unset" ? (
                <p className={s.quiet}>
                  {one.looked === null ? "Never looked at." : `Last look: ${moment(one.looked)}.`}
                  {one.waiting > 0
                    ? ` ${one.waiting} ${one.waiting === 1 ? "message waits" : "messages wait"} to be sent.`
                    : ""}
                </p>
              ) : null}
            </div>
            {one.problems.length > 0 ? (
              <ul className={s.rows}>
                {one.problems.map((problem) => (
                  <li key={problem.label} className={s.row}>
                    <span className={s.what}>
                      <span className={s.name}>{problem.label}</span>
                      <span className={s.quiet}>{say(problem.detail, true)}</span>
                      <span className={s.quiet}>Since {moment(problem.since)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
          </Card>
        );
      })}
      {!all && !look.problem ? (
        <p className={s.quiet} role="status">
          One moment…
        </p>
      ) : null}
    </>
  );
}
