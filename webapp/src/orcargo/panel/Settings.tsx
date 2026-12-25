import { useState } from "react";
import { Callout } from "@/components/page/Callout";
import { Card } from "@/components/page/Card";
import { send } from "../api";
import s from "../page.module.css";
import { Button } from "../parts";
import { useLook } from "../useLook";
import { ActWindow } from "./ActWindow";
import type { Me } from "./types";

interface Now {
  authenticator_required: boolean;
  would_stop: { people: number; keys: number };
}

const count = (number: number, one: string, many: string) =>
  `${number} ${number === 1 ? one : many}`;

export function Settings({ me }: { me: Me }) {
  const look = useLook(() => send<Now>("settings", "GET"), 30_000);
  const [asking, setAsking] = useState(false);
  const now = look.seen?.value;
  const owner = me.role === "owner";
  const required = now?.authenticator_required ?? false;
  const stops = now
    ? `${count(now.would_stop.people, "person", "people")} and ${count(now.would_stop.keys, "key", "keys")}`
    : "";
  return (
    <>
      <h1 className={s.title}>Settings</h1>
      {look.problem ? (
        <Callout tone="bad" title="This may no longer be true" role="alert">
          {look.problem}
        </Callout>
      ) : null}
      {now ? (
        <Card title="Authenticator app">
          <div className={s.form}>
            <p>
              <strong>{required ? "It is required of everybody." : "It is not required."}</strong>
            </p>
            <p>
              {required
                ? `Without one, a person can only set it up, and their keys get no answer. That is ${stops} now.`
                : `Requiring one stops ${stops} until the person sets one up: they can do nothing else, and their keys get no answer.`}
            </p>
            {!owner ? <p className={s.quiet}>Only an owner can change this.</p> : null}
            {owner && !required && !me.authenticator ? (
              <p className={s.quiet}>
                Set up an authenticator app of your own first, on{" "}
                <a className={s.alertLink} href="#/account">
                  My account
                </a>
                : requiring one would stop you too.
              </p>
            ) : null}
            {owner ? (
              <div className={s.actions}>
                <Button disabled={!required && !me.authenticator} onClick={() => setAsking(true)}>
                  {required ? "Stop requiring it…" : "Require it…"}
                </Button>
              </div>
            ) : null}
          </div>
        </Card>
      ) : look.problem ? null : (
        <p className={s.quiet} role="status">
          One moment…
        </p>
      )}
      {asking ? (
        <ActWindow
          title={
            required ? "Stop requiring an authenticator app?" : "Require an authenticator app?"
          }
          yes={required ? "Stop requiring it" : "Require it"}
          onClose={() => setAsking(false)}
          work={async () => {
            await send("settings", "PATCH", { authenticator_required: !required });
            setAsking(false);
            look.again();
          }}
        >
          <p>
            {required
              ? "A password alone will sign in whoever has no app. Those who have one keep using it."
              : `This stops ${stops} at once, until the person has set one up.`}
          </p>
        </ActWindow>
      ) : null}
    </>
  );
}
