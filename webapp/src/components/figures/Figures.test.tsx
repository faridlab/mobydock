import { MantineProvider } from "@mantine/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { changeOf, FigureChange, RankBars, TaskList } from "./Figures";

afterEach(cleanup);

describe("changeOf", () => {
  it("says how much a figure moved against the period before, rounded", () => {
    expect(changeOf(150, 100)).toEqual({ direction: "up", percent: 50 });
    expect(changeOf(80, 100)).toEqual({ direction: "down", percent: -20 });
    expect(changeOf(100, 100)).toEqual({ direction: "flat", percent: 0 });
    expect(changeOf(1, 3)).toEqual({ direction: "down", percent: -67 });
  });

  it("calls a figure new when there was none before, and unchanged when there is none now either", () => {
    expect(changeOf(5, 0)).toEqual({ direction: "new", percent: null });
    expect(changeOf(0, 0)).toEqual({ direction: "flat", percent: 0 });
  });
});

describe("FigureChange", () => {
  const show = (node: React.ReactNode) => render(<MantineProvider>{node}</MantineProvider>);

  it("is green when the figure rose and rising is good, red when it fell", () => {
    show(<FigureChange current={120} previous={100} against="the 30 days before" />);
    const up = screen.getByText("↑ 20% vs the 30 days before");
    expect(up.getAttribute("data-tone")).toBe("good");
    cleanup();
    show(<FigureChange current={80} previous={100} against="the 30 days before" />);
    expect(screen.getByText("↓ 20% vs the 30 days before").getAttribute("data-tone")).toBe("bad");
  });

  it("turns the tones round for a figure that should fall", () => {
    show(
      <FigureChange current={120} previous={100} against="the 7 days before" upIsGood={false} />,
    );
    expect(screen.getByText("↑ 20% vs the 7 days before").getAttribute("data-tone")).toBe("bad");
  });

  it("says when there was nothing to compare with", () => {
    show(<FigureChange current={3} previous={0} against="the 7 days before" />);
    expect(
      screen.getByText("Nothing in the 7 days before to compare with").getAttribute("data-tone"),
    ).toBeNull();
  });
});

describe("TaskList", () => {
  it("lists every kind with its count, opens one, and says when nothing waits", () => {
    const open = vi.fn();
    render(
      <MantineProvider>
        <TaskList
          label="Needs attention"
          allClear="Nothing waits for you."
          items={[
            { key: "pack", label: "Orders to pack", count: 2, onOpen: open },
            { key: "pay", label: "Unpaid orders", count: 0, onOpen: () => {} },
            { key: "chat", label: "Chats waiting", count: undefined, onOpen: () => {} },
          ]}
        />
      </MantineProvider>,
    );
    const pack = screen.getByRole("button", { name: /Orders to pack/ });
    expect(pack.textContent).toBe("Orders to pack2");
    expect(pack.hasAttribute("data-waiting")).toBe(true);
    expect(screen.getByRole("button", { name: /Unpaid orders/ }).hasAttribute("data-waiting")).toBe(
      false,
    );
    // A count not known yet reads as a dash, never as 0.
    expect(screen.getByRole("button", { name: /Chats waiting/ }).textContent).toBe(
      "Chats waiting–",
    );
    expect(screen.queryByText("Nothing waits for you.")).toBeNull();
    fireEvent.click(pack);
    expect(open).toHaveBeenCalledTimes(1);
  });

  it("says nothing waits when every count is zero", () => {
    render(
      <MantineProvider>
        <TaskList
          label="Needs attention"
          allClear="Nothing waits for you."
          items={[{ key: "pack", label: "Orders to pack", count: 0, onOpen: () => {} }]}
        />
      </MantineProvider>,
    );
    expect(screen.getByText("Nothing waits for you.")).toBeTruthy();
  });
});

describe("RankBars", () => {
  it("can put each name on its own line, keeping every name whole in the document", () => {
    const long = "PROQUIP QOS40 Mesin Kompresor Udara Compressor Silent Oilless 1.5HP 40Liter";
    render(
      <MantineProvider>
        <RankBars
          stacked
          label="Best sellers"
          items={[{ key: "a", label: long, value: 10, display: "Rp 10" }]}
        />
      </MantineProvider>,
    );
    const list = screen.getByRole("list", { name: "Best sellers" });
    expect(list.hasAttribute("data-stacked")).toBe(true);
    expect(screen.getByText(long)).toBeTruthy();
  });
});
