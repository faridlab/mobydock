import { useEffect, useState } from "react";
import { ToneChip } from "@/components/desk/ToneChip";
import { Callout } from "@/components/page/Callout";
import { Card } from "@/components/page/Card";
import { api, type Stack, send } from "../api";
import s from "../page.module.css";
import { Button, Mark } from "../parts";
import { summary } from "../report";
import { EVERY, StackView } from "../StackView";
import { type Look, useLook } from "../useLook";
import { ActWindow } from "./ActWindow";
import { go, type Route } from "./route";
import { atLeast } from "./session";
import type { Me, Watch } from "./types";

/** Every stack, and at a glance which one is not well. */
export function Stacks({
  me,
  stacks,
  problems,
}: {
  me: Me;
  stacks: Look<Stack[]>;
  problems: Watch[] | undefined;
}) {
  const all = stacks.seen?.value;
  return (
    <>
      <h1 className={s.title}>Stacks</h1>
      {stacks.problem ? (
        <Callout tone="bad" title="This may no longer be true" role="alert">
          {stacks.problem}
        </Callout>
      ) : null}
      {all?.length === 0 ? (
        <Card title="No stacks yet">
          <p>
            A stack is added in a terminal of the machine, with{" "}
            <code>orcargo stacks add &lt;folder&gt;:&lt;environment&gt;</code>.
          </p>
        </Card>
      ) : null}
      {all && all.length > 0 ? (
        <Card flush aria-label="Stacks">
          <ul className={s.rows}>
            {all.map((one) => (
              <StackRow
                key={one.number}
                me={me}
                stack={one}
                alerts={problems?.find((watch) => watch.number === one.number)?.problems.length}
                onTakenOff={stacks.again}
              />
            ))}
          </ul>
        </Card>
      ) : null}
      {!all && !stacks.problem ? (
        <p className={s.quiet} role="status">
          One moment…
        </p>
      ) : null}
    </>
  );
}

function StackRow({
  me,
  stack,
  alerts,
  onTakenOff,
}: {
  me: Me;
  stack: Stack;
  alerts: number | undefined;
  onTakenOff: () => void;
}) {
  const unusable = stack.problem !== undefined;
  const status = useLook(
    () => (unusable ? Promise.resolve(null) : api.status(stack.number)),
    EVERY,
  );
  const report = status.seen?.value;
  const old = status.problem !== null;
  return (
    <li className={s.row} aria-label={`${stack.name} ${stack.environment}`}>
      <span className={s.mark}>
        {unusable ? (
          <ToneChip tone="crit">Cannot be used</ToneChip>
        ) : old ? (
          <ToneChip>{report ? "Old" : "Not checked"}</ToneChip>
        ) : report ? (
          <Mark outcome={report.outcome} />
        ) : (
          <ToneChip>Looking…</ToneChip>
        )}
      </span>
      <span className={s.what}>
        <a className={s.stackLink} href={`#/stacks/${stack.number}`}>
          {stack.name} <span className={s.quiet}>{stack.environment}</span>
        </a>
        {unusable ? (
          <span className={`${s.quiet} ${s.why}`}>{stack.problem}</span>
        ) : (
          <span className={s.quiet}>
            {[stack.version, old ? status.problem : report ? summary(report) : null]
              .filter(Boolean)
              .join(" · ")}
          </span>
        )}
        {alerts ? (
          <a className={s.alertLink} href="#/problems">
            The alerts see {alerts} {alerts === 1 ? "problem" : "problems"}
          </a>
        ) : null}
      </span>
      {atLeast(me.role, "admin") ? <TakeOff stack={stack} onDone={onTakenOff} /> : null}
    </li>
  );
}

function TakeOff({ stack, onDone }: { stack: Stack; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <span className={s.actions}>
      <Button
        aria-label={`Take ${stack.name} ${stack.environment} off the list`}
        onClick={() => setOpen(true)}
      >
        Take off the list…
      </Button>
      {open ? (
        <ActWindow
          title={`Take ${stack.name}, ${stack.environment} off the list?`}
          yes="Take it off"
          danger
          onClose={() => setOpen(false)}
          work={async () => {
            await send(`stacks/${stack.number}`, "DELETE");
            setOpen(false);
            onDone();
          }}
        >
          <p>
            It leaves this page and its alerts stop. Nothing of the stack is touched: its
            containers, files and data stay as they are, and <code>orcargo stacks add</code> puts it
            back.
          </p>
        </ActWindow>
      ) : null}
    </span>
  );
}

/** One stack, with everything that the role of the person allows. */
export function StackPage({
  me,
  route,
  stacks,
}: {
  me: Me;
  route: Extract<Route, { screen: "stack" }>;
  stacks: Look<Stack[]>;
}) {
  const stack = stacks.seen?.value.find((one) => one.number === route.number);
  const title = stack ? `${stack.name}, ${stack.environment}` : "Stack";
  useEffect(() => {
    if (!stack || stack.problem) document.title = `${title} · Orcargo`;
  }, [title, stack]);
  return (
    <>
      <p>
        <a className={s.back} href="#/stacks">
          All stacks
        </a>
      </p>
      <h1 className={s.title}>{title}</h1>
      {!stack ? (
        <p className={s.quiet} role="status">
          {stacks.seen
            ? "There is no stack with this number on the list."
            : (stacks.problem ?? "One moment…")}
        </p>
      ) : stack.problem ? (
        <Callout tone="bad" title="This stack cannot be used" role="alert">
          <span className={s.why}>{stack.problem}</span>
        </Callout>
      ) : (
        <StackView
          key={stack.number}
          number={stack.number}
          stack={stack}
          onChange={stacks.again}
          mayOperate={atLeast(me.role, "operator")}
          change={route.change}
          onChangeClosed={() => go(`stacks/${stack.number}`)}
        />
      )}
    </>
  );
}
