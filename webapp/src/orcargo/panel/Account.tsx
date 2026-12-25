import { useState } from "react";
import { Callout } from "@/components/page/Callout";
import { Card } from "@/components/page/Card";
import { send } from "../api";
import s from "../page.module.css";
import { Button, Copy, moment, toScreen, Window } from "../parts";
import { useLook } from "../useLook";
import { ActWindow } from "./ActWindow";
import { Authenticator } from "./Authenticator";
import { CodeField, Field, NewPasswordFields, Problem, useSending } from "./fields";
import { RoleField } from "./People";
import { atLeast, type Role } from "./session";
import type { Key, Me } from "./types";

export function Account({ me, meChanged }: { me: Me; meChanged: () => void }) {
  const keys = useLook(() => send<Key[]>("keys", "GET"), 30_000);
  return (
    <>
      <h1 className={s.title}>My account</h1>
      <p>
        You are <strong>{me.name}</strong>, with the role of {me.role}.
      </p>
      {me.terminal_link_until !== null ? (
        <Callout tone="warn" title="A link made in a terminal for you still works" role="status">
          Until {moment(me.terminal_link_until)} somebody who has it can choose a new password for
          your account. Using it yourself ends it.
        </Callout>
      ) : null}
      <Card title="Password">
        <Password
          me={me}
          onChanged={() => {
            meChanged();
            keys.again();
          }}
        />
      </Card>
      <Card title="Authenticator app">
        <div className={s.form}>
          <Authenticator has={me.authenticator} onChanged={meChanged} />
        </div>
      </Card>
      <Sessions me={me} onChanged={meChanged} />
      <Keys me={me} keys={keys.seen?.value} problem={keys.problem} onChanged={keys.again} />
    </>
  );
}

function Password({ me, onChanged }: { me: Me; onChanged: () => void }) {
  const [old, setOld] = useState("");
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [code, setCode] = useState("");
  const [asksCode, setAsksCode] = useState(me.authenticator);
  /** The keys that stayed after the change; null before one. */
  const [stayed, setStayed] = useState<Key[] | null>(null);
  const sending = useSending();
  const own = stayed?.filter((key) => key.person === me.id) ?? [];
  return (
    <form
      className={s.form}
      onSubmit={sending.submit(async () => {
        setStayed(null);
        const answer = await send<{ keys: Key[] } | { needs: "code" }>("me/password", "POST", {
          old,
          new: password,
          code: code || undefined,
        });
        if ("needs" in answer) {
          setAsksCode(true);
          return;
        }
        setOld("");
        setPassword("");
        setAgain("");
        setCode("");
        setStayed(answer.keys);
        onChanged();
      })}
    >
      {/* For a password manager: whose password this is. */}
      <input type="text" autoComplete="username" value={me.name} readOnly hidden />
      <Field
        label="Password of now"
        type="password"
        value={old}
        onChange={(event) => setOld(event.target.value)}
        autoComplete="current-password"
        required
      />
      <NewPasswordFields
        label="New password"
        value={password}
        onChange={setPassword}
        again={again}
        onAgain={setAgain}
      />
      {asksCode ? <CodeField value={code} onChange={setCode} /> : null}
      <Problem state={sending} />
      {stayed ? (
        <Callout title="Your password is changed" role="status">
          You are signed out everywhere else.
          {own.length > 0 ? (
            <>
              {" "}
              Your {own.length === 1 ? "key still works" : `${own.length} keys still work`}:{" "}
              {own.map((key) => key.name).join(", ")}. End them below when the old password may have
              been seen.
            </>
          ) : null}
        </Callout>
      ) : null}
      <div className={s.actions}>
        <button type="submit" className={s.button} data-tone="main" disabled={sending.held}>
          Change the password
        </button>
      </div>
    </form>
  );
}

function Sessions({ me, onChanged }: { me: Me; onChanged: () => void }) {
  const [asking, setAsking] = useState(false);
  const others = me.sessions.filter((one) => !one.current).length;
  return (
    <Card title="Where you are signed in" flush>
      <ul className={s.rows}>
        {me.sessions.map((one) => (
          <li key={one.id} className={s.row}>
            <span className={s.what}>
              <span className={s.name}>{one.current ? "This browser" : "Another sign-in"}</span>
              <span className={s.quiet}>
                Since {moment(one.made)} · last used {moment(one.seen)}
              </span>
            </span>
          </li>
        ))}
      </ul>
      <div className={s.note}>
        <div className={s.actions}>
          <Button disabled={others === 0} onClick={() => setAsking(true)}>
            Sign out everywhere else
          </Button>
        </div>
      </div>
      {asking ? (
        <ActWindow
          title="Sign out everywhere else?"
          yes="Sign out"
          onClose={() => setAsking(false)}
          work={async () => {
            await send("me/sessions", "DELETE");
            setAsking(false);
            onChanged();
            toScreen();
          }}
        >
          <p>This browser stays signed in. Every other one has to sign in again.</p>
        </ActWindow>
      ) : null}
    </Card>
  );
}

function Keys({
  me,
  keys,
  problem,
  onChanged,
}: {
  me: Me;
  keys: Key[] | undefined;
  problem: string | null;
  onChanged: () => void;
}) {
  const [making, setMaking] = useState(false);
  const [made, setMade] = useState<{ key: string; ends: number } | null>(null);
  const [ending, setEnding] = useState<Key | null>(null);
  const may = atLeast(me.role, "operator");
  return (
    <Card
      title="Keys for programs"
      description="A program such as CI uses a key instead of a password. It reaches the stacks and the activity only."
      flush
      actions={may ? <Button onClick={() => setMaking(true)}>Make a key…</Button> : null}
    >
      {problem ? (
        <p className={s.empty} role="alert">
          {problem}
        </p>
      ) : null}
      {!may ? <p className={s.empty}>A viewer cannot make keys.</p> : null}
      {keys?.length === 0 ? <p className={s.empty}>There are no keys.</p> : null}
      {keys && keys.length > 0 ? (
        <ul className={s.rows}>
          {keys.map((key) => (
            <li key={key.id} className={s.row} aria-label={key.name}>
              <span className={s.what}>
                <span className={s.name}>
                  {key.name}
                  {key.person === me.id ? "" : ` · of ${key.person_name}`}
                </span>
                <span className={s.quiet}>
                  {key.role} · ends {moment(key.ends)} ·{" "}
                  {key.used === null ? "never used" : `last used ${moment(key.used)}`}
                </span>
              </span>
              <span className={s.actions}>
                <Button
                  aria-label={`End the key ${key.name} of ${key.person_name}`}
                  onClick={() => setEnding(key)}
                >
                  End…
                </Button>
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {making ? (
        <MakeKey
          onClose={() => setMaking(false)}
          onMade={(one) => {
            setMaking(false);
            setMade(one);
            onChanged();
          }}
        />
      ) : null}
      {made ? (
        <Window title="Your new key" onClose={() => setMade(null)}>
          <p>Keep it now: it is shown only once. It works until {moment(made.ends)}.</p>
          <Copy label="Key" value={made.key} />
        </Window>
      ) : null}
      {ending ? (
        <ActWindow
          title={`End the key ${ending.name}?`}
          yes="End it"
          danger
          onClose={() => setEnding(null)}
          work={async () => {
            await send(`keys/${ending.id}`, "DELETE");
            setEnding(null);
            onChanged();
            toScreen();
          }}
        >
          <p>Programs that use it get no answer any more. It cannot be brought back.</p>
        </ActWindow>
      ) : null}
    </Card>
  );
}

function MakeKey({
  onClose,
  onMade,
}: {
  onClose: () => void;
  onMade: (made: { key: string; ends: number }) => void;
}) {
  const [name, setName] = useState("");
  const [role, setRole] = useState<Role>("viewer");
  const [days, setDays] = useState("90");
  return (
    <ActWindow
      title="Make a key"
      yes="Make it"
      onClose={onClose}
      work={async () => {
        onMade(
          await send<{ key: string; ends: number }>("keys", "POST", {
            name,
            role,
            days: Number(days),
          }),
        );
      }}
    >
      <Field
        label="Name"
        value={name}
        onChange={(event) => setName(event.target.value)}
        autoComplete="off"
        maxLength={64}
        required
        hint="What uses it, such as ci."
        data-first
      />
      {/* A key is never more than an operator, and only an operator or more makes one. */}
      <RoleField value={role} onChange={setRole} roles={["viewer", "operator"]} />
      <Field
        label="Works for (days)"
        type="number"
        value={days}
        onChange={(event) => setDays(event.target.value)}
        min={1}
        max={365}
        step={1}
        required
      />
    </ActWindow>
  );
}
