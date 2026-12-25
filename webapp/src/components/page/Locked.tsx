import { IconLock } from "@tabler/icons-react";
import { type ReactNode, useId } from "react";
import { useT } from "@/lib/i18n";
import s from "./locked.module.css";

/** The props to spread on a locked control: it is switched off and described by the reason. */
export interface LockedControl {
  disabled?: true;
  "aria-describedby"?: string;
}

/** The lock glyph and its reason, beside or under the control it explains. */
export function Lock({
  reason,
  id,
  block = false,
}: {
  /** Why the control is locked, and what would unlock it: "Only an owner can do this". */
  reason?: ReactNode;
  id?: string;
  /** On a line of its own, under the control. */
  block?: boolean;
}) {
  const t = useT();
  return (
    <span className={s.lock} id={id} data-block={block || undefined}>
      <IconLock size={14} stroke={1.8} aria-hidden />
      <span>{reason ?? t("shared.locked.reason")}</span>
    </span>
  );
}

/**
 * A control or a section the person may not use, kept in its place and shown locked with the reason, instead of
 * left out. The reason matters as much as the lock: a person who sees a missing button has nothing to ask about,
 * and one who sees a locked button with "Only an owner can refund" knows whom to ask.
 *
 * ```tsx
 * // One control: the function gets the props to spread on it.
 * <Locked locked={!can("order.refund")} reason="Only an owner can refund">
 *   {(lock) => <Button {...lock}>Refund</Button>}
 * </Locked>
 *
 * // A section: its form controls are switched off together and it is dimmed, with the reason above it.
 * <Locked locked={!can("store.pay")} reason="Payout details are for owners" block>
 *   <PayoutForm />
 * </Locked>
 * ```
 *
 * Not locked (`locked` false), it draws nothing of its own: a function child is called with no props and any other
 * child is returned as it is, so a screen can wrap a control without a branch. `locked` is true unless told
 * otherwise, which suits a part that is locked for everyone (a feature switched off); to lock by permission pass
 * `locked={useLacks("order.refund")}` (see `useLacks`), the same test the menu's `MenuItem.locked` makes.
 *
 * What the lock can do is UX only: a disabled fieldset switches off the form controls inside a section, and a
 * pointer-events rule the rest, but the service must refuse the change from a role without the permission.
 */
export function Locked({
  locked = true,
  reason,
  block = false,
  children,
}: {
  locked?: boolean;
  reason?: ReactNode;
  /** The sentence on a line of its own above the part, instead of after the control. */
  block?: boolean;
  children: ReactNode | ((control: LockedControl) => ReactNode);
}) {
  const id = useId();
  if (!locked) return <>{typeof children === "function" ? children({}) : children}</>;
  if (typeof children === "function") {
    return (
      <span className={s.locked} data-block={block || undefined} data-locked>
        {children({ disabled: true, "aria-describedby": id })}
        <Lock reason={reason} id={id} block={block} />
      </span>
    );
  }
  return (
    <div className={s.section} data-locked>
      <Lock reason={reason} id={id} block />
      <fieldset className={s.fieldset} disabled aria-describedby={id}>
        {children}
      </fieldset>
    </div>
  );
}
