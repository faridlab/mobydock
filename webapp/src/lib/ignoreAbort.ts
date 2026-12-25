/**
 * Keep a cancelled request from showing as an uncaught error.
 *
 * A request cancelled on purpose (a screen closed, a query cancelled, a feed stopped) ends as an `AbortError`
 * that its caller receives and handles. If one ever escapes as an unhandled promise rejection, nobody could act
 * on it and the console would only fill with noise, so it is dropped here, silently. Only that error name is
 * dropped: every other unhandled rejection is left to the browser and to error reporting.
 */
export function ignoreAbortRejections(target: Pick<Window, "addEventListener"> = window): void {
  target.addEventListener("unhandledrejection", (event) => {
    const reason = (event as PromiseRejectionEvent).reason as { name?: unknown } | null | undefined;
    if (reason?.name === "AbortError") event.preventDefault();
  });
}
