import type { Asker } from "./types";

/** Who did something, in words. */
export function who(by: Asker | null): string {
  switch (by?.kind) {
    case "person":
      return by.name;
    case "key":
      return `The key “${by.name}” of ${by.person}`;
    case "terminal":
      return `${by.user}, in a terminal`;
    case "web_key":
      return "The page of orcargo web";
    default:
      return "Somebody unknown";
  }
}
