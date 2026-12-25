import { IconAlertTriangle, IconInfoCircle } from "@tabler/icons-react";
import type { ComponentType, ReactNode } from "react";
import s from "./parts.module.css";

export type CalloutTone = "neutral" | "warn" | "bad";

/**
 * A short message in a well, never a card: what to do next on a record ("Pack and arrange the shipment before
 * 15 Nov"), with the one button that does it; or, `compact`, a note somebody left (a buyer's note on an order
 * line) in a grey well with radius 10.
 *
 * `neutral` is the grey well; `warn` and `bad` take the amber and red of the status language for something
 * that needs the reader (a paid order that cannot be fulfilled). The action sits on the right, and under the
 * text on a phone.
 */
export function Callout({
  tone = "neutral",
  icon,
  title,
  children,
  action,
  compact = false,
  ...rest
}: {
  tone?: CalloutTone;
  /** The mark on the left; an info mark by default, a warning mark for `warn` and `bad`. `null` for none. */
  icon?: ComponentType<{ size?: number | string; stroke?: number }> | null;
  title?: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  compact?: boolean;
} & Omit<React.HTMLAttributes<HTMLDivElement>, "title" | "children">) {
  const Icon =
    icon === undefined ? (tone === "neutral" ? IconInfoCircle : IconAlertTriangle) : icon;
  return (
    <div {...rest} className={s.callout} data-tone={tone} data-compact={compact || undefined}>
      {Icon ? (
        <span className={s.calloutIcon} aria-hidden>
          <Icon size={compact ? 16 : 18} stroke={1.6} />
        </span>
      ) : null}
      <div className={s.calloutText}>
        {title ? <p className={s.calloutTitle}>{title}</p> : null}
        {children !== undefined && children !== null ? (
          <div className={s.calloutBody}>{children}</div>
        ) : null}
      </div>
      {action ? <div className={s.calloutAction}>{action}</div> : null}
    </div>
  );
}
