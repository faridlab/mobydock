import { IconChevronDown, IconChevronUp } from "@tabler/icons-react";
import { useEffect } from "react";
import { formatNumber } from "@/lib/format";
import { useT } from "@/lib/i18n";
import s from "./walkPager.module.css";

/**
 * "4 of 50" with a step either way, through the records on the list page a
 * record was opened from, in that list's order (a person's file, or any
 * record screen). J and K step too, as they do in
 * the decision queue, unless someone is typing.
 */
export function WalkPager({
  at,
  of,
  label,
  onStep,
}: {
  /** Zero-based place in the list. */
  at: number;
  of: number;
  /** The list it walks, for the buttons' names. */
  label: string;
  onStep: (by: 1 | -1) => void;
}) {
  const t = useT();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el?.closest("input, textarea, select, [contenteditable=true]")) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "j" && at < of - 1) onStep(1);
      if (e.key === "k" && at > 0) onStep(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [at, of, onStep]);

  return (
    <span className={s.walk}>
      <span className={s.walkCount}>
        {formatNumber(at + 1)} <span>{t("shell.walk.of", { total: formatNumber(of) })}</span>
      </span>
      <button
        type="button"
        className={s.walkStep}
        aria-label={t("shell.walk.prev", { label })}
        title={t("shell.walk.prevKey")}
        disabled={at === 0}
        onClick={() => onStep(-1)}
      >
        <IconChevronUp size={15} />
      </button>
      <button
        type="button"
        className={s.walkStep}
        aria-label={t("shell.walk.next", { label })}
        title={t("shell.walk.nextKey")}
        disabled={at >= of - 1}
        onClick={() => onStep(1)}
      >
        <IconChevronDown size={15} />
      </button>
    </span>
  );
}
