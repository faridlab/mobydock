import { useState } from "react";
import { ToneChip } from "@/components/desk/ToneChip";
import { Callout } from "@/components/page/Callout";
import { Card } from "@/components/page/Card";
import { problemOf, send } from "../api";
import s from "../page.module.css";
import { Button, moment } from "../parts";
import { hiddenOnce } from "../report";
import { useLook } from "../useLook";
import { atLeast } from "./session";
import type { ActivityPage, Entry, Me } from "./types";
import { who } from "./who";

const read = (before?: string) =>
  send<ActivityPage>(before ? `activity?before=${before}` : "activity", "GET");

/** What was done, newest first: on the stacks, and to the panel itself. */
export function Activity({ me }: { me: Me }) {
  const first = useLook(() => read(), 30_000);
  // The older pages that were asked for, with what to ask next.
  const [older, setOlder] = useState<ActivityPage | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [kind, setKind] = useState<Kind>("all");
  const newest = first.seen?.value;
  const next = older ? older.next : (newest?.next ?? null);
  const entries = [...(newest?.entries ?? []), ...(older?.entries ?? [])];
  const unread = newest?.unread.length ?? 0;
  const groups = together(entries.filter((entry) => kind === "all" || kindOf(entry) === kind));
  const say = hiddenOnce();

  const more = async () => {
    if (!next) return;
    setLoading(true);
    setProblem(null);
    try {
      const page = await read(next);
      setOlder((was) => ({
        entries: [...(was?.entries ?? []), ...page.entries],
        next: page.next,
        unread: page.unread,
      }));
    } catch (error) {
      setProblem(problemOf(error));
    }
    setLoading(false);
  };

  return (
    <>
      <div className={s.bar}>
        <h1 className={s.title}>Activity</h1>
        <Button
          onClick={() => {
            // What is newer pushes the older pages down, so they are asked for again.
            setOlder(null);
            first.again();
          }}
        >
          Look again
        </Button>
      </div>
      {first.problem ? (
        <Callout tone="bad" title="This may no longer be true" role="alert">
          {first.problem}
        </Callout>
      ) : null}
      {unread > 0 ? (
        <Callout tone="warn" title="This is not everything" role="status">
          What happened to {unread === 1 ? "one stack" : `${unread} stacks`} cannot be read now.
        </Callout>
      ) : null}
      {entries.length > 0 ? (
        <fieldset className={s.filter}>
          <legend className={s.hidden}>Show</legend>
          {KINDS.map(([one, words]) => (
            <Button key={one} aria-pressed={kind === one} onClick={() => setKind(one)}>
              {words}
            </Button>
          ))}
        </fieldset>
      ) : null}
      {kind !== "all" && entries.length > 0 ? (
        <p className={s.quiet} role="status">
          {groups.length === 0 ? "Nothing of this kind is loaded. " : ""}
          Only what is loaded here is filtered{next ? "; Show older loads more" : ""}.
        </p>
      ) : null}
      {groups.length > 0 ? (
        <Card flush aria-label="What was done">
          <ul className={s.rows}>
            {groups.map(({ entry, times }, place) => (
              <Row
                // biome-ignore lint/suspicious/noArrayIndexKey: two entries can be the same
                key={`${entry.at}-${place}`}
                entry={entry}
                times={times}
                say={say}
                mayRead={atLeast(me.role, "operator")}
              />
            ))}
          </ul>
        </Card>
      ) : entries.length > 0 ? null : newest ? (
        <p className={s.quiet}>Nothing was done yet.</p>
      ) : first.problem ? null : (
        <p className={s.quiet} role="status">
          One moment…
        </p>
      )}
      {problem ? (
        <Callout tone="bad" title="The older ones cannot be read now" role="alert">
          {problem}
        </Callout>
      ) : null}
      {next ? (
        <div className={s.actions}>
          <Button onClick={() => void more()} disabled={loading}>
            {loading ? "Loading…" : "Show older"}
          </Button>
        </div>
      ) : null}
    </>
  );
}

type Kind = "all" | "stacks" | "people";

const KINDS: [Kind, string][] = [
  ["all", "Everything"],
  ["stacks", "Changes of stacks"],
  ["people", "People and sign-ins"],
];

function kindOf(entry: Entry): Kind {
  const stacks = /^(stack_|address_|name_)/;
  return entry.source !== "panel" || stacks.test(entry.what) ? "stacks" : "people";
}

/** Entries that say the same and follow each other are one, with the newest of them to show. */
function together(entries: Entry[]): { entry: Entry; times: number }[] {
  const groups: { entry: Entry; times: number; same: string }[] = [];
  for (const entry of entries) {
    const same = JSON.stringify(
      entry.source === "panel"
        ? [who(entry.by), entry.what, entry.about, entry.person]
        : [who(entry.by), entry.stack, title(entry), ending(entry).word, message(entry)],
    );
    const last = groups.at(-1);
    if (last?.same === same) last.times += 1;
    else groups.push({ entry, times: 1, same });
  }
  return groups;
}

function message(entry: Exclude<Entry, { source: "panel" }>): string | null {
  return entry.source === "version" ? entry.message : entry.problem;
}

/** What happened to the panel, as words that follow who did it. */
export function deed(what: string, about: string, person: string): string {
  switch (what) {
    case "signed_in":
      return "signed in";
    case "wrong_try":
      return `gave a wrong password or code for ${about}`;
    case "wrong_code":
      return `gave the right password of ${about} and a wrong code`;
    case "session_ended":
      return `gave five wrong passwords, which ended a session of ${about}`;
    case "setup_link":
      return "made the link for the first owner";
    case "first_owner":
      return `made the first account, ${about}`;
    case "invited":
      return `invited ${about}`;
    case "link_made":
      return `made a new link for ${about}`;
    case "link_used":
      return "chose a password with a link";
    case "role_changed":
      return `changed the role of ${about}`;
    case "removed":
      return `removed ${about}`;
    case "signed_out":
      return "signed out everywhere else";
    case "shut_out":
      return `shut out ${about}`;
    case "taken_back":
      return `shut everybody out and made ${about} the owner`;
    case "password_changed":
      return "changed their password";
    case "authenticator_set":
      return "set up an authenticator app";
    case "authenticator_removed":
      return "took their authenticator app away";
    case "authenticator_required":
      return about === "on"
        ? "made an authenticator app required"
        : "made an authenticator app no longer required";
    case "key_made":
    case "key_ended": {
      const verb = what === "key_made" ? "made" : "ended";
      return `${verb} a key (${about})${person ? ` of ${person}` : ""}`;
    }
    case "address_added":
      return `added the address ${about}`;
    case "address_removed":
      return `removed the address ${about}`;
    case "name_given":
      return `gave the free name ${about} to a stack`;
    case "stack_added":
      return `added the stack ${about.replace(/^\d+: /, "")} to the list`;
    case "stack_removed":
      return `took the stack ${about.replace(/^\d+: /, "")} off the list`;
    case "app_variable":
      return `changed the app variable ${about}`;
    default:
      return `${what.replaceAll("_", " ")} ${about}`;
  }
}

type Told = { word: string; tone: "good" | "warn" | "crit" | "neutral" };

/** How a change to a stack ended. */
function ending(entry: Exclude<Entry, { source: "panel" }>): Told {
  if (entry.source === "version") {
    if (entry.ending === "succeeded") return { word: "Worked", tone: "good" };
    if (entry.ending === "restored") return { word: "Taken back", tone: "warn" };
    if (entry.ending === "failed") return { word: "Failed", tone: "crit" };
    return { word: "Not finished", tone: "crit" };
  }
  if (entry.running) return { word: "Running", tone: "warn" };
  if (entry.problem === null) return { word: "Worked", tone: "good" };
  return entry.finished === null
    ? { word: "Interrupted", tone: "crit" }
    : { word: "Failed", tone: "crit" };
}

function title(entry: Exclude<Entry, { source: "panel" }>): string {
  if (entry.source === "job") return entry.title;
  if (entry.change === "install") return `First start of ${entry.to}`;
  if (entry.change === "update") return `Update from ${entry.from} to ${entry.to}`;
  return `Back from ${entry.from} to ${entry.to}`;
}

function Row({
  entry,
  times,
  say,
  mayRead,
}: {
  entry: Entry;
  times: number;
  say: ReturnType<typeof hiddenOnce>;
  mayRead: boolean;
}) {
  const when = times > 1 ? `${times} times, last at ${moment(entry.at)}` : moment(entry.at);
  if (entry.source === "panel") {
    return (
      <li className={s.row}>
        <span className={s.mark}>
          <ToneChip>Panel</ToneChip>
        </span>
        <span className={s.what}>
          <span className={s.name}>
            {who(entry.by)}{" "}
            {deed(entry.what, entry.about, entry.person === who(entry.by) ? "" : entry.person)}
          </span>
          <span className={s.quiet}>{when}</span>
        </span>
      </li>
    );
  }
  const { word, tone } = ending(entry);
  const why = say(message(entry), word !== "Worked");
  const job = entry.job;
  return (
    <li className={s.row}>
      <span className={s.mark}>
        <ToneChip tone={tone}>{word}</ToneChip>
      </span>
      <span className={s.what}>
        <span className={s.name}>{title(entry)}</span>
        <span className={s.quiet}>
          {who(entry.by)} · {when} ·{" "}
          <a className={s.alertLink} href={`#/stacks/${entry.stack}`}>
            {entry.name} {entry.environment}
          </a>
        </span>
        {why && word !== "Worked" ? <span className={s.quiet}>{why}</span> : null}
      </span>
      {mayRead && job !== null ? (
        <span className={s.actions}>
          <a
            className={s.link}
            href={`#/stacks/${entry.stack}/change/${job}`}
            aria-label={`Open ${title(entry)}, ${moment(entry.at)}`}
          >
            Open
          </a>
        </span>
      ) : null}
    </li>
  );
}
