import type { ReactNode } from "react";
import s from "../page.module.css";
import { Window } from "../parts";
import { Problem, useSending } from "./fields";

/** Says what an act does, and does it when the person says so. */
export function ActWindow({
  title,
  yes,
  danger = false,
  work,
  onClose,
  children,
}: {
  title: string;
  yes: string;
  danger?: boolean;
  work: () => Promise<void>;
  onClose: () => void;
  children: ReactNode;
}) {
  const sending = useSending();
  return (
    <Window
      title={title}
      onClose={onClose}
      footer={
        <button
          type="submit"
          form="act"
          className={s.button}
          data-tone={danger ? "danger" : "main"}
          disabled={sending.held}
        >
          {yes}
        </button>
      }
    >
      <form id="act" className={s.form} onSubmit={sending.submit(work)}>
        {children}
        <Problem state={sending} />
      </form>
    </Window>
  );
}
