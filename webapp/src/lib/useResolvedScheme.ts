import { useSyncExternalStore } from "react";
import {
  type Appearance,
  type ColorScheme,
  getAppearance,
  resolvedScheme,
  subscribeAppearance,
} from "./appearance";

/** The scheme the screen paints now (`light` or `dark`), re-rendering the component when it changes. */
export function useResolvedScheme(): ColorScheme {
  return useSyncExternalStore(subscribeAppearance, resolvedScheme, resolvedScheme);
}

/** The person's look (System, Light or Dark), re-rendering the component when it changes. */
export function useAppearance(): Appearance {
  return useSyncExternalStore(subscribeAppearance, getAppearance, getAppearance);
}
