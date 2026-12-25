import { t } from "@/lib/i18n/core";
import { midSentence } from "@/lib/words";
import { listNames } from "./introspect";

/**
 * What a list says when the device is offline and nothing of it was kept: not that there are no records, which a
 * seller would read as an empty store, but that the list cannot be read until the connection is back.
 */
export function unavailableOffline(plural: string): { sentence: string; body: string } {
  const sentence = t("list.offline.sentence", { plural: midSentence(plural) });
  return {
    sentence: `${sentence[0].toUpperCase()}${sentence.slice(1)}`,
    body: t("list.offline.body"),
  };
}

/** One thing narrowing a list, as a person reads it ("Status: Approved"). */
export interface Narrowing {
  label: string;
  value?: string;
}

/**
 * What an empty list says when someone narrowed it: the search and filters
 * that emptied it, named, and the one way out. Nothing for a list nobody
 * narrowed, which keeps its own empty sentence ("No claims yet.").
 */
export function emptyFor(
  plural: string,
  search: string,
  filters: readonly Narrowing[],
): { sentence: string; clear: string } | null {
  const s = search.trim();
  if (!s && filters.length === 0) return null;
  const by = listNames(filters.map((f) => (f.value ? `${f.label}: ${f.value}` : f.label)));
  const what = s
    ? by
      ? t("list.empty.searchWith", { search: s, by })
      : t("list.empty.search", { search: s })
    : by;
  const clear =
    s && filters.length
      ? t("list.empty.clearSearchAndFilters")
      : s
        ? t("list.empty.clearSearch")
        : filters.length === 1
          ? t("list.empty.clearFilter")
          : t("list.empty.clearFilters");
  return { sentence: t("list.empty.match", { plural: midSentence(plural), what }), clear };
}
