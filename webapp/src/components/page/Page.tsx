import type { ReactNode } from "react";
import { PageHeading } from "../PageHeading";
import s from "./page.module.css";

/**
 * How wide a page's content may run:
 * - `form`: a form or a settings column (720px), so lines of fields stay readable;
 * - `wide`: a page of several cards or a table (1120px);
 * - `full`: the whole column, as an engine list does.
 *
 * The same names are the CSS variables `--bb-page-form` and `--bb-page-wide` in `theme/tokens.css`. A
 * hand-written screen picks one of these and never a width of its own.
 */
export type PageWidth = "form" | "wide" | "full";

export const PAGE_WIDTH = {
  form: "var(--bb-page-form)",
  wide: "var(--bb-page-wide)",
  full: "none",
} as const;

/**
 * A hand-written screen's frame: the page heading, then the body as a column of cards, both kept to one of the
 * page widths so the heading's actions line up with the content's right edge.
 */
export function Page({
  title,
  sub,
  actions,
  back,
  backButton,
  breadcrumb,
  draft,
  width = "wide",
  children,
}: {
  title: ReactNode;
  sub?: ReactNode;
  actions?: ReactNode;
  back?: ReactNode;
  /** The square back button beside the title (`BackButton`), for a screen headed by a trail of places. */
  backButton?: ReactNode;
  breadcrumb?: ReactNode;
  draft?: boolean;
  width?: PageWidth;
  children?: ReactNode;
}) {
  return (
    <div className={s.page} data-width={width}>
      <PageHeading
        title={title}
        sub={sub}
        actions={actions}
        back={back}
        backButton={backButton}
        breadcrumb={breadcrumb}
        draft={draft}
      />
      <div className={s.pageBody}>{children}</div>
    </div>
  );
}
