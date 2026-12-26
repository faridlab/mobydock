import { type ReactNode, useEffect, useId, useState } from "react";
import { ToneChip } from "@/components/desk/ToneChip";
import { Callout } from "@/components/page/Callout";
import { Card } from "@/components/page/Card";
import { problemOf, type Stack, send } from "../api";
import s from "../page.module.css";
import { Button, Copy, toScreen, Window } from "../parts";
import type { Look } from "../useLook";
import { ActWindow } from "./ActWindow";
import { AddressLink } from "./AddressLinks";
import { Field, Problem, useSending } from "./fields";
import { isLocal, readName, unserved, WRONG, wrongName } from "./name";
import { atLeast } from "./session";
import { type Address, type DnsRecord, type Names, type Service, stateOf } from "./states";
import type { Me } from "./types";

const INSTALL = "orcargo gateway install";

/** What a person says in a terminal when it cannot be told that a name leads here. */
const leadsHere = (one: Address) =>
  `orcargo gateway add ${one.stack.number} ${one.name} --service ${one.service} --port ${one.port} --leads-here`;

type Act = { what: "add" } | { what: "remove" | "give"; one: Address };

/** What a change answers: what happens next. */
interface Kept {
  next: string;
}

/** A look answers with the list, and says when DNS was asked too lately to be asked again. */
type Looked = Names & { dns_again_in_seconds?: number };

const called = (one: { name: string; environment: string }) => `${one.name} ${one.environment}`;

/** Every address of every stack, and the gateway that serves them. */
export function Addresses({
  me,
  look,
  stacks,
}: {
  me: Me;
  look: Look<Names>;
  stacks: Stack[] | undefined;
}) {
  const [act, setAct] = useState<Act | null>(null);
  const [said, setSaid] = useState<{ title: string; next: string } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const admin = atLeast(me.role, "admin");
  const operator = atLeast(me.role, "operator");
  const names = look.seen?.value;
  const done = (title: string, kept: Kept) => {
    setAct(null);
    setSaid({ title, next: kept.next });
    look.again();
  };
  const lookAt = async (one: Address) => {
    setProblem(null);
    setSaid(null);
    try {
      const looked = await send<Looked>(`addresses/${one.id}/look`, "POST");
      const wait = looked.dns_again_in_seconds;
      if (wait !== undefined) {
        setSaid({
          title: `Looked at ${one.name}`,
          next: `DNS was asked less than a minute ago, and is not asked again for ${wait} s.`,
        });
      }
    } catch (error) {
      setProblem(problemOf(error));
    }
    look.again();
  };

  return (
    <>
      <div className={s.bar}>
        <h1 className={s.title}>Addresses</h1>
        <div className={s.actions}>
          <Button onClick={look.again} disabled={look.looking}>
            {look.looking ? "Looking…" : "Look again"}
          </Button>
          {admin ? (
            <Button
              id="add-address"
              tone="main"
              disabled={!names}
              onClick={() => {
                setSaid(null);
                setAct({ what: "add" });
              }}
            >
              Add an address…
            </Button>
          ) : null}
        </div>
      </div>
      {look.problem ? (
        <Callout tone="bad" title="This may no longer be true" role="alert">
          {look.problem}
        </Callout>
      ) : null}
      {problem ? (
        <Callout tone="bad" title="That did not work" role="alert">
          {problem}
        </Callout>
      ) : null}
      {said ? (
        <Callout title={said.title} role="status">
          {said.next}
        </Callout>
      ) : null}
      {names?.seen_seconds_ago !== undefined ? (
        <p className={s.quiet}>
          {names.seen_seconds_ago < 5 ? "Seen just now" : `Seen ${names.seen_seconds_ago} s ago`}
          {names.before_a_change
            ? ". This list is from before the last change, and is looked at again in a moment."
            : null}
        </p>
      ) : null}
      {names ? <Gateway names={names} /> : null}
      {names?.notes.map((note) => (
        <Callout key={note} tone="warn" title="Something to do" role="status">
          {note}
        </Callout>
      ))}
      {names && names.addresses.length === 0 ? (
        <Card title="No address yet">
          <p>
            A stack gets one from <code>routes</code> in its orcargo.yaml, from{" "}
            <code>orcargo gateway add</code> in a terminal, or here by an admin.
          </p>
        </Card>
      ) : null}
      {names && names.addresses.length > 0 ? (
        <Card flush aria-label="Addresses">
          <ul className={s.rows}>
            {names.addresses.map((one) => (
              <Row key={`${one.name}/${one.stack.number}`} one={one} admin={admin}>
                {admin && one.state === "name_free" ? (
                  <Button
                    aria-label={`Give ${one.name} to ${called(one.stack)}`}
                    onClick={() => setAct({ what: "give", one })}
                  >
                    Give it to {called(one.stack)}…
                  </Button>
                ) : null}
                {operator && one.id !== undefined && one.state !== "works" ? (
                  <Button aria-label={`Look at ${one.name} again`} onClick={() => void lookAt(one)}>
                    Look again
                  </Button>
                ) : null}
                {admin && one.id !== undefined ? (
                  <Button
                    aria-label={`Remove ${one.name} of ${called(one.stack)}`}
                    onClick={() => setAct({ what: "remove", one })}
                  >
                    Remove…
                  </Button>
                ) : null}
              </Row>
            ))}
          </ul>
        </Card>
      ) : null}
      {!names && !look.problem ? (
        <p className={s.quiet} role="status">
          One moment…
        </p>
      ) : null}

      {act?.what === "add" && names ? (
        <AddWindow
          names={names}
          stacks={(stacks ?? []).filter((one) => one.problem === undefined)}
          onClose={() => setAct(null)}
          onDone={done}
        />
      ) : act?.what === "remove" ? (
        <ActWindow
          title={`Remove ${act.one.name}?`}
          yes="Remove"
          danger
          onClose={() => setAct(null)}
          work={async () => {
            const kept = await send<Kept>(`addresses/${act.one.id}`, "DELETE");
            done(`Removed ${act.one.name}`, kept);
            toScreen("#add-address");
          }}
        >
          <p>
            The name no longer leads to {called(act.one.stack)}. Nothing of the stack is touched:
            its containers, files and data stay as they are.
          </p>
        </ActWindow>
      ) : act?.what === "give" ? (
        <ActWindow
          title={`Give ${act.one.name} to ${called(act.one.stack)}?`}
          yes="Give it"
          onClose={() => setAct(null)}
          work={async () => {
            const body = { stack: act.one.stack.number, name: act.one.name };
            const kept = await send<Kept>("addresses/give", "POST", body);
            done(`${called(act.one.stack)} has ${act.one.name} now`, kept);
            toScreen("#add-address");
          }}
        >
          <p>
            Visitors of this name reach {act.one.service}, port {act.one.port}, of that stack.
          </p>
        </ActWindow>
      ) : null}
    </>
  );
}

function Row({ one, admin, children }: { one: Address; admin: boolean; children: ReactNode }) {
  const { word, tone, todo } = stateOf(one);
  // A name that is another stack's, or nobody's, is not a link: it would lead elsewhere.
  const link = !["name_taken", "name_free", "too_many"].includes(one.state);
  return (
    <li className={s.row} aria-label={`${one.name}, ${called(one.stack)}`}>
      <span className={s.mark}>
        <ToneChip tone={tone}>{word}</ToneChip>
      </span>
      <span className={s.what}>
        <span className={s.name}>
          {link ? <AddressLink one={{ ...one, state: "works" }} /> : one.name}
        </span>
        {one.decoded ? <span className={s.quiet}>The name reads {one.decoded}</span> : null}
        <span className={s.quiet}>
          <a className={s.alertLink} href={`#/stacks/${one.stack.number}`}>
            {called(one.stack)}
          </a>{" "}
          · {one.service}, port {one.port}
        </span>
        {todo ? <span className={s.quiet}>{todo}</span> : null}
        {/* For a name that is not served, the program says the same as the line above. */}
        {one.detail && one.state !== "not_served" ? (
          <span className={`${s.quiet} ${s.why}`}>{one.detail}</span>
        ) : null}
        {one.certificate ? <span className={s.quiet}>Certificate: {one.certificate}</span> : null}
        {one.record?.map((record) => (
          <ToMake key={record.type} record={record} />
        ))}
        {admin && one.state === "dns_unknown" ? (
          <Copy long label="If it does lead here, run" value={leadsHere(one)} />
        ) : null}
        {one.from === "settings_file" ? (
          <span className={s.quiet}>
            From the settings file of the stack: change it there, under routes.
          </span>
        ) : null}
      </span>
      <span className={s.actions}>{children}</span>
    </li>
  );
}

/** A DNS record to make: what goes into each field of the provider's form, and a button that copies it alone. */
function ToMake({ record }: { record: DnsRecord }) {
  const { type, name, value } = record;
  return (
    <fieldset className={s.record}>
      <legend>Record to make: type {type}</legend>
      <Copy long label="Name" value={name} />
      {value === undefined ? (
        <span className={s.quiet}>
          Value: the public {type === "AAAA" ? "IPv6 " : ""}address of this machine, or of its
          router. The panel does not know it.
        </span>
      ) : (
        <Copy long label="Value" value={value} />
      )}
    </fieldset>
  );
}

const GATEWAY: Record<string, { word: string; tone: "good" | "warn" | "crit" | "neutral" }> = {
  running: { word: "Running", tone: "good" },
  not_installed: { word: "Not installed", tone: "warn" },
  stopped: { word: "Stopped", tone: "crit" },
  missing: { word: "Gone", tone: "crit" },
  foreign: { word: "Not ours", tone: "crit" },
  unknown: { word: "Not known", tone: "neutral" },
};

/** How the gateway itself stands, and what to run when it does not. */
function Gateway({ names }: { names: Names }) {
  const { state, port, public: isPublic, https_port: https, current } = names.gateway;
  const { refused, detail } = names.gateway;
  const { word, tone } = GATEWAY[state] ?? { word: state.replaceAll("_", " "), tone: "warn" };
  const install = ["not_installed", "stopped", "missing"].includes(state) || current === false;
  const words: Record<string, string> = {
    running: isPublic
      ? `The gateway is public: it serves the names on ports ${port} and ${https} of every address of this machine.`
      : `The gateway serves the names on port ${port} of this machine.`,
    not_installed:
      "There is no gateway, so no address answers. It is installed in a terminal only: it opens ports of the machine. With --public it serves public names.",
    stopped: "The gateway is there and does not run.",
    missing: "The gateway was installed and is not there any more.",
    foreign: "A container called orcargo-gateway is not this panel's gateway. It is left alone.",
    unknown: "Docker could not be asked about the gateway.",
  };
  return (
    <Card title="Gateway">
      <div className={s.said}>
        <p className={s.summary}>
          <ToneChip tone={tone}>{word}</ToneChip>
          <span>{words[state] ?? "The panel does not know this state."}</span>
        </p>
        {current === false ? <p>A newer version of the gateway is ready.</p> : null}
        {detail ? <p className={`${s.quiet} ${s.why}`}>{detail}</p> : null}
        {refused ? (
          <p className={`${s.quiet} ${s.why}`}>
            It refused the last configuration and keeps the one before: {refused}
          </p>
        ) : null}
        {install ? (
          <div className={s.command}>
            <Copy
              label="Run this in a terminal of the machine, as the user the panel runs as"
              value={isPublic ? `${INSTALL} --public` : INSTALL}
            />
          </div>
        ) : null}
      </div>
    </Card>
  );
}

/** A new address: a stack and a service from what is there, a port, and a name. */
function AddWindow({
  names,
  stacks,
  onClose,
  onDone,
}: {
  names: Names;
  stacks: Stack[];
  onClose: () => void;
  onDone: (title: string, kept: Kept) => void;
}) {
  const [stack, setStack] = useState(stacks[0]?.number);
  const [services, setServices] = useState<{ of: number; all: Service[] } | null>(null);
  const [unread, setUnread] = useState<string | null>(null);
  const [service, setService] = useState("");
  // What was typed; until then the port that the Compose file names is proposed.
  const [port, setPort] = useState<string | null>(null);
  const [name, setName] = useState("");
  const about = useId();
  const sending = useSending();

  useEffect(() => {
    if (stack === undefined) return;
    let gone = false;
    setServices(null);
    setUnread(null);
    setService("");
    send<Service[]>(`stacks/${stack}/services`, "GET")
      .then((all) => !gone && setServices({ of: stack, all }))
      .catch((error) => !gone && setUnread(problemOf(error)));
    return () => {
      gone = true;
    };
  }, [stack]);

  const offered = services?.of === stack ? services.all : [];
  const chosen =
    offered.find((one) => one.name === service && !one.on_host) ??
    offered.find((one) => !one.on_host);
  const shownPort = port ?? String(chosen?.ports[0] ?? "");
  // Before there is a gateway, either kind of name can be meant.
  const open =
    names.gateway.state === "not_installed" ? undefined : (names.gateway.public ?? false);
  const wrong = name ? wrongOf(names, name, stack, open) : null;
  const example = open ? "shop.example.com" : "shop.localhost";
  const hint =
    open === undefined
      ? "A name that ends in .localhost is for this machine only. Any other needs a public gateway."
      : open
        ? "A full name whose DNS records you can change, such as shop.example.com."
        : "A name that ends in .localhost, for this machine only.";

  const add = sending.submit(async () => {
    if (stack === undefined || !chosen) return;
    const body = { stack, name: readName(name), service: chosen.name, port: Number(shownPort) };
    const kept = await send<Kept>("addresses", "POST", body);
    onDone(`Added ${body.name}`, kept);
  });

  return (
    <Window
      title="Add an address"
      onClose={onClose}
      footer={
        <button
          type="submit"
          form="address"
          className={s.button}
          data-tone="main"
          disabled={sending.held || !chosen}
        >
          Add
        </button>
      }
    >
      {stacks.length === 0 ? (
        <p>No stack of the list can be used now.</p>
      ) : (
        <form id="address" className={s.form} onSubmit={add}>
          <label className={s.field}>
            <span>Stack</span>
            <select
              data-first
              value={stack}
              onChange={(event) => {
                setStack(Number(event.target.value));
                setPort(null);
              }}
            >
              {stacks.map((one) => (
                <option key={one.number} value={one.number}>
                  {called(one)}
                </option>
              ))}
            </select>
          </label>
          <label className={s.field}>
            <span>Service</span>
            <select
              value={chosen?.name ?? ""}
              disabled={!chosen}
              onChange={(event) => {
                setService(event.target.value);
                setPort(null);
              }}
            >
              {offered.map((one) => (
                <option key={one.name} value={one.name} disabled={one.on_host}>
                  {one.name}
                  {one.on_host ? " (on the network of the host)" : ""}
                </option>
              ))}
            </select>
          </label>
          {unread ? (
            <Callout tone="bad" title="The services cannot be read" role="alert">
              {unread}
            </Callout>
          ) : null}
          <Field
            label="Port inside the container"
            hint="The one the app listens on. It does not have to be published."
            type="number"
            inputMode="numeric"
            min={1}
            max={65535}
            required
            value={shownPort}
            onChange={(event) => setPort(event.target.value)}
          />
          <div className={s.field}>
            <label className={s.field}>
              <span>Name</span>
              <input
                value={name}
                onChange={(event) => setName(event.target.value.trim())}
                placeholder={example}
                required
                autoCapitalize="none"
                autoComplete="off"
                spellCheck={false}
                aria-describedby={about}
                aria-invalid={wrong !== null}
                // The browser shows this and does not send the form.
                ref={(input) => input?.setCustomValidity(wrong ?? "")}
              />
            </label>
            <span id={about} className={wrong ? s.wrong : s.quiet} role="status">
              {wrong ?? hint}
            </span>
          </div>
          {name && !wrong && !isLocal(name) ? (
            <Callout tone="warn" title="This is a public name" role="status">
              It must lead to this server: make its DNS record where the domain is. Once it does, a
              certificate is asked for, and the name is written in the public logs of certificates,
              which anybody can read.
            </Callout>
          ) : null}
          {names.gateway.state === "not_installed" ? (
            <p className={s.quiet}>
              There is no gateway yet: the address is kept, and answers once one is installed.
            </p>
          ) : null}
          <Problem state={sending} />
        </form>
      )}
    </Window>
  );
}

/** Why this name cannot be added for this stack, as far as the page knows. */
function wrongOf(
  names: Names,
  written: string,
  stack: number | undefined,
  open: boolean | undefined,
): string | null {
  const wrong = wrongName(written);
  if (wrong) return WRONG[wrong];
  const why = open === undefined ? null : unserved(written, open);
  if (why) return why;
  const same = names.addresses.filter((one) => one.name === readName(written));
  if (same.some((one) => one.stack.number === stack))
    return "This stack has or asks for it already.";
  if (same.some((one) => one.state === "name_free")) {
    return "This name is free and waits for a stack. Give it to one on its row.";
  }
  const holder = same.find((one) => one.state !== "name_taken" && one.state !== "too_many");
  return holder ? `${called(holder.stack)} has this name already.` : null;
}
