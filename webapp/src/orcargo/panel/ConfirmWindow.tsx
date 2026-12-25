import { useState } from "react";
import { answerOf, Refused, request } from "../api";
import s from "../page.module.css";
import { Window } from "../parts";
import { CodeField, Field, Problem, useSending } from "./fields";
import { dropSession, on, sessionToken } from "./session";

/** The password again, before something that matters: ten minutes after the last time it was given. */
export function ConfirmWindow({
  asksCode,
  onDone,
  onCancel,
}: {
  asksCode: boolean;
  onDone: () => void;
  onCancel: () => void;
}) {
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [needsCode, setNeedsCode] = useState(asksCode);
  const sending = useSending();
  const give = sending.submit(async () => {
    try {
      const answer = await answerOf<{ needs?: "code" }>(
        await request("me/confirm", "POST", sessionToken(), {
          password,
          code: code || undefined,
        }),
      );
      if (answer.needs) {
        setNeedsCode(true);
        return;
      }
    } catch (error) {
      // Five wrong ones end the session.
      if (error instanceof Refused && error.status === 401) {
        dropSession();
        on.signedOut();
        onCancel();
        return;
      }
      throw error;
    }
    onDone();
  });
  return (
    <Window
      title="Give your password again"
      onClose={onCancel}
      footer={
        <button
          type="submit"
          form="confirm"
          className={s.button}
          data-tone="main"
          disabled={sending.held}
        >
          Go on
        </button>
      }
    >
      <p>
        This is an important act, and it is a while since you last gave it. Five wrong ones end your
        session.
      </p>
      <form id="confirm" className={s.form} onSubmit={give}>
        <Field
          label="Password"
          type="password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          autoComplete="current-password"
          required
          data-first
        />
        {needsCode ? <CodeField value={code} onChange={setCode} /> : null}
        <Problem state={sending} />
      </form>
    </Window>
  );
}
