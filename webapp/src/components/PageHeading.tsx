import { IconArrowLeft, IconChevronLeft, IconChevronRight } from "@tabler/icons-react";
import type { ReactNode } from "react";
import { appHref } from "@/lib/routerHistory";
import s from "./page/page.module.css";
import { DraftBadge } from "./primitives";

/**
 * The title block at the top of every page, engine pages and hand-written ones alike: a large title, a
 * supporting line, and the page's actions on the right. Each page renders its own so the heading can describe
 * what that page actually shows, rather than being pushed up into the shell and reconstructed from the route.
 *
 * A page that sits under another puts a way back above the title (`back`, usually a `BackLink`) or a trail of
 * places (`breadcrumb`). On a phone the title steps down a size and the actions wrap under it.
 */
export function PageHeading({
  title,
  sub,
  actions,
  draft,
  back,
  backButton,
  breadcrumb,
}: {
  title: ReactNode;
  /** One sentence under the title: what the page is for, or the scope and counts it shows. */
  sub?: ReactNode;
  /** The page's moves, on the right: the one filled action last, quiet ones before it. */
  actions?: ReactNode;
  /** Marks a screen still reading fixtures rather than the API. */
  draft?: boolean;
  /** A way back above the title: a `BackLink`. */
  back?: ReactNode;
  /** A square back button beside the title block, rather than a link above it: a `BackButton`. */
  backButton?: ReactNode;
  /** A trail of places above the title. */
  breadcrumb?: ReactNode;
}) {
  return (
    <header className={s.heading} data-back-button={backButton ? "" : undefined}>
      {backButton ? <div className={s.backButtonSlot}>{backButton}</div> : null}
      <div className={s.headingText}>
        {back ? <div className={s.back}>{back}</div> : null}
        {breadcrumb ? <nav className={s.crumbs}>{breadcrumb}</nav> : null}
        <div className={s.titleRow}>
          <h1 className={s.title}>{title}</h1>
          {draft ? <DraftBadge /> : null}
        </div>
        {sub ? <p className={s.sub}>{sub}</p> : null}
      </div>
      {actions ? <div className={`${s.actions} bb-action-row`}>{actions}</div> : null}
    </header>
  );
}

/**
 * The way back from a page, above its title: an arrow and where it goes ("Orders"). Give it an `href` for a
 * link, or an `onClick` (a router navigation, a history step) for a button.
 */
export function BackLink({
  children,
  href,
  onClick,
}: {
  children: ReactNode;
  href?: string;
  onClick?: () => void;
}) {
  const inside = (
    <>
      <IconArrowLeft size={14} stroke={1.8} aria-hidden />
      {children}
    </>
  );
  return href ? (
    <a className={s.backLink} href={appHref(href)} onClick={onClick}>
      {inside}
    </a>
  ) : (
    <button type="button" className={s.backLink} onClick={onClick}>
      {inside}
    </button>
  );
}

/** The square back button a `PageHeading` draws beside its title (`backButton`): an outlined chevron. */
export function BackButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      className={s.backButton}
      aria-label={label}
      title={label}
      onClick={onClick}
    >
      <IconChevronLeft size={20} stroke={1.5} aria-hidden />
    </button>
  );
}

/** A trail of places for a `PageHeading`'s `breadcrumb`: each a link but the last, split by a chevron. */
export function Crumbs({ items }: { items: readonly { label: string; onClick?: () => void }[] }) {
  return (
    <>
      {items.map((c, i) => (
        <span key={c.label} className={s.crumb}>
          {i > 0 ? (
            <span className={s.crumbSep} aria-hidden>
              <IconChevronRight size={16} stroke={1.5} />
            </span>
          ) : null}
          {c.onClick ? (
            <button type="button" className={s.backLink} onClick={c.onClick}>
              {c.label}
            </button>
          ) : (
            <span>{c.label}</span>
          )}
        </span>
      ))}
    </>
  );
}
