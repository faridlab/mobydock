import type { ComponentType, ReactNode } from "react";
import s from "./page/page.module.css";

/**
 * The art a whole area wears when it has no content to show: an empty list, a failed load, a page that is not there,
 * the wait while a screen arrives, a request that went through.
 *
 * The skeleton draws each with a quiet icon tile (or a loader, or placeholder rows) and keeps doing so. A product with
 * a mascot or illustrations of its own gives one component per kind (`setStateArt`) in its brand layer, and every
 * place of that kind draws it instead, with no edit to the engine's pages.
 */
export type StateArtKind =
  /** A list or a place that holds nothing yet (`EmptyState`, a table with no rows). */
  | "empty"
  /** A search or a filter that found nothing; a caller asks for it with `EmptyState art="noResults"`. */
  | "noResults"
  /** A load that failed for a reason asking again may cure (`LoadError`). */
  | "error"
  /** A load that could not reach the service: no connection. */
  | "offline"
  /** A load the person may not see (the service answered 401 or 403). */
  | "forbidden"
  /** A record that was deleted or never existed (404 on a read). */
  | "gone"
  /** An address that leads nowhere (the not-found page). */
  | "notFound"
  /** A screen of a module this workspace does not run. */
  | "moduleUnavailable"
  /** A signed-in person the workspace no longer counts as a member. */
  | "noMembership"
  /** A whole area while its content is on the way: the shell's first load, a screen being fetched, a dialog's form. */
  | "loading"
  /** A request that went through, said on a page of its own (a reset link sent, a password changed). */
  | "done";

/** Every kind, in the order above. */
export const STATE_ART_KINDS: readonly StateArtKind[] = [
  "empty",
  "noResults",
  "error",
  "offline",
  "forbidden",
  "gone",
  "notFound",
  "moduleUnavailable",
  "noMembership",
  "loading",
  "done",
];

/**
 * How much room the art has, so a product can size its drawing: `compact` in a card, a drawer or a side pane (the
 * skeleton's tile is 32px there), `area` over a section of a screen (40px), `page` as the subject of a whole page or
 * window (the not-found page, the shell's first load).
 */
export type StateArtPlace = "compact" | "area" | "page";

export interface StateArtProps {
  kind: StateArtKind;
  place: StateArtPlace;
}

const art = new Map<StateArtKind, ComponentType<StateArtProps>>();

/**
 * Give a kind of whole-area state the product's own drawing, or take it back with `null` (the skeleton's drawing
 * returns). Call it at start-up, before the first render, as the other `set*` switches are.
 *
 * The component is decorative: it is drawn inside an `aria-hidden` box, and the words beside it (a title, a body, a
 * status label) carry the meaning. It should draw in tokens (`var(--bb-ink)`), so it follows the person's look.
 */
export function setStateArt(
  kind: StateArtKind,
  component: ComponentType<StateArtProps> | null,
): void {
  if (component) art.set(kind, component);
  else art.delete(kind);
}

/** The product's drawing for a kind, if it gave one. */
export const stateArtFor = (kind: StateArtKind): ComponentType<StateArtProps> | undefined =>
  art.get(kind);

/**
 * The art of one whole-area state: the product's drawing for `kind` when it gave one, else `fallback`, the
 * skeleton's own (an icon tile, a loader).
 */
export function StateArt({
  kind,
  place,
  fallback,
}: {
  kind: StateArtKind;
  place: StateArtPlace;
  fallback: ReactNode;
}) {
  const Art = art.get(kind);
  if (!Art) return <>{fallback}</>;
  return (
    <div aria-hidden className={s.stateArt} data-state-art={kind} data-place={place}>
      <Art kind={kind} place={place} />
    </div>
  );
}
