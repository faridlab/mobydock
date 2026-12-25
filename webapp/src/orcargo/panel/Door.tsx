import { type ReactNode, useEffect, useState } from "react";
import { Callout } from "@/components/page/Callout";
import { answerOf, type Method, Refused, request } from "../api";
import s from "../page.module.css";
import { Button } from "../parts";
import type { Arrival } from "./arrival";
import { CodeField, Field, NewPasswordFields, Problem, useSending } from "./fields";
import {
  deviceToken,
  keepSession,
  type Role,
  type SessionStart,
  signInProblem,
  whileBusy,
} from "./session";

/** A request for one of the addresses that are for nobody. */
const open = async <T,>(path: string, body: unknown, method: Method = "POST") =>
  answerOf<T>(await request(path, method, null, body));

function Busy({ is }: { is: boolean }) {
  return is ? (
    <p className={s.quiet} role="status">
      The panel is busy. Trying again…
    </p>
  ) : null;
}

/** One form in the middle of the page, before anybody is signed in. */
function Door({ title, children }: { title: string; children: ReactNode }) {
  useEffect(() => {
    document.title = `${title} · Orcargo`;
  }, [title]);
  return (
    <main className={s.page}>
      <div className={s.keyForm}>
        <h1 className={s.title}>{title}</h1>
        {children}
      </div>
    </main>
  );
}

export function SignIn({ ended, onIn }: { ended: boolean; onIn: () => void }) {
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [asksCode, setAsksCode] = useState(false);
  const [busy, setBusy] = useState(false);
  const sending = useSending();
  return (
    <Door title="Sign in to Orcargo">
      {ended ? (
        <Callout role="status" title="You are signed out">
          Sign in again to go on where you were.
        </Callout>
      ) : null}
      <form
        className={s.form}
        onSubmit={sending.submit(async () => {
          const answer = await whileBusy(
            () =>
              open<SessionStart | { needs: "code" }>("session", {
                name,
                password,
                code: code || undefined,
                device: deviceToken() || undefined,
              }),
            setBusy,
          );
          if ("needs" in answer) {
            setAsksCode(true);
            return;
          }
          keepSession(answer);
          onIn();
        })}
      >
        <Field
          label="Name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          autoComplete="username"
          autoCapitalize="none"
          maxLength={64}
          required
          autoFocus
        />
        <Field
          label="Password"
          type="password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          autoComplete="current-password"
          required
        />
        {asksCode ? <CodeField value={code} onChange={setCode} asked /> : null}
        <Busy is={busy} />
        <Problem state={sending} />
        <button type="submit" className={s.button} data-tone="main" disabled={sending.held}>
          {sending.sending ? "Signing in…" : "Sign in"}
        </button>
      </form>
      <p className={s.quiet}>
        No password any more? Ask an admin for a link, or run <code>orcargo reset-password</code>{" "}
        with your name on the machine.
      </p>
    </Door>
  );
}

/** Nobody has an account, and this page was not opened with the link that makes the first one. */
export function NoAccountYet() {
  return (
    <Door title="Nobody has an account yet">
      <p>
        On the machine where Orcargo runs, run <code>orcargo setup-link</code> and open the link
        that it shows. It makes the account of the owner.
      </p>
    </Door>
  );
}

interface Look {
  kind: "invitation" | "reset" | "first_owner";
  name: string | null;
  role: Role;
}

/** Somebody came with a link: the first account, or a password for an account that somebody made. */
export function Arrive({
  arrival,
  onIn,
  onLeave,
}: {
  arrival: Arrival;
  onIn: () => void;
  onLeave: () => void;
}) {
  const [look, setLook] = useState<Look | null>(null);
  const [dead, setDead] = useState(false);
  const [unread, setUnread] = useState<string | null>(null);
  const [tries, setTries] = useState(0);
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const sending = useSending();

  // biome-ignore lint/correctness/useExhaustiveDependencies: `tries` asks once more
  useEffect(() => {
    let gone = false;
    setUnread(null);
    whileBusy(
      () => open<Look>("link/look", { code: arrival.code }),
      (is) => !gone && setBusy(is),
      true,
    )
      .then((found) => !gone && setLook(found))
      .catch((error) => {
        if (gone) return;
        if (error instanceof Refused && error.status === 410) setDead(true);
        else setUnread(signInProblem(error));
      });
    return () => {
      gone = true;
    };
  }, [arrival, tries]);

  if (dead) {
    return (
      <Door title="This link does not work">
        <p>
          A link works once, and only for a while. This one was used, is too old, or was replaced.
        </p>
        <p>If you just chose a password with it, it may be set already: try to sign in with it.</p>
        {arrival.kind === "setup" ? (
          <p>
            For a new one, run <code>orcargo setup-link</code> on the machine. When there is an
            account already, sign in instead.
          </p>
        ) : (
          <p>
            Ask who gave it to you for a new one, or run <code>orcargo reset-password</code> with
            your name on the machine.
          </p>
        )}
        <Button onClick={onLeave}>Go to sign-in</Button>
      </Door>
    );
  }
  if (!look) {
    return (
      <Door title="Looking at your link">
        {unread ? (
          <>
            <Callout tone="bad" title="The link cannot be looked at now" role="alert">
              {unread}
            </Callout>
            <Button onClick={() => setTries((was) => was + 1)}>Try again</Button>
          </>
        ) : (
          <>
            <p role="status">One moment…</p>
            <Busy is={busy} />
          </>
        )}
      </Door>
    );
  }
  const first = look.kind === "first_owner";
  return (
    <Door
      title={
        first
          ? "Make the first account"
          : look.kind === "reset"
            ? "Choose a new password"
            : "Choose your password"
      }
    >
      <p>
        {first
          ? "This account is the owner: it may do everything here, and invite the others."
          : look.kind === "reset"
            ? `For ${look.name}. It ends your old password, your authenticator app, your keys and every place where you are signed in.`
            : `You were invited as ${look.name}, with the role of ${look.role}.`}
      </p>
      <form
        className={s.form}
        onSubmit={sending.submit(async () => {
          try {
            keepSession(
              await whileBusy(
                () =>
                  first
                    ? open<SessionStart>("setup", { code: arrival.code, name, password })
                    : open<SessionStart>("link", { code: arrival.code, password }),
                setBusy,
              ),
            );
          } catch (error) {
            if (error instanceof Refused && error.status === 410) {
              setDead(true);
              return;
            }
            throw error;
          }
          onIn();
        })}
      >
        {first ? (
          <Field
            label="Name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            autoComplete="username"
            autoCapitalize="none"
            maxLength={64}
            pattern="[A-Za-z0-9._+@\-]+"
            title="Letters, digits and . _ - + @"
            hint="Letters, digits and . _ - + @. Capital letters count as small ones."
            required
            autoFocus
          />
        ) : (
          <Field label="Your name" value={look.name ?? ""} autoComplete="username" readOnly />
        )}
        <NewPasswordFields
          value={password}
          onChange={setPassword}
          again={again}
          onAgain={setAgain}
          first={!first}
        />
        <Busy is={busy} />
        <Problem state={sending} />
        <button type="submit" className={s.button} data-tone="main" disabled={sending.held}>
          {first ? "Make the account" : "Save and sign in"}
        </button>
      </form>
      <Button onClick={onLeave}>Not now</Button>
    </Door>
  );
}
