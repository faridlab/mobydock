import type { QueryClient } from "@tanstack/react-query";
import { getLocale, subscribe } from "@/lib/i18n/core";
import { queryClient } from "./queryClient";

/**
 * Read again what the service worded when the interface's language changes: its answers carry words of their own
 * (names, descriptions, messages) in the language asked for, so those already on screen would stay in the old one.
 * Returns the unsubscribe.
 */
export function refetchOnLanguageChange(client: QueryClient = queryClient): () => void {
  let last = getLocale();
  return subscribe(() => {
    const now = getLocale();
    if (now === last) return;
    last = now;
    void client.invalidateQueries();
  });
}
