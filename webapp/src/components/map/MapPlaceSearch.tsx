import { Loader, Text, TextInput } from "@mantine/core";
import { IconSearch } from "@tabler/icons-react";
import { useEffect, useId, useRef, useState } from "react";
import { useT } from "@/lib/i18n";
import type { PlaceResult, PlaceSearch } from "./placeSearch";

/** Characters needed before the search asks anything. */
export const PLACE_SEARCH_MIN_CHARS = 2;
/** Pause after the last key before the search asks. */
export const PLACE_SEARCH_DEBOUNCE_MS = 250;

interface MapPlaceSearchProps {
  search: PlaceSearch;
  onPick: (place: PlaceResult) => void;
}

type State = { kind: "idle" } | { kind: "loading" } | { kind: "done"; results: PlaceResult[] };

/**
 * A search box above a map: type a place, pick one from the list, and the map jumps there. An ARIA combobox
 * with a listbox: Arrow keys move through the list, Enter picks, Escape closes. It waits for a pause in typing,
 * asks for at least two characters, and drops an answer that a newer question has overtaken. The list opens
 * below the box, over the map's top edge only while it is open, so the map's own controls stay in reach.
 */
export function MapPlaceSearch({ search, onPick }: MapPlaceSearchProps) {
  const t = useT();
  const listId = useId();
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<State>({ kind: "idle" });
  const [active, setActive] = useState(-1);
  const searchRef = useRef(search);
  searchRef.current = search;

  useEffect(() => {
    const q = text.trim();
    if (q.length < PLACE_SEARCH_MIN_CHARS) {
      setState({ kind: "idle" });
      return;
    }
    const controller = new AbortController();
    setState({ kind: "loading" });
    const timer = setTimeout(() => {
      searchRef
        .current(q, controller.signal)
        .then((results) => {
          if (controller.signal.aborted) return;
          setActive(-1);
          setState({ kind: "done", results });
        })
        .catch(() => {
          if (controller.signal.aborted) return;
          setActive(-1);
          setState({ kind: "done", results: [] });
        });
    }, PLACE_SEARCH_DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [text]);

  const results = state.kind === "done" ? state.results : [];
  const showList = open && state.kind !== "idle";
  const optionId = (i: number) => `${listId}-opt-${i}`;

  const pick = (place: PlaceResult) => {
    setOpen(false);
    setText(place.label);
    onPick(place);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      if (open) {
        e.preventDefault();
        // Keeps a surrounding modal from closing on the same key.
        e.stopPropagation();
        setOpen(false);
      }
      return;
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (results.length === 0) return;
      e.preventDefault();
      setOpen(true);
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActive((i) => (i + step + results.length) % results.length);
      return;
    }
    if (e.key === "Enter" && open) {
      // The box sits in a form: Enter picks from the list and never submits it.
      e.preventDefault();
      const chosen = results[active] ?? (results.length === 1 ? results[0] : undefined);
      if (chosen) pick(chosen);
    }
  };

  return (
    <div style={{ position: "relative" }} data-place-search>
      <TextInput
        type="search"
        value={text}
        onChange={(e) => {
          setText(e.currentTarget.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
        placeholder={t("inputs.map.search.placeholder")}
        aria-label={t("inputs.map.search.label")}
        leftSection={<IconSearch size={16} stroke={1.7} />}
        rightSection={state.kind === "loading" && open ? <Loader size={14} /> : null}
        enterKeyHint="search"
        autoComplete="off"
        role="combobox"
        aria-expanded={showList}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={active >= 0 ? optionId(active) : undefined}
        styles={{ input: { minHeight: 44 } }}
      />
      {showList && state.kind === "done" && (
        <div
          id={listId}
          role="listbox"
          aria-label={t("inputs.map.search.results")}
          style={{
            position: "absolute",
            insetInline: 0,
            top: "100%",
            zIndex: 20,
            margin: "4px 0 0",
            padding: 4,
            maxHeight: 240,
            overflowY: "auto",
            background: "var(--mantine-color-body)",
            border: "1px solid var(--mantine-color-default-border)",
            borderRadius: 8,
            boxShadow: "var(--mantine-shadow-md)",
          }}
        >
          {results.length === 0 ? (
            <div role="presentation" style={{ padding: "10px 12px" }} data-place-empty>
              <Text size="sm" c="dimmed">
                {t("inputs.map.search.none")}
              </Text>
            </div>
          ) : (
            results.map((place, i) => (
              // biome-ignore lint/a11y/useKeyWithClickEvents: the input owns the keys (arrows, Enter) of its listbox
              <div
                key={`${place.label}-${place.latitude}-${place.longitude}`}
                id={optionId(i)}
                role="option"
                tabIndex={-1}
                aria-selected={i === active}
                // Keeps the input focused so the blur handler does not close the list before the click lands.
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(place)}
                onMouseEnter={() => setActive(i)}
                style={{
                  padding: "10px 12px",
                  minHeight: 44,
                  display: "flex",
                  alignItems: "center",
                  borderRadius: 6,
                  cursor: "pointer",
                  fontSize: "var(--mantine-font-size-sm)",
                  background: i === active ? "var(--mantine-color-default-hover)" : undefined,
                }}
              >
                {place.label}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
