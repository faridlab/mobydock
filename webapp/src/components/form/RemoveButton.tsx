import { IconX } from "@tabler/icons-react";
import s from "./removeButton.module.css";

/**
 * The one way to remove an item from a list a person is editing (a row, a price tier, a zone): a bare cross that
 * stays quiet until pointed at, in a 40px round tap target. `label` names what goes ("Remove bank account 2"),
 * since the cross alone says nothing to assistive technology.
 */
export function RemoveButton({
  label,
  onClick,
  disabled,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className={s.remove}
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      data-remove
    >
      <IconX size={16} stroke={1.8} aria-hidden />
    </button>
  );
}
