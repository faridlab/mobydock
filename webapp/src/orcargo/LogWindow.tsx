import { useState } from "react";
import { Callout } from "@/components/page/Callout";
import { api } from "./api";
import s from "./page.module.css";
import { Lines, Window } from "./parts";
import { useLook } from "./useLook";

/** The last lines a container wrote, followed while the window is open. */
export function LogWindow({
  stack,
  name,
  onClose,
}: {
  stack: number;
  name: string;
  onClose: () => void;
}) {
  const { seen, problem } = useLook(() => api.logs(stack, name), 2_000);
  const [words, setWords] = useState("");
  const wanted = words.trim().toLowerCase();
  const lines = (seen?.value ?? []).filter((line) => line.text.toLowerCase().includes(wanted));
  return (
    <Window title={`Log of ${name}`} wide onClose={onClose}>
      <label className={s.field}>
        <span>Only lines with</span>
        <input value={words} onChange={(event) => setWords(event.target.value)} type="search" />
      </label>
      {problem ? (
        <Callout tone="bad" title="The log cannot be read now" role="alert">
          {problem}
        </Callout>
      ) : null}
      <Lines label={`Log of ${name}`}>
        {lines.map((line, place) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: two lines can be the same, also in their time
          <div key={place} className={s.line}>
            <time>{clock(line.time)}</time>
            <span>{line.text}</span>
          </div>
        ))}
        {seen && lines.length === 0 ? (
          <p className={s.quiet}>{wanted ? "No line has these words." : "It wrote nothing yet."}</p>
        ) : null}
      </Lines>
    </Window>
  );
}

function clock(time: string): string {
  const at = new Date(time);
  return Number.isNaN(at.getTime()) ? "" : at.toLocaleTimeString([], { hour12: false });
}
