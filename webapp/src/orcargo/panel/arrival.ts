/** A link that works once, and brought somebody here. */
export interface Arrival {
  kind: "setup" | "link";
  code: string;
}

let arrival: Arrival | null = null;

/**
 * Takes the code of a link out of the address at once, where a screenshot or the history of the browser would
 * keep it. It is held by the page only, and stored nowhere.
 */
export function takeCode(): void {
  const given = new URLSearchParams(location.hash.slice(1));
  for (const kind of ["setup", "link"] as const) {
    const code = given.get(kind);
    if (code === null) continue;
    arrival = { kind, code };
    history.replaceState(null, "", location.pathname);
    return;
  }
}

export const arrived = () => arrival;

export function forgetArrival(): void {
  arrival = null;
}
