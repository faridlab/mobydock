import { MantineProvider } from "@mantine/core";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MapPlaceSearch } from "./MapPlaceSearch";
import type { PlaceResult } from "./placeSearch";

const hills: PlaceResult = {
  label: "Hillside, North District, Riverton",
  latitude: -6.9,
  longitude: 107.6,
  level: "village",
};
const harbour: PlaceResult = {
  label: "Harbour, South District, Riverton",
  latitude: -6.1,
  longitude: 106.8,
  level: "district",
};

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const draw = (search = vi.fn().mockResolvedValue([hills, harbour])) => {
  const onPick = vi.fn();
  render(
    <MantineProvider>
      <MapPlaceSearch search={search} onPick={onPick} />
    </MantineProvider>,
  );
  const box = screen.getByRole("combobox");
  return { search, onPick, box };
};

const type = async (box: HTMLElement, value: string) => {
  fireEvent.focus(box);
  fireEvent.change(box, { target: { value } });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(260);
  });
};

describe("the place search box", () => {
  it("asks only after a pause in typing, and not for fewer than two characters", async () => {
    const { search, box } = draw();
    await type(box, "h");
    expect(search).not.toHaveBeenCalled();

    fireEvent.change(box, { target: { value: "hi" } });
    fireEvent.change(box, { target: { value: "hil" } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(search).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    expect(search).toHaveBeenCalledTimes(1);
    expect(search.mock.calls[0][0]).toBe("hil");
  });

  it("lists what it found as options of a listbox", async () => {
    const { box } = draw();
    await type(box, "hill");
    expect(screen.getByRole("listbox")).toBeTruthy();
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([
      hills.label,
      harbour.label,
    ]);
    expect(box.getAttribute("aria-expanded")).toBe("true");
  });

  it("moves through the list with the arrow keys and picks with Enter", async () => {
    const { box, onPick } = draw();
    await type(box, "hill");
    fireEvent.keyDown(box, { key: "ArrowDown" });
    fireEvent.keyDown(box, { key: "ArrowDown" });
    const options = screen.getAllByRole("option");
    expect(options[1].getAttribute("aria-selected")).toBe("true");
    expect(box.getAttribute("aria-activedescendant")).toBe(options[1].id);
    fireEvent.keyDown(box, { key: "ArrowUp" });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(onPick).toHaveBeenCalledWith(hills);
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("picks a result that is clicked", async () => {
    const { onPick } = draw();
    await type(screen.getByRole("combobox"), "harb");
    fireEvent.click(screen.getByText(harbour.label));
    expect(onPick).toHaveBeenCalledWith(harbour);
  });

  it("closes the list on Escape without picking", async () => {
    const { box, onPick } = draw();
    await type(box, "hill");
    fireEvent.keyDown(box, { key: "Escape" });
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(onPick).not.toHaveBeenCalled();
  });

  it("says so when nothing is found, and when the search fails", async () => {
    const { box } = draw(vi.fn().mockResolvedValue([]));
    await type(box, "zzzz");
    expect(screen.getByText("No places found")).toBeTruthy();
    cleanup();

    const failing = draw(vi.fn().mockRejectedValue(new Error("404")));
    await type(failing.box, "hill");
    expect(screen.getByText("No places found")).toBeTruthy();
  });

  it("aborts the question a newer one overtakes and ignores its late answer", async () => {
    const signals: AbortSignal[] = [];
    const resolvers: ((r: PlaceResult[]) => void)[] = [];
    const search = vi.fn((_q: string, signal: AbortSignal) => {
      signals.push(signal);
      return new Promise<PlaceResult[]>((resolve) => resolvers.push(resolve));
    });
    const { box } = draw(search);
    await type(box, "hill");
    await type(box, "harb");
    expect(signals[0].aborted).toBe(true);
    expect(signals[1].aborted).toBe(false);
    await act(async () => {
      resolvers[0]([hills]);
      resolvers[1]([harbour]);
    });
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([harbour.label]);
  });
});
