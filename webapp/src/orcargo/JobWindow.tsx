import { useEffect, useRef, useState } from "react";
import { Callout } from "@/components/page/Callout";
import { api, type Job, problemOf, Refused } from "./api";
import s from "./page.module.css";
import { Button, Lines, Window } from "./parts";

/** How often the page asks for new lines. */
export const JOB_EVERY = 700;

/**
 * What a change does, while it does it. Closing the window does not stop the change, and stopping Orcargo
 * does not either: it is a program of its own.
 */
export function JobWindow({
  stack,
  environment,
  only,
  onClose,
  onEnd,
}: {
  stack: number;
  /** Names the folder of the stack that holds the whole output. */
  environment: string;
  /** A change from before; the last one when left out. */
  only?: number;
  onClose: () => void;
  onEnd: () => void;
}) {
  const [job, setJob] = useState<Job | null>(null);
  const [lines, setLines] = useState<string[]>([]);
  /** How many lines come before the first one that is shown. */
  const [missing, setMissing] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);
  const [answered, setAnswered] = useState(0);
  const end = useRef(onEnd);
  end.current = onEnd;

  useEffect(() => {
    let gone = false;
    let timer: ReturnType<typeof setTimeout>;
    let after = 0;
    let id = -1;
    let crowded = 0;
    const ask = async () => {
      // Nothing is asked while nobody looks.
      if (document.hidden) {
        timer = setTimeout(ask, JOB_EVERY);
        return;
      }
      let wait = JOB_EVERY;
      try {
        const now = await api.job(stack, after, only);
        if (gone) return;
        if (now.id !== id && id !== -1) {
          // Another page began another change: read that one from its start.
          id = now.id;
          after = 0;
          setLines([]);
          setMissing(0);
          timer = setTimeout(ask, 0);
          return;
        }
        id = now.id;
        after = now.next;
        crowded = 0;
        setProblem(null);
        setJob(now);
        if (now.left_out) {
          // More came than one answer holds: what is shown starts again with the newest, without a gap inside.
          setMissing(now.next - now.lines.length);
          setLines(now.lines);
        } else if (now.lines.length > 0) setLines((was) => [...was, ...now.lines]);
        if (!now.running) {
          end.current();
          return;
        }
      } catch (error) {
        if (gone) return;
        if (error instanceof Refused && error.retryAfter) wait = error.retryAfter * 1000;
        // "Too many at once" passes by itself; it is said only when it does not.
        const passing = error instanceof Refused && error.status === 429 && ++crowded <= 3;
        if (!passing) setProblem(problemOf(error));
      }
      timer = setTimeout(ask, wait);
    };
    void ask();
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [stack, only]);

  const question = job?.question && job.question.number !== answered ? job.question : null;
  const reply = async (yes: boolean) => {
    if (!job || !question) return;
    setAnswered(question.number);
    try {
      await api.reply(stack, job.id, question.number, yes);
    } catch (error) {
      setAnswered(0);
      setProblem(problemOf(error));
    }
  };

  return (
    <Window
      title={job?.title ?? "Starting…"}
      wide
      onClose={onClose}
      footer={
        question ? (
          <>
            <p className={s.question}>{question.text}</p>
            <Button onClick={() => void reply(false)}>No</Button>
            <Button tone="danger" onClick={() => void reply(true)}>
              Yes, go on
            </Button>
          </>
        ) : null
      }
    >
      {missing > 0 && job ? (
        <p className={s.quiet}>
          The first {missing.toLocaleString("en")} {missing === 1 ? "line is" : "lines are"} not
          shown here. The whole output is on the server, in the folder of the stack:{" "}
          <code>
            .orcargo/{environment}/jobs/{job.id}.jsonl
          </code>
        </p>
      ) : null}
      <Lines label="What it does">
        <pre className={s.output}>{lines.join("\n").trim()}</pre>
        {job?.running && !question ? <p className={s.quiet}>Working…</p> : null}
      </Lines>
      {problem ? (
        <Callout tone="bad" title="No news from the change" role="alert">
          {problem} The change itself may still run.
        </Callout>
      ) : null}
      {job && !job.running ? (
        job.problem ? (
          <Callout tone="bad" title="It did not work" role="alert">
            <pre className={s.output}>{job.problem}</pre>
          </Callout>
        ) : (
          <Callout title="Done" role="status" />
        )
      ) : null}
    </Window>
  );
}
