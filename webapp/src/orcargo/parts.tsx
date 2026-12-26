import { type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { ToneChip } from "@/components/desk/ToneChip";
import s from "./page.module.css";
import { OUTCOMES, type Outcome } from "./report";

export function Mark({ outcome }: { outcome: Outcome }) {
  const { word, tone } = OUTCOMES[outcome];
  return <ToneChip tone={tone}>{word}</ToneChip>;
}

export function Button({
  tone = "plain",
  ...rest
}: { tone?: "plain" | "main" | "danger" } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" className={s.button} data-tone={tone} {...rest} />;
}

/** A window over the page. The browser keeps the keyboard inside it and closes it with Escape. */
export function Window({
  title,
  wide = false,
  onClose,
  children,
  footer,
}: {
  title: string;
  wide?: boolean;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const box = useRef<HTMLDialogElement>(null);
  const label = useId();
  useLayoutEffect(() => {
    const dialog = box.current;
    // The row that the window was opened from: its button may be another one when the window closes.
    const row = document.activeElement?.closest("li");
    if (dialog && !dialog.open) {
      dialog.showModal();
      dialog.querySelector<HTMLElement>("[data-first]")?.focus();
    }
    // Closing before it leaves the page puts the keyboard back where it was.
    return () => {
      dialog?.close?.();
      // What opened it may be gone or off by now; then the keyboard goes on from the screen, not from the top.
      queueMicrotask(() => {
        if (document.activeElement !== document.body) return;
        const near = row?.isConnected ? row.querySelector<HTMLElement>("button:enabled, a") : null;
        (near ?? document.querySelector("main"))?.focus();
      });
    };
  }, []);
  return (
    <dialog
      ref={box}
      className={s.window}
      data-wide={wide || undefined}
      aria-labelledby={label}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <div className={s.windowHead}>
        <h2 id={label} className={s.windowTitle}>
          {title}
        </h2>
        <Button onClick={onClose}>Close</Button>
      </div>
      <div className={s.windowBody}>{children}</div>
      {footer ? <div className={s.windowFoot}>{footer}</div> : null}
    </dialog>
  );
}

/**
 * For an act that takes away what the keyboard was on, once the list is read again: it goes on from the screen,
 * or from a control of it that is named.
 */
export function toScreen(at = "main"): void {
  // After the next picture: a window that closes first would give the keyboard back to what is going.
  requestAnimationFrame(() => setTimeout(() => document.querySelector<HTMLElement>(at)?.focus()));
}

/** Text that grows at its end. It stays at the end, unless the person scrolled up to read. */
export function Lines({ label, children }: { label: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  // After every render: new lines are the only reason this renders.
  useEffect(() => {
    if (box.current && atEnd.current) box.current.scrollTop = box.current.scrollHeight;
  });
  return (
    <section
      ref={box}
      className={s.lines}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: the keyboard must be able to scroll it
      tabIndex={0}
      aria-label={label}
      onScroll={(event) => {
        const { scrollHeight, scrollTop, clientHeight } = event.currentTarget;
        atEnd.current = scrollHeight - scrollTop - clientHeight < 40;
      }}
    >
      {children}
    </section>
  );
}

/** A moment that the API gives in seconds since 1970. */
export const moment = (seconds: number) =>
  new Date(seconds * 1000).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });

/** Something to take away from the page, with a button that copies it. */
export function Copy({ label, value, long }: { label: string; value: string; long?: boolean }) {
  const [done, setDone] = useState<string | null>(null);
  const box = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const id = useId();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setDone("Copied.");
    } catch {
      box.current?.select();
      setDone("The browser did not allow it. The text is selected: copy it yourself.");
    }
  };
  return (
    <div className={s.field}>
      <label className={s.field} htmlFor={id}>
        <span>{label}</span>
        {long ? (
          // Where the box does not grow with its text, three lines hold a record on a phone.
          <textarea
            id={id}
            ref={box}
            readOnly
            rows={3}
            value={value}
            onFocus={(event) => event.target.select()}
          />
        ) : (
          <input
            id={id}
            ref={box}
            readOnly
            value={value}
            onFocus={(event) => event.target.select()}
          />
        )}
      </label>
      <div className={s.actions}>
        <Button onClick={() => void copy()}>Copy</Button>
        <span className={s.quiet} role="status">
          {done}
        </span>
      </div>
    </div>
  );
}
