import { Input } from "@mantine/core";
import { useId } from "@mantine/hooks";
import { IconX } from "@tabler/icons-react";
import { type ClipboardEvent, type KeyboardEvent, useRef, useState } from "react";
import { SortableGrid } from "@/components/SortableGrid";
import { useT } from "@/lib/i18n";
import s from "./chipInput.module.css";

/** Split typed or pasted text into values: commas, semicolons and line breaks part them. */
export function splitChips(text: string): string[] {
  return text
    .split(/[,;\n\r]+/)
    .map((part) => part.trim())
    .filter(Boolean);
}

/**
 * The values after adding `incoming` to `value`: trimmed, empty ones and repeats (any case) dropped, and no
 * more than `max` kept.
 */
export function addChips(
  value: readonly string[],
  incoming: readonly string[],
  max?: number,
): string[] {
  const next = [...value];
  const seen = new Set(next.map((v) => v.toLowerCase()));
  for (const raw of incoming) {
    const chip = raw.trim();
    if (!chip || seen.has(chip.toLowerCase())) continue;
    if (max !== undefined && next.length >= max) break;
    seen.add(chip.toLowerCase());
    next.push(chip);
  }
  return next;
}

/**
 * A list of short values as chips: tags, keywords, allowed domains, SKUs.
 *
 * - **Enter** or **comma** adds what is typed; leaving the field adds it too.
 * - **Backspace** in the empty field removes the last chip.
 * - **Paste** a comma list (or lines) and each one becomes a chip.
 * - A repeat, in any case, is ignored; `maxItems` caps the count.
 * - `reorderable` lets a chip be dragged into place, or moved with the keyboard (Space on a chip, arrows,
 *   Space), as `SortableGrid` does.
 *
 * Plain controlled component: `value` is the array and `onChange` gets the new one.
 */
export function ChipInput({
  value,
  onChange,
  label,
  description,
  error,
  required,
  placeholder,
  disabled = false,
  maxItems,
  reorderable = false,
  id,
}: {
  value: readonly string[];
  onChange: (value: string[]) => void;
  label?: string;
  description?: string;
  error?: string;
  required?: boolean;
  placeholder?: string;
  disabled?: boolean;
  maxItems?: number;
  reorderable?: boolean;
  id?: string;
}) {
  const t = useT();
  const fieldId = useId(id);
  const field = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const full = maxItems !== undefined && value.length >= maxItems;

  const commit = (incoming: string[]) => {
    const next = addChips(value, incoming, maxItems);
    if (next.length !== value.length) onChange(next);
    setText("");
  };
  const removeAt = (index: number) => onChange(value.filter((_, i) => i !== index));

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" || e.key === ",") {
      // Enter in a form submits it; here it adds the chip, so it never reaches the form. A keyboard that
      // reports no key for the comma is caught by `onChange` below.
      e.preventDefault();
      commit(splitChips(text));
    } else if (e.key === "Backspace" && text === "" && value.length > 0) {
      removeAt(value.length - 1);
    }
  };

  const onPaste = (e: ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData("text");
    if (!/[,;\n\r]/.test(pasted)) return; // one value: let it land in the field as typed
    e.preventDefault();
    commit(splitChips(text + pasted));
  };

  const chip = (item: string, index: number, handle?: object) => (
    <span className={s.chip}>
      <span className={s.chipText} {...handle} title={item}>
        {item}
      </span>
      <button
        type="button"
        className={s.chipRemove}
        disabled={disabled}
        aria-label={t("shared.chips.remove", { chip: item })}
        onClick={() => removeAt(index)}
      >
        <IconX size={12} stroke={2} aria-hidden />
      </button>
    </span>
  );

  return (
    <Input.Wrapper
      id={fieldId}
      label={label}
      description={description}
      error={error}
      required={required}
    >
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: a click anywhere in the well only moves focus to the field, which has its own keys */}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: see above */}
      <div
        className={s.well}
        data-error={error ? true : undefined}
        data-disabled={disabled ? true : undefined}
        onClick={() => field.current?.focus()}
      >
        {value.length > 0 ? (
          reorderable ? (
            <SortableGrid
              items={value}
              getId={(item) => item}
              nameOf={(item) => item}
              label={label ?? t("shared.chips.list")}
              gap={6}
              disabled={disabled}
              onReorder={(ids) => onChange(ids)}
              renderItem={(item, index, handle) => chip(item, index, handle)}
            />
          ) : (
            <ul className={s.chips} aria-label={label ?? t("shared.chips.list")}>
              {value.map((item, index) => (
                <li key={item}>{chip(item, index)}</li>
              ))}
            </ul>
          )
        ) : null}
        <input
          ref={field}
          id={fieldId}
          className={s.text}
          value={text}
          disabled={disabled || full}
          placeholder={
            value.length === 0 ? (placeholder ?? t("shared.chips.placeholder")) : undefined
          }
          onChange={(e) => {
            const typed = e.currentTarget.value;
            if (/[,;]/.test(typed)) commit(splitChips(typed));
            else setText(typed);
          }}
          onKeyDown={onKeyDown}
          onPaste={onPaste}
          onBlur={() => text.trim() && commit(splitChips(text))}
        />
      </div>
    </Input.Wrapper>
  );
}
