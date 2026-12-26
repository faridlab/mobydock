import { type ReactNode, useEffect, useRef, useState } from "react";
import { Callout } from "@/components/page/Callout";
import { api, send } from "../api";
import s from "../page.module.css";
import { Button } from "../parts";
import { type Look, useLook } from "../useLook";
import { Account } from "./Account";
import { Activity } from "./Activity";
import { Addresses } from "./Addresses";
import type { SignOut } from "./Panel";
import { People } from "./People";
import { Problems } from "./Problems";
import { type Route, useRoute } from "./route";
import { Settings } from "./Settings";
import { StackPage, Stacks } from "./Stacks";
import { atLeast } from "./session";
import type { Me, Watch } from "./types";

/** How often the page looks at the list of stacks and at what the alerts see. */
export const LIST_EVERY = 30_000;

const TITLES: Record<Route["screen"], string> = {
  stacks: "Stacks",
  stack: "Stacks",
  addresses: "Addresses",
  activity: "Activity",
  problems: "Problems",
  people: "People",
  settings: "Settings",
  account: "My account",
};

/** The menu and the screen that it is at. */
export function Shell({
  me,
  entered,
  meChanged,
  onSignOut,
}: {
  me: Me;
  /** The person just signed in: the form that had the keyboard is gone. */
  entered: boolean;
  meChanged: () => void;
  onSignOut: SignOut;
}) {
  const route = useRoute();
  const [menu, setMenu] = useState(false);
  const listed = useLook(api.stacks, LIST_EVERY);
  const watched = useLook(() => send<Watch[]>("problems", "GET"), LIST_EVERY);
  // While a change waits to be applied, its end is soon.
  const [soon, setSoon] = useState(false);
  const names = useLook(api.addresses, soon ? 5_000 : LIST_EVERY);
  // Links that could not be read again are not shown as current; the screen of addresses says why.
  const current = names.problem ? undefined : names.seen?.value.addresses;
  const seen = names.seen?.value;
  const waits =
    seen?.before_a_change || (seen?.addresses.some((one) => one.state === "waiting") ?? false);
  useEffect(() => setSoon(waits), [waits]);
  // What was taken off here is gone at once: until the lists are read again nothing asks about it.
  const [takenOff, setTakenOff] = useState<number[]>([]);
  const left = <T extends { number: number }>(look: Look<T[]>): Look<T[]> => ({
    ...look,
    seen: look.seen && {
      ...look.seen,
      value: look.seen.value.filter((one) => !takenOff.includes(one.number)),
    },
  });
  const stacks = left(listed);
  const problems = left(watched);
  const onTakenOff = (number: number) => {
    setTakenOff((was) => [...was, number]);
    listed.again();
    watched.again();
    names.again();
  };
  const wrong = problems.seen?.value.reduce((sum, one) => sum + one.problems.length, 0) ?? 0;
  const admin = atLeast(me.role, "admin");
  const screens = (
    ["stacks", "addresses", "activity", "problems", "people", "settings", "account"] as const
  ).filter((screen) => admin || (screen !== "people" && screen !== "settings"));
  const here = route.screen === "stack" ? "stacks" : route.screen;

  // A new screen starts at its heading, also for who uses the keyboard or a screen reader.
  const main = useRef<HTMLElement>(null);
  const first = useRef(true);
  const { screen: at } = route;
  const place = route.screen === "stack" ? `stack ${route.number}` : route.screen;
  useEffect(() => {
    setMenu(false);
    if (at !== "stack") document.title = `${TITLES[at]} · Orcargo`;
    if (!first.current || entered) main.current?.focus();
    first.current = false;
    // The number too: from one stack to another is a new screen.
    void place;
  }, [place, at, entered]);

  let screen: ReactNode;
  if ((route.screen === "people" || route.screen === "settings") && !admin) {
    screen = (
      <Callout title="Your role does not allow this" role="alert">
        People and settings are for admins and owners.
      </Callout>
    );
  } else if (route.screen === "stack") {
    screen = (
      <StackPage
        me={me}
        route={route}
        stacks={stacks}
        addresses={current}
        onTakenOff={onTakenOff}
      />
    );
  } else if (route.screen === "addresses") {
    screen = <Addresses me={me} look={names} stacks={stacks.seen?.value} />;
  } else if (route.screen === "activity") {
    screen = <Activity me={me} />;
  } else if (route.screen === "problems") {
    screen = <Problems look={problems} />;
  } else if (route.screen === "people") {
    screen = <People me={me} />;
  } else if (route.screen === "settings") {
    screen = <Settings me={me} />;
  } else if (route.screen === "account") {
    screen = <Account me={me} meChanged={meChanged} />;
  } else {
    screen = <Stacks me={me} stacks={stacks} problems={problems.seen?.value} addresses={current} />;
  }

  return (
    <div className={s.shell}>
      <header className={s.side}>
        <p className={s.brand}>Orcargo</p>
        <button
          type="button"
          className={`${s.button} ${s.menuButton}`}
          aria-expanded={menu}
          aria-controls="menu"
          onClick={() => setMenu((was) => !was)}
        >
          Menu{wrong > 0 ? <span className={s.count}>{wrong}</span> : null}
        </button>
        <div id="menu" className={s.menu} data-open={menu || undefined}>
          <nav aria-label="Menu" className={s.menuList}>
            {screens.map((one) => (
              <a
                key={one}
                href={`#/${one}`}
                className={s.item}
                aria-current={one === here ? "page" : undefined}
                onClick={() => setMenu(false)}
              >
                {TITLES[one]}
                {one === "problems" && wrong > 0 ? (
                  <span className={s.count}>
                    {wrong}
                    <span className={s.hidden}> {wrong === 1 ? "problem" : "problems"}</span>
                  </span>
                ) : null}
              </a>
            ))}
          </nav>
          <div className={s.who}>
            <p>
              <strong>{me.name}</strong>
              <span className={s.quiet}> {me.role}</span>
            </p>
            <Button onClick={() => void onSignOut()}>Sign out</Button>
          </div>
        </div>
      </header>
      <main ref={main} className={s.content} tabIndex={-1}>
        {screen}
      </main>
    </div>
  );
}
