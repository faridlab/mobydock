import type { ReactNode } from "react";
import s from "./desk.module.css";

/** The inside of a card with nothing in it: what is absent, then why that is fine
 *  or what would change it. Never a bare "no data". */
export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className={s.empty}>
      <div className={s.emptyBig}>{title}</div>
      {children}
    </div>
  );
}
