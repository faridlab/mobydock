import { createContext, useContext } from "react";

/** The address parameter that names the section a paged editor shows, so a link can open it. */
export const SECTION_PARAM = "section";

/**
 * Which section a paged editor shows, and how to show another. Absent outside a paged editor, where every
 * section is shown and none is hidden.
 */
export interface PagedSections {
  /** The id of the section shown; null until the sections have registered. */
  current: string | null;
  select(id: string): void;
}

export const PagedSectionsContext = createContext<PagedSections | null>(null);

/** The section the address asks for (`?section=<id>`), if any. */
export function sectionFromAddress(): string | null {
  if (typeof window === "undefined") return null;
  return new URLSearchParams(window.location.search).get(SECTION_PARAM);
}

/** Write the shown section into the address without adding a history entry, other parameters kept. */
export function writeSectionToAddress(id: string): void {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  if (url.searchParams.get(SECTION_PARAM) === id) return;
  url.searchParams.set(SECTION_PARAM, id);
  window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
}

/**
 * Show another section of a paged editor, from anywhere inside it: a control that jumps to the section holding
 * a problem. A no-op outside a paged editor, where every section is already shown.
 */
export function useSelectSection(): (id: string) => void {
  const paged = useContext(PagedSectionsContext);
  return paged?.select ?? noop;
}
const noop = () => {};

/** The id of the section a paged editor shows now, or null when it is not paged. */
export function usePagedSection(): string | null {
  return useContext(PagedSectionsContext)?.current ?? null;
}
