import { useMediaQuery } from "@mantine/hooks";
import { ReactQueryDevtools } from "@tanstack/react-query-devtools";
import { CSP_NONCE } from "@/lib/cspNonce";

/** Under this screen width the devtools' floating button is left out. */
export const DEVTOOLS_MIN_WIDTH = 640;

/**
 * The button's size. The library draws it at 48 px (its logo at 64); here it is a dot that fits the 12 px strip the
 * icon rail leaves under the person's avatar, which is also the strip the shell leaves under every card.
 */
export const DEVTOOLS_BUTTON_SIZE = 12;

/** Where the dot sits: at the left foot, under the rail's avatar, centred on the rail (64 px wide). */
const RAIL_CENTRE = 32;

const BUTTON_STYLE = `
[data-devtools-dock] .tsqd-open-btn-container {
  width: ${DEVTOOLS_BUTTON_SIZE}px !important;
  height: ${DEVTOOLS_BUTTON_SIZE}px !important;
  padding: 0 !important;
  opacity: 0.5;
  transition: opacity 120ms;
}
[data-devtools-dock] .tsqd-open-btn-container:hover,
[data-devtools-dock] .tsqd-open-btn-container:focus-visible { opacity: 1; }
[data-devtools-dock] .tsqd-open-btn-container > div,
[data-devtools-dock] .tsqd-open-btn-container svg {
  width: ${DEVTOOLS_BUTTON_SIZE}px !important;
  height: ${DEVTOOLS_BUTTON_SIZE}px !important;
}
`;

/**
 * TanStack Query's devtools, in development only (the library renders nothing in a production build).
 *
 * The button is a small dot at the left foot, in the strip under the rail's avatar. Everything else on the screen
 * is somebody's: the rail's bell and avatar sit right above it (a 48 px button there covered both, so neither could
 * be clicked), the middle of the bottom edge held the last rows of a table, and the bottom right is a save bar's
 * main button and a notice. The 12 px strip below the shell's cards holds nothing, so a dot that size covers none
 * of it. The dock is a plain fixed box, with no transform, so the panel the button opens keeps its own fixed
 * position. On a phone screen the button covered the last row wherever it stood, and a phone has no room to read
 * the panel anyway, so there it is not drawn.
 */
export function QueryDevtools() {
  const wide = useMediaQuery(`(min-width: ${DEVTOOLS_MIN_WIDTH}px)`, true, {
    getInitialValueInEffect: false,
  });
  // The library draws nothing in a production build; neither does the dock, so no inline style reaches a build.
  if (!wide || !import.meta.env.DEV) return null;
  return (
    <div
      data-devtools-dock
      style={{
        position: "fixed",
        bottom: 0,
        left: RAIL_CENTRE - DEVTOOLS_BUTTON_SIZE / 2,
        zIndex: 100000,
      }}
    >
      <style nonce={CSP_NONCE}>{BUTTON_STYLE}</style>
      <ReactQueryDevtools initialIsOpen={false} buttonPosition="relative" styleNonce={CSP_NONCE} />
    </div>
  );
}
