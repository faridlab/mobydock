import { type ComponentProps, type FormEvent, type ReactNode, useId, useState } from "react";
import { Callout } from "@/components/page/Callout";
import { Cancelled } from "../api";
import s from "../page.module.css";
import { signInProblem } from "./session";
import { useWait } from "./useWait";

export function Field({
  label,
  hint,
  ...input
}: { label: string; hint?: string } & ComponentProps<"input">) {
  const about = useId();
  return (
    <div className={s.field}>
      <label className={s.field}>
        <span>{label}</span>
        <input spellCheck={false} aria-describedby={hint ? about : undefined} {...input} />
      </label>
      {hint ? (
        <span id={about} className={s.quiet}>
          {hint}
        </span>
      ) : null}
    </div>
  );
}

/**
 * The code of an authenticator app. With `asked` it appeared because the person has to type it now, so the
 * keyboard goes there.
 */
export function CodeField(props: {
  value: string;
  onChange: (value: string) => void;
  asked?: boolean;
}) {
  return (
    <Field
      label="Code of your authenticator app"
      value={props.value}
      onChange={(event) => props.onChange(event.target.value.replace(/\s/g, ""))}
      inputMode="numeric"
      autoComplete="one-time-code"
      pattern="[0-9]{6}"
      title="The 6 digits that the app shows now"
      required
      autoFocus={props.asked}
    />
  );
}

/** A new password, typed twice, with the lengths that the server takes. */
export function NewPasswordFields({
  value,
  onChange,
  again,
  onAgain,
  label = "Password",
  first,
}: {
  value: string;
  onChange: (value: string) => void;
  again: string;
  onAgain: (value: string) => void;
  label?: string;
  /** The keyboard starts here: there is nothing to fill in before it. */
  first?: boolean;
}) {
  return (
    <>
      <Field
        label={label}
        autoFocus={first}
        type="password"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        autoComplete="new-password"
        minLength={12}
        maxLength={256}
        required
        hint="12 characters or more. A few words that you can remember are good."
      />
      <Field
        label={`${label}, once more`}
        type="password"
        value={again}
        onChange={(event) => onAgain(event.target.value)}
        autoComplete="new-password"
        required
        // The browser shows this and does not send the form.
        ref={(input) =>
          input?.setCustomValidity(again && again !== value ? "The two are not the same." : "")
        }
      />
    </>
  );
}

/**
 * What a form that gives a secret or changes something does with its answer: one sending at a time, the
 * waiting time counted down, and why it did not work.
 */
export function useSending() {
  const wait = useWait();
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const submit = (work: () => Promise<void>) => async (event?: FormEvent) => {
    event?.preventDefault();
    if (sending || wait.left > 0) return;
    setSending(true);
    setProblem(null);
    try {
      await work();
    } catch (error) {
      if (!wait.note(error) && !(error instanceof Cancelled)) setProblem(signInProblem(error));
    }
    setSending(false);
  };
  return { submit, sending, problem, setProblem, waits: wait.left, held: sending || wait.left > 0 };
}

export function Problem({
  state,
}: {
  state: { problem: string | null; waits: number };
}): ReactNode {
  if (state.waits > 0) {
    return (
      <Callout tone="warn" title="Wait before the next try" role="status">
        Too many tries or requests. Try again in {state.waits}{" "}
        {state.waits === 1 ? "second" : "seconds"}.
      </Callout>
    );
  }
  return state.problem ? (
    <Callout tone="bad" title="That did not work" role="alert">
      {state.problem}
    </Callout>
  ) : null;
}
