import { useEffect, useRef, useState } from "react";
import { Callout } from "@/components/page/Callout";
import { Cancelled, send } from "../api";
import s from "../page.module.css";
import { Button } from "../parts";
import { useLook } from "../useLook";
import { Authenticator } from "./Authenticator";
import { arrived, forgetArrival } from "./arrival";
import { ConfirmWindow } from "./ConfirmWindow";
import { Arrive, NoAccountYet, SignIn } from "./Door";
import { go } from "./route";
import { Shell } from "./Shell";
import { dropSession, isSessionEvent, on, sessionToken } from "./session";
import type { Me } from "./types";

/** How often the page asks who it is: a role counts from the next request on. */
export const ME_EVERY = 15_000;

/** The panel: a door for who is not signed in, and behind it the screens. */
export function Panel({ setup }: { setup: boolean }) {
  const [arrival, setArrival] = useState(arrived);
  const [token, setToken] = useState(sessionToken);
  const [ended, setEnded] = useState(false);
  const [first, setFirst] = useState(setup);
  // Whether the screens follow a form of this page, not a load of it.
  const [entered, setEntered] = useState(false);

  // Another tab signed in or out.
  useEffect(() => {
    const changed = (event: StorageEvent) => {
      if (isSessionEvent(event)) setToken(sessionToken());
    };
    window.addEventListener("storage", changed);
    return () => window.removeEventListener("storage", changed);
  }, []);
  on.signedOut = () => {
    setEnded(true);
    setToken("");
  };

  const leaveLink = () => {
    forgetArrival();
    setArrival(null);
  };
  const enter = () => {
    setEnded(false);
    setFirst(false);
    setEntered(true);
    setToken(sessionToken());
  };

  if (arrival) {
    return (
      <Arrive
        arrival={arrival}
        onIn={() => {
          leaveLink();
          enter();
          go("stacks");
        }}
        onLeave={leaveLink}
      />
    );
  }
  if (!token) {
    return first ? <NoAccountYet /> : <SignIn ended={ended} onIn={enter} />;
  }
  return (
    <Signed
      entered={entered}
      onOut={() => {
        setEnded(false);
        setToken("");
      }}
    />
  );
}

export type SignOut = () => Promise<void>;

function Signed({ entered, onOut }: { entered: boolean; onOut: () => void }) {
  const me = useLook(() => send<Me>("me", "GET"), ME_EVERY);
  const [asking, setAsking] = useState(false);
  const waiting = useRef<{ done: () => void; no: (why: Error) => void }[]>([]);
  on.confirm = () =>
    new Promise<void>((done, no) => {
      waiting.current.push({ done, no });
      setAsking(true);
    });
  on.recheck = me.again;
  const answered = (yes: boolean) => {
    setAsking(false);
    for (const one of waiting.current.splice(0)) {
      if (yes) one.done();
      else one.no(new Cancelled());
    }
  };

  const signOut: SignOut = async () => {
    // Signed out here also when the program cannot be told: the session ends there by itself.
    await send("session", "DELETE").catch(() => {});
    dropSession();
    go("stacks");
    onOut();
  };

  const who = me.seen?.value;
  return (
    <>
      {!who ? (
        <main className={s.page}>
          {me.problem ? (
            <Callout
              tone="bad"
              title="Nothing to show"
              role="alert"
              action={<Button onClick={me.again}>Try again</Button>}
            >
              {me.problem}
            </Callout>
          ) : (
            <p className={s.quiet} role="status">
              One moment…
            </p>
          )}
        </main>
      ) : who.must_set_up ? (
        <SetUp me={who} onDone={me.again} onSignOut={signOut} />
      ) : (
        // Keyed by the person, so that nothing of one is shown to the next.
        <Shell key={who.id} me={who} entered={entered} meChanged={me.again} onSignOut={signOut} />
      )}
      {asking ? (
        <ConfirmWindow
          asksCode={who?.authenticator ?? false}
          onDone={() => answered(true)}
          onCancel={() => answered(false)}
        />
      ) : null}
    </>
  );
}

/** An authenticator app is required here and this person has none: nothing else can be done. */
function SetUp({ me, onDone, onSignOut }: { me: Me; onDone: () => void; onSignOut: SignOut }) {
  useEffect(() => {
    document.title = "Set up an authenticator app · Orcargo";
  }, []);
  return (
    <main className={s.page}>
      <div className={s.keyForm}>
        <h1 className={s.title}>Set up an authenticator app</h1>
        <p>
          An owner requires one here. Until you have set it up, {me.name}, you can do nothing else.
        </p>
        <Authenticator has={false} onChanged={onDone} />
        <Button onClick={() => void onSignOut()}>Sign out</Button>
      </div>
    </main>
  );
}
