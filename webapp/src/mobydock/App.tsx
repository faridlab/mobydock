import { type FormEvent, useState } from "react";
import { Callout } from "@/components/page/Callout";
import { api, setKey } from "./api";
import s from "./page.module.css";
import { StackView } from "./StackView";
import { useLook } from "./useLook";

/** Every stack this Mobydock serves, one at a time. */
export function App() {
  const stacks = useLook(api.stacks, null);
  const [chosen, setChosen] = useState(0);
  const all = stacks.seen?.value ?? [];
  const stack = all[chosen];

  if (stacks.status === 401) return <KeyPage onKey={stacks.again} />;
  return (
    <main className={s.page}>
      <header className={s.head}>
        <h1 className={s.title}>Mobydock</h1>
        <nav className={s.tabs} aria-label="Stacks">
          {all.map((one, number) => (
            <button
              // biome-ignore lint/suspicious/noArrayIndexKey: the place is the number of the stack, and never changes
              key={number}
              type="button"
              className={s.tab}
              aria-current={number === chosen ? "page" : undefined}
              onClick={() => setChosen(number)}
            >
              <strong>{one.name}</strong> {one.environment}
              {one.version ? <span className={s.quiet}> {one.version}</span> : null}
            </button>
          ))}
        </nav>
      </header>
      {stacks.problem && !stack ? (
        <Callout tone="bad" title="Nothing to show" role="alert">
          {stacks.problem}
        </Callout>
      ) : null}
      {stack ? (
        <StackView key={chosen} number={chosen} stack={stack} onChange={stacks.again} />
      ) : null}
    </main>
  );
}

function KeyPage({ onKey }: { onKey: () => void }) {
  const [text, setText] = useState("");
  const submit = (event: FormEvent) => {
    event.preventDefault();
    // The whole link is fine too; people copy what they see.
    setKey(text.split("#key=").at(-1) ?? "");
    onKey();
  };
  return (
    <main className={s.page}>
      <form className={s.keyForm} onSubmit={submit}>
        <h1 className={s.title}>Mobydock</h1>
        <p>
          Open the link that <code>mobydock web</code> shows in its terminal, or paste the link or
          its key here. This browser remembers it.
        </p>
        <label className={s.field}>
          <span>Link or key</span>
          <input
            type="password"
            value={text}
            onChange={(event) => setText(event.target.value)}
            required
            autoComplete="off"
          />
        </label>
        <button type="submit" className={s.button} data-tone="main">
          Open
        </button>
        <p className={s.quiet}>
          The key is in <code>~/.config/mobydock/web.key</code> on the machine where Mobydock runs.
        </p>
      </form>
    </main>
  );
}
