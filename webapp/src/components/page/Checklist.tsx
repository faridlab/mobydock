import { VisuallyHidden } from "@mantine/core";
import { IconCheck } from "@tabler/icons-react";
import type { ReactNode } from "react";
import { useT } from "@/lib/i18n";
import s from "./parts.module.css";

export interface ChecklistItem {
  key: string;
  label: ReactNode;
  /** Whether the step is behind. A done step is ticked in green and says nothing more. */
  done: boolean;
  /** What is still missing, in a line under the label. Shown only while the step is not done. */
  hint?: ReactNode;
  /** The way to fix it (a link, a button). Shown only while the step is not done. */
  action?: ReactNode;
}

/**
 * What must be true before something may be switched on, one line per condition: ticked in green when it holds,
 * hollow when it does not, and for each one still open the words on what is missing and the one control that
 * goes to where it is fixed. The count ("2 of 4") sits at the right of the title. It only reports: the switch it
 * guards stays the screen's, disabled with the reason until every item is done.
 *
 * The list is named by `label` for assistive technology; each item says "done" or "not done" in text a screen
 * reader reads, not by colour alone.
 */
export function Checklist({
  items,
  label,
  title,
}: {
  items: readonly ChecklistItem[];
  label: string;
  title?: ReactNode;
}) {
  const t = useT();
  const done = items.filter((item) => item.done).length;
  return (
    <div className={s.checklist}>
      <div className={s.checklistHead}>
        {title ? <p className={s.checklistTitle}>{title}</p> : null}
        <span className={s.checklistCount}>
          {t("shared.checklist.count", { done, total: items.length })}
        </span>
      </div>
      <ul className={s.checklistItems} aria-label={label}>
        {items.map((item) => (
          <li
            key={item.key}
            className={s.checklistItem}
            data-state={item.done ? "done" : "todo"}
            data-checklist-item={item.key}
          >
            <span className={s.checklistMark} aria-hidden>
              {item.done ? <IconCheck size={12} stroke={3} /> : null}
            </span>
            <div className={s.checklistText}>
              <p className={s.checklistLabel}>
                {item.label}
                <VisuallyHidden>
                  {" "}
                  {item.done ? t("shared.checklist.done") : t("shared.checklist.todo")}
                </VisuallyHidden>
              </p>
              {!item.done && item.hint ? <p className={s.checklistHint}>{item.hint}</p> : null}
            </div>
            {!item.done && item.action ? (
              <div className={s.checklistAction}>{item.action}</div>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
