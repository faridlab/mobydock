import { type ReactNode, useEffect, useId, useRef } from "react";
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
  useEffect(() => {
    const dialog = box.current;
    if (dialog && !dialog.open) dialog.showModal();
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
