import { useCallback, useEffect, useRef, useState } from "react";
import { ToneChip } from "@/components/desk/ToneChip";
import { Callout } from "@/components/page/Callout";
import { Card } from "@/components/page/Card";
import { api, type Stack, send } from "../api";
import { JobWindow } from "../JobWindow";
import s from "../page.module.css";
import { Button, Mark } from "../parts";
import { running, wrong } from "../report";
import { EVERY, StackView } from "../StackView";
import { type Look, useLook } from "../useLook";
import { ActWindow } from "./ActWindow";
import { AddressLink } from "./AddressLinks";
import { Field } from "./fields";
import { go, type Route } from "./route";
import { atLeast } from "./session";
import { type Address, addressesOf } from "./states";
import type { Me, Watch } from "./types";
import { Variables } from "./Variables";

/** Every stack, and at a glance which one is not well. */
export function Stacks({
  me,
  stacks,
  problems,
  addresses,
}: {
  me: Me;
  stacks: Look<Stack[]>;
  problems: Watch[] | undefined;
  addresses: Address[] | undefined;
}) {
  const all = stacks.seen?.value.filter((stack) => !stack.removed);
  // What each row found: what needs fixing comes first. Rows of the same kind keep the order of the list.
  const [ranks, setRanks] = useState<Record<number, number>>({});
  const [creating, setCreating] = useState<"image" | "catalogue">();
  const [created, setCreated] = useState<number>();
  const onRank = useCallback((number: number, rank: number) => {
    setRanks((was) => (was[number] === rank ? was : { ...was, [number]: rank }));
  }, []);
  const rankOf = (one: Stack) => ranks[one.number] ?? UNKNOWN;
  return (
    <>
      <h1 className={s.title}>Stacks</h1>
      {me.role === "owner" ? (
        <div className={s.bar}>
          <Button onClick={() => setCreating("image")}>New app from an image</Button>
          <Button onClick={() => setCreating("catalogue")}>New app from the catalogue</Button>
        </div>
      ) : null}
      {creating && me.role === "owner" ? (
        <NewApp
          kind={creating}
          onClose={() => setCreating(undefined)}
          onCreated={(number) => {
            setCreating(undefined);
            setCreated(number);
            stacks.again();
          }}
        />
      ) : null}
      {created !== undefined ? (
        <p role="status">
          {all?.some((stack) => stack.number === created)
            ? "App created. Open it and choose Start."
            : "App created. Waiting for the stack list to refresh."}
        </p>
      ) : null}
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
            {[...all]
              .sort((a, b) => rankOf(a) - rankOf(b))
              .map((one) => (
                <StackRow
                  key={one.number}
                  stack={one}
                  alerts={problems?.find((watch) => watch.number === one.number)?.problems.length}
                  onRank={onRank}
                  addresses={addressesOf(addresses, one.number)}
                  onGone={stacks.again}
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

function NewApp({
  kind,
  onClose,
  onCreated,
}: {
  kind: "image" | "catalogue";
  onClose: () => void;
  onCreated: (number: number) => void;
}) {
  const [name, setName] = useState("");
  const [image, setImage] = useState("");
  const [recipe, setRecipe] = useState("postgresql");
  return (
    <ActWindow
      title={kind === "image" ? "New app from an image" : "New app from the catalogue"}
      yes="Create app"
      onClose={onClose}
      work={async () => {
        const body = kind === "image" ? { name, image } : { name, recipe };
        const app = await send<{ number: number }>(`apps/${kind}`, "POST", body);
        onCreated(app.number);
      }}
    >
      <Field
        label="App name"
        value={name}
        onChange={(event) => setName(event.target.value)}
        maxLength={64}
        required
        autoFocus
      />
      {kind === "image" ? (
        <Field
          label="Image"
          value={image}
          onChange={(event) => setImage(event.target.value)}
          placeholder="nginx:1.28"
          maxLength={512}
          required
        />
      ) : (
        <label className={s.field}>
          App
          <select value={recipe} onChange={(event) => setRecipe(event.target.value)}>
            <option value="postgresql">PostgreSQL</option>
            <option value="mariadb">MariaDB</option>
            <option value="valkey">Valkey</option>
            <option value="uptime_kuma">Uptime Kuma</option>
            <option value="gitea">Gitea</option>
          </select>
        </label>
      )}
    </ActWindow>
  );
}

const BROKEN = 0;
const DOUBTFUL = 1;
const UNKNOWN = 2;
const WELL = 3;
const RANK = { fail: BROKEN, warn: DOUBTFUL, unknown: UNKNOWN, ok: WELL };

function StackRow({
  stack,
  alerts,
  onRank,
  addresses,
  onGone,
}: {
  stack: Stack;
  alerts: number | undefined;
  addresses: Address[];
  onRank: (number: number, rank: number) => void;
  onGone: () => void;
}) {
  const unusable = stack.problem !== undefined;
  const status = useLook(
    () => (unusable ? Promise.resolve(null) : api.status(stack.number)),
    EVERY,
  );
  const report = status.seen?.value;
  const old = status.problem !== null;
  // Somebody else took it off the list: read the list again, so that its row goes.
  const gone = useRef(onGone);
  gone.current = onGone;
  useEffect(() => {
    if (status.status === 404) gone.current();
  }, [status.status]);
  const rank = unusable || alerts ? BROKEN : report && !old ? RANK[report.outcome] : UNKNOWN;
  useEffect(() => onRank(stack.number, rank), [onRank, stack.number, rank]);
  return (
    <li className={`${s.row} ${s.opens}`} aria-label={`${stack.name} ${stack.environment}`}>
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
        {/* The link covers the whole row. */}
        <a className={s.stackLink} href={`#/stacks/${stack.number}`}>
          {stack.name} <span className={s.quiet}>{stack.environment}</span>
        </a>
        {unusable ? (
          <span className={`${s.quiet} ${s.why}`}>{stack.problem}</span>
        ) : (
          <>
            <span className={s.quiet}>
              {[stack.version, report && !old ? running(report) : null].filter(Boolean).join(" · ")}
            </span>
            <span className={s.quiet}>{old ? status.problem : report ? wrong(report) : null}</span>
          </>
        )}
        {addresses[0] ? (
          <span className={s.above}>
            <AddressLink one={addresses[0]} />
            {addresses.length > 1 ? (
              <span className={s.quiet}> and {addresses.length - 1} more</span>
            ) : null}
          </span>
        ) : null}
        {alerts ? (
          <span className={s.quiet}>
            The alerts see {alerts} {alerts === 1 ? "problem" : "problems"}.
          </span>
        ) : null}
      </span>
    </li>
  );
}

function TakeOff({ stack, onDone }: { stack: Stack; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <Card title="Take off the list">
      <div className={s.said}>
        <p>
          The stack leaves this page and its alerts stop. Nothing of the stack is touched: its
          containers, files and data stay as they are, and <code>orcargo stacks add</code> puts it
          back.
        </p>
        <div className={s.actions}>
          <Button onClick={() => setOpen(true)}>Take off the list…</Button>
        </div>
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
            <p>Nothing of the stack is touched.</p>
          </ActWindow>
        ) : null}
      </div>
    </Card>
  );
}

function RemoveApp({ stack }: { stack: Stack }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  return (
    <Card title="Remove app">
      <p>
        Orcargo must finish a final backup before it removes the containers. Files, backups and
        volumes are kept.
      </p>
      <Button
        onClick={() => {
          setName("");
          setOpen(true);
        }}
      >
        Remove app…
      </Button>
      {open ? (
        <ActWindow
          title="Remove app"
          yes="Back up and remove"
          danger
          onClose={() => setOpen(false)}
          work={async () => {
            const job = await send<{ id: number }>(`stacks/${stack.number}/remove`, "POST", {
              name,
            });
            setOpen(false);
            go(`stacks/${stack.number}/change/${job.id}`);
          }}
        >
          <p>Type {stack.name} to confirm.</p>
          <Field
            label="App name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            required
            autoFocus
          />
        </ActWindow>
      ) : null}
    </Card>
  );
}

/** One stack, with everything that the role of the person allows. */
export function StackPage({
  me,
  route,
  stacks,
  addresses,
  onTakenOff,
}: {
  me: Me;
  route: Extract<Route, { screen: "stack" }>;
  stacks: Look<Stack[]>;
  addresses: Address[] | undefined;
  onTakenOff: (number: number) => void;
}) {
  const stack = stacks.seen?.value.find((one) => one.number === route.number);
  const title = stack?.managed
    ? stack.name
    : stack
      ? `${stack.name}, ${stack.environment}`
      : "Stack";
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
      ) : stack.removed ? (
        <>
          <Callout tone="neutral" title="App removed">
            Its files, backups and volumes are still available on the host.
          </Callout>
          {route.change !== undefined && atLeast(me.role, "operator") ? (
            <JobWindow
              stack={stack.number}
              environment={stack.environment}
              only={route.change}
              onClose={() => go(`stacks/${stack.number}`)}
              onEnd={stacks.again}
            />
          ) : null}
        </>
      ) : stack.problem ? (
        <Callout tone="bad" title="This stack cannot be used" role="alert">
          <span className={s.why}>{stack.problem}</span>
        </Callout>
      ) : (
        <StackView
          key={`${stack.number}/${route.change ?? ""}`}
          number={stack.number}
          stack={stack}
          addresses={addressesOf(addresses, stack.number)}
          onChange={stacks.again}
          mayOperate={atLeast(me.role, "operator")}
          change={route.change}
          onChangeClosed={() => go(`stacks/${stack.number}`)}
        />
      )}
      {stack?.managed && !stack.problem && !stack.removed && me.role === "owner" ? (
        <>
          <Variables key={stack.number} number={stack.number} />
          <RemoveApp key={`remove/${stack.number}`} stack={stack} />
        </>
      ) : null}
      {stack && atLeast(me.role, "admin") ? (
        <TakeOff
          key={stack.number}
          stack={stack}
          onDone={() => {
            onTakenOff(stack.number);
            go("stacks");
          }}
        />
      ) : null}
    </>
  );
}
