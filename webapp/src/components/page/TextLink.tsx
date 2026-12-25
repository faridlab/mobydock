import { IconArrowUpRight } from "@tabler/icons-react";
import { Link } from "@tanstack/react-router";
import type { MouseEvent, ReactNode } from "react";
import s from "./parts.module.css";

/**
 * A link inside a card's text ("See the payment", a phone number to call): the accent colour that marks a link,
 * underlined on hover, with an optional trailing arrow for a link that opens another record. It is a router link
 * with `to`, a plain link with `href` (`tel:`, `mailto:`, another site), or a button with `onClick` (a quiet
 * "Change" that opens a field in place). A page's way back is a `BackLink`, and a page's moves are buttons.
 */
export function TextLink({
  children,
  to,
  href,
  onClick,
  arrow = false,
  size,
  target,
  rel,
  title,
  "aria-label": ariaLabel,
}: {
  children: ReactNode;
  /** A screen of this app. */
  to?: string;
  /** Any other address. */
  href?: string;
  /** No address: the link does something on this screen. */
  onClick?: (event: MouseEvent<HTMLElement>) => void;
  /** A trailing arrow: the link opens another record. */
  arrow?: boolean;
  /** The text size in px; the text around it by default. */
  size?: number;
  target?: string;
  rel?: string;
  title?: string;
  "aria-label"?: string;
}) {
  const body = (
    <>
      <span>{children}</span>
      {arrow ? (
        <IconArrowUpRight size={14} stroke={1.8} aria-hidden className={s.textLinkArrow} />
      ) : null}
    </>
  );
  const shared = {
    className: s.textLink,
    style: size ? { fontSize: size } : undefined,
    title,
    "aria-label": ariaLabel,
    "data-arrow": arrow || undefined,
  };
  if (to !== undefined)
    return (
      <Link {...shared} to={to as never} onClick={onClick}>
        {body}
      </Link>
    );
  if (href !== undefined)
    return (
      <a {...shared} href={href} target={target} rel={rel} onClick={onClick}>
        {body}
      </a>
    );
  return (
    <button {...shared} type="button" onClick={onClick}>
      {body}
    </button>
  );
}
