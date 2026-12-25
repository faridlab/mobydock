import type { ReactNode } from "react";
import s from "./screenHead.module.css";

/**
 * The head a People screen opens with, as the overview and the directory do:
 * an eyebrow naming where it is, the title (often the period it shows), one
 * sentence with the scope and the counts that matter, and the screen's moves
 * on the right.
 */
export function ScreenHead({
  eyebrow,
  title,
  sentence,
  side,
}: {
  eyebrow: string;
  title: ReactNode;
  sentence?: ReactNode;
  side?: ReactNode;
}) {
  return (
    <header className={s.head}>
      <div className={s.text}>
        <div className={s.eyebrow}>{eyebrow}</div>
        <h1 className={s.title}>{title}</h1>
        {sentence ? <p className={s.sentence}>{sentence}</p> : null}
      </div>
      {side ? <div className={s.side}>{side}</div> : null}
    </header>
  );
}
