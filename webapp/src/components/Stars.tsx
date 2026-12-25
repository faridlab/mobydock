import { IconStarFilled } from "@tabler/icons-react";
import { useT } from "@/lib/i18n";
import s from "./stars.module.css";

/**
 * A rating shown as stars: `value` of `max` filled in gold, the rest a quiet grey, read out as "4 of 5 stars".
 * A value between whole stars is rounded to the nearest one. For reading only; a rating to pick is the form's
 * `RatingInput`.
 */
export function Stars({
  value,
  max = 5,
  size = 14,
}: {
  value: number;
  max?: number;
  size?: number;
}) {
  const t = useT();
  const filled = Math.max(0, Math.min(max, Math.round(value)));
  return (
    <span
      className={s.stars}
      role="img"
      aria-label={t("shared.stars.label", { value: filled, max })}
      data-stars={filled}
    >
      {Array.from({ length: max }, (_, i) => (
        <IconStarFilled
          // biome-ignore lint/suspicious/noArrayIndexKey: the stars are positions, never reordered
          key={i}
          size={size}
          className={i < filled ? s.on : s.off}
          aria-hidden
        />
      ))}
    </span>
  );
}
