import { useState } from "react";
import { send } from "../api";
import s from "../page.module.css";
import { Button, Window } from "../parts";
import { CodeField, Problem, useSending } from "./fields";
import { Qr } from "./Qr";

interface Begun {
  /** What to type into the app. */
  secret: string;
  /** The same for a camera. */
  address: string;
}

/** Sets up an authenticator app, or takes it away. */
export function Authenticator({ has, onChanged }: { has: boolean; onChanged: () => void }) {
  const [begun, setBegun] = useState<Begun | null>(null);
  const [code, setCode] = useState("");
  const [removing, setRemoving] = useState(false);
  const sending = useSending();

  if (has) {
    return (
      <>
        <p>Signing in asks for a code of your app, beside the password.</p>
        <div className={s.actions}>
          <Button onClick={() => setRemoving(true)}>Take it away…</Button>
        </div>
        {removing ? (
          <Window
            title="Take your authenticator app away?"
            onClose={() => setRemoving(false)}
            footer={
              <Button
                tone="danger"
                disabled={sending.held}
                onClick={() =>
                  void sending.submit(async () => {
                    await send("me/authenticator", "DELETE");
                    setRemoving(false);
                    onChanged();
                  })()
                }
              >
                Take it away
              </Button>
            }
          >
            <p>After this your password alone signs you in.</p>
            <Problem state={sending} />
          </Window>
        ) : null}
      </>
    );
  }
  if (!begun) {
    return (
      <>
        <p>
          With an authenticator app on your phone, signing in also asks for a code of the app, so a
          password alone is not enough.
        </p>
        <Problem state={sending} />
        <div className={s.actions}>
          <Button
            tone="main"
            disabled={sending.held}
            onClick={() =>
              void sending.submit(async () => {
                setBegun(await send<Begun>("me/authenticator", "POST", {}));
              })()
            }
          >
            Set up an authenticator app
          </Button>
        </div>
      </>
    );
  }
  return (
    <form
      className={s.form}
      onSubmit={sending.submit(async () => {
        await send("me/authenticator", "POST", { code });
        setBegun(null);
        setCode("");
        onChanged();
      })}
    >
      <p>1. Scan this picture with the app.</p>
      <Qr text={begun.address} label="Picture for your authenticator app" />
      <p>Or type these letters into it:</p>
      <p className={s.secret}>{begun.secret.match(/.{1,4}/g)?.join(" ")}</p>
      <p>2. Type the code that the app shows. It is shown here only now.</p>
      <CodeField value={code} onChange={setCode} asked />
      <Problem state={sending} />
      <div className={s.actions}>
        <button type="submit" className={s.button} data-tone="main" disabled={sending.held}>
          Finish
        </button>
        <Button onClick={() => setBegun(null)}>Cancel</Button>
      </div>
    </form>
  );
}
