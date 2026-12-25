import { type KeyboardEvent, useId, useRef, useState } from "react";
import { useT } from "@/lib/i18n";
import { DateTimeInput } from "./DateTimeInput";
import s from "./slotPicker.module.css";

export interface Slot {
  id: string;
  /** What the pill says: "Today 14.00–16.00". */
  label: string;
  /** A second, quieter line: "in 3 hours". */
  hint?: string;
  /** The moment it stands for, a UTC instant with a `Z`. */
  value: string;
}

/**
 * One moment chosen from a few offered slots (a courier's pickup windows, delivery days), as pills, with
 * "Other time" for a moment of the person's own in the store's zone (`DateTimeInput`). The value is the chosen
 * moment as a UTC instant, or null. Which slots to offer is the screen's: this part only shows and picks.
 *
 * The pills are a radio group: one is chosen, the arrow keys move the choice, and every pill is at least 40px
 * tall so a thumb can hit it.
 */
export function SlotPicker({
  slots,
  value,
  onChange,
  label,
  error,
  disabled = false,
  minDate,
}: {
  slots: Slot[];
  value: string | null;
  onChange: (value: string | null) => void;
  label: string;
  error?: string;
  disabled?: boolean;
  /** The earliest day the "Other time" calendar offers. */
  minDate?: Date;
}) {
  const t = useT();
  const labelId = useId();
  const matched = slots.find((slot) => slot.value === value);
  // "Other time" is chosen when the person picked it, or when the value is a moment no slot stands for.
  const [own, setOwn] = useState(() => value !== null && !matched);
  const custom = own || (value !== null && !matched);
  const group = useRef<HTMLDivElement>(null);
  const options = [...slots.map((slot) => slot.id), "__other"];
  const chosen = custom ? "__other" : matched?.id;

  const choose = (id: string) => {
    if (id === "__other") {
      setOwn(true);
      if (matched) onChange(null);
      return;
    }
    setOwn(false);
    onChange(slots.find((slot) => slot.id === id)?.value ?? null);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const step =
      e.key === "ArrowRight" || e.key === "ArrowDown"
        ? 1
        : e.key === "ArrowLeft" || e.key === "ArrowUp"
          ? -1
          : 0;
    if (!step) return;
    e.preventDefault();
    const next = (index + step + options.length) % options.length;
    choose(options[next] as string);
    group.current?.querySelectorAll<HTMLButtonElement>("[role=radio]")[next]?.focus();
  };

  return (
    <div>
      <span id={labelId} className={s.slotLabel}>
        {label}
      </span>
      <div ref={group} role="radiogroup" aria-labelledby={labelId} className={s.slots}>
        {[...slots, null].map((slot, index) => {
          const id = slot ? slot.id : "__other";
          const checked = chosen === id;
          // Only the chosen pill (or the first, when none is) is in the tab order, as a radio group is.
          const tabbable = chosen ? checked : index === 0;
          return (
            // biome-ignore lint/a11y/useSemanticElements: a pill with two lines of text is a button in the radio pattern; a native radio cannot hold the hint
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={checked}
              tabIndex={tabbable ? 0 : -1}
              disabled={disabled}
              className={s.slot}
              onClick={() => choose(id)}
              onKeyDown={(e) => onKeyDown(e, index)}
            >
              <span>{slot ? slot.label : t("shared.slots.other")}</span>
              {slot?.hint ? <span className={s.slotHint}>{slot.hint}</span> : null}
            </button>
          );
        })}
      </div>
      {custom ? (
        <div style={{ marginTop: 10 }}>
          <DateTimeInput
            label={t("shared.slots.otherLabel")}
            value={matched ? null : value}
            onChange={onChange}
            disabled={disabled}
            minDate={minDate}
          />
        </div>
      ) : null}
      {error ? (
        <p className={s.slotError} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
