import { type FormEvent, useState } from "react";
import { Callout } from "@/components/page/Callout";
import { api, setKey } from "./api";
import s from "./page.module.css";
import { addressesOf } from "./panel/states";
import { StackView } from "./StackView";
import { useLook } from "./useLook";

/** Every stack this Orcargo serves, one at a time. */
export function App() {
  const stacks = useLook(api.stacks, null);
  // Only a page of the list of stacks has them.
  const names = useLook(api.addresses, 30_000);
  const [chosen, setChosen] = useState<number | null>(null);
  const all = stacks.seen?.value ?? [];
  const stack = all.find((one) => one.number === chosen) ?? all[0];

  if (stacks.status === 401) return <KeyPage onKey={stacks.again} />;
  return (
    <main className={s.page}>
      <header className={s.head}>
        <h1 className={s.title}>Orcargo</h1>
        <nav className={s.tabs} aria-label="Stacks">
          {all.map((one) => (
            <button
              key={one.number}
              type="button"
              className={s.tab}
              aria-current={one === stack ? "page" : undefined}
              onClick={() => setChosen(one.number)}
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
      {stack?.problem ? (
        <Callout tone="bad" title="This stack cannot be used" role="alert">
          <span className={s.why}>{stack.problem}</span>
        </Callout>
      ) : null}
      {stack && !stack.problem ? (
        <StackView
          key={stack.number}
          number={stack.number}
          stack={stack}
          addresses={addressesOf(
            names.problem ? undefined : names.seen?.value.addresses,
            stack.number,
          )}
          onChange={stacks.again}
        />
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
        <h1 className={s.title}>Orcargo</h1>
        <p>
          Open the link that <code>orcargo web</code> shows in its terminal, or paste the link or
          its key here. It works until Orcargo stops.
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
          The key is in <code>~/.config/orcargo/web.key</code> on the machine where Orcargo runs.
        </p>
      </form>
    </main>
  );
}
