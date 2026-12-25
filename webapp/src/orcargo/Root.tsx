import { useEffect, useState } from "react";
import { Callout } from "@/components/page/Callout";
import { App } from "./App";
import { answerOf, problemOf, request, sendWith } from "./api";
import s from "./page.module.css";
import { Panel } from "./panel/Panel";
import { personSender, whileBusy } from "./panel/session";
import { Button } from "./parts";

/** How often the page asks again while nobody answers. */
const AGAIN = 3_000;

interface Hello {
  mode: "key" | "people";
  /** Nobody has an account yet. */
  setup: boolean;
}

/** Asks the program what kind of page this is: the one with a key, or the panel of people. */
export function Root() {
  const [hello, setHello] = useState<Hello | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [tries, setTries] = useState(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `tries` asks once more
  useEffect(() => {
    let gone = false;
    let timer: ReturnType<typeof setTimeout>;
    whileBusy(
      async () => answerOf<Hello>(await request("hello", "GET", null)),
      (is) => !gone && setBusy(is),
      true,
    )
      .then((found) => {
        if (gone) return;
        sendWith(found.mode === "people" ? personSender : null);
        setHello(found);
      })
      .catch((error) => {
        if (gone) return;
        setProblem(problemOf(error));
        timer = setTimeout(() => setTries((was) => was + 1), AGAIN);
      });
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [tries]);

  if (hello?.mode === "key") return <App />;
  if (hello) return <Panel setup={hello.setup} />;
  return (
    <main className={s.page}>
      {problem ? (
        <Callout
          tone="bad"
          title="Nothing to show"
          role="alert"
          action={<Button onClick={() => setTries((was) => was + 1)}>Try again</Button>}
        >
          {problem}
        </Callout>
      ) : (
        <p className={s.quiet} role="status">
          {busy ? "The panel is busy. Trying again…" : "One moment…"}
        </p>
      )}
    </main>
  );
}
