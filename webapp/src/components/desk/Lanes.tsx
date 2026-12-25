import { Fragment } from "react";
import { useT } from "@/lib/i18n";
import s from "./desk.module.css";

/**
 * The lanes look for Mantine Tabs: a warm track, the chosen tab lifted onto
 * it as a white chip. Pass as `classNames` so Tabs keeps its roles, keyboard
 * handling and panels — only the paint changes.
 */
export const laneTabs = { list: s.lanes, tab: s.lane } as const;

/**
 * Where a screen sits: each ancestor a link back, the current page in ink.
 * A drilled-in screen opens with these so the way out is never the browser's
 * back button.
 */
export function Crumbs({
  trail,
  current,
}: {
  trail: { label: string; onClick?: () => void }[];
  current: string;
}) {
  const t = useT();
  return (
    <nav className={s.crumbs} aria-label={t("inputs.desk.crumbs")}>
      {trail.map((c) => (
        <Fragment key={c.label}>
          {c.onClick ? (
            <button type="button" onClick={c.onClick}>
              {c.label}
            </button>
          ) : (
            <span>{c.label}</span>
          )}
          <span aria-hidden="true">›</span>
        </Fragment>
      ))}
      <b>{current}</b>
    </nav>
  );
}
