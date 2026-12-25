import { IconRefresh } from "@tabler/icons-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { ToneChip } from "@/components/desk/ToneChip";
import { Callout } from "@/components/page/Callout";
import { Card } from "@/components/page/Card";
import { OUTCOMES, type Outcome, type Report, summary } from "./report";
import s from "./status.module.css";

/** How long the page waits before it looks again. */
export const EVERY_MS = 60_000;

const time = (at: Date) =>
  at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });

function Mark({ outcome }: { outcome: Outcome }) {
  const { word, tone } = OUTCOMES[outcome];
  return <ToneChip tone={tone}>{word}</ToneChip>;
}

/** The same as `mobydock status`, looked at again every minute while the page is in view. */
export function StatusPage() {
  const [seen, setSeen] = useState<{ report: Report; at: Date } | null>(null);
  const [problem, setProblem] = useState(false);
  const [looking, setLooking] = useState(false);
  const busy = useRef(false);

  const look = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    setLooking(true);
    try {
      const answer = await fetch("status.json", { cache: "no-store" });
      if (!answer.ok) throw new Error(String(answer.status));
      const report = (await answer.json()) as Report;
      setSeen({ report, at: new Date() });
      setProblem(false);
      document.title = `${report.outcome === "fail" ? "(!) " : ""}${report.name} ${report.environment}`;
    } catch {
      setProblem(true);
      document.title = "(?) Mobydock";
    } finally {
      busy.current = false;
      setLooking(false);
    }
  }, []);

  useEffect(() => {
    const lookInView = () => {
      if (!document.hidden) void look();
    };
    lookInView();
    const timer = setInterval(lookInView, EVERY_MS);
    document.addEventListener("visibilitychange", lookInView);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", lookInView);
    };
  }, [look]);

  const report = seen?.report;
  const services = report?.services ?? [];
  return (
    <main className={s.page}>
      <header className={s.head}>
        <div className={s.names}>
          <h1 className={s.title}>{report?.name ?? "Mobydock"}</h1>
          {report ? <p className={s.environment}>{report.environment}</p> : null}
        </div>
        <button type="button" className={s.again} onClick={() => void look()} disabled={looking}>
          <IconRefresh size={16} stroke={1.8} aria-hidden />
          {looking ? "Looking…" : "Look again"}
        </button>
      </header>

      {problem ? (
        <Callout tone="bad" title="Mobydock gives no answer" role="alert">
          {seen
            ? `What you see below is from ${time(seen.at)} and may no longer be true.`
            : "Is `mobydock web` still running, and the SSH tunnel open?"}
        </Callout>
      ) : null}

      {report && seen ? (
        <div className={s.body} data-old={problem || undefined}>
          <p className={s.summary} role="status">
            {/* An old answer must not look like a good one. */}
            {problem ? <ToneChip>Old</ToneChip> : <Mark outcome={report.outcome} />}
            <strong>{summary(report)}</strong>
            <span className={s.at}>Seen at {time(seen.at)}</span>
          </p>

          {services.length > 0 ? (
            <Card title="Services" flush>
              <ul className={s.rows}>
                {services.map((one) => (
                  <li key={`${one.service}/${one.container}`} className={s.row}>
                    <span className={s.mark}>
                      <Mark outcome={one.outcome} />
                    </span>
                    <span className={s.what}>
                      <span className={s.name}>{one.container || one.service}</span>
                      <span className={s.detail}>
                        {[one.state, one.health, one.since]
                          .filter((word) => word && word !== "-")
                          .join(" · ")}
                      </span>
                    </span>
                    <span className={s.version}>{one.version}</span>
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}

          <Card title="Machine and application" flush>
            <ul className={s.rows}>
              {report.findings.map((one) => (
                <li key={`${one.label}/${one.detail}`} className={s.row}>
                  <span className={s.mark}>
                    <Mark outcome={one.outcome} />
                  </span>
                  <span className={s.what}>
                    <span className={s.name}>{one.label}</span>
                    <span className={s.detail}>{one.detail}</span>
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      ) : problem ? null : (
        <p className={s.first} role="status">
          Looking at the stack…
        </p>
      )}
    </main>
  );
}
