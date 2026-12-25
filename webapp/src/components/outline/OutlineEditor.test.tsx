import { MantineProvider } from "@mantine/core";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, type Mock, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import { ReadOnlyScope } from "../page/ReadOnlyScope";
import { OutlineEditor, type OutlineEditorProps } from "./OutlineEditor";
import { type OutlineLevel, type OutlineLimits, type OutlineNode, updateItem } from "./outline";

interface Entry extends OutlineNode<Entry> {
  id: string;
  title: string;
  to?: string;
}

afterEach(() => {
  cleanup();
  setLocale("en");
});

const beat = () => new Promise((done) => setTimeout(done, 30));
let counter = 0;
const make = (title: string, kids?: string[]): Entry => ({
  id: title.toLowerCase(),
  title,
  ...(kids ? { children: kids.map((k) => make(k)) } : {}),
});
const columns = (): Entry[] => [
  make("Help", ["Returns", "Shipping", "Warranty"]),
  make("About", ["Story"]),
  make("Contact"),
];

type Seen = {
  value: Entry[];
  onChange: Mock<(next: Entry[]) => void>;
  onEdit: Mock<(item: Entry, level: OutlineLevel) => void>;
};

/** The editor kept in state the way a page holds it, so each change is seen as the next render. */
function Harness({
  start,
  seen,
  ...rest
}: { start: Entry[]; seen: Seen } & Partial<OutlineEditorProps<Entry>> & OutlineLimits) {
  const [value, setValue] = useState(start);
  seen.value = value;
  return (
    <OutlineEditor<Entry>
      label="Footer"
      value={value}
      onChange={(next) => {
        seen.onChange(next);
        setValue(next);
      }}
      describe={(item) => ({ name: item.title, summary: item.to })}
      createItem={(kind) => make(`New ${kind} ${++counter}`)}
      onEdit={seen.onEdit}
      {...rest}
    />
  );
}

const draw = (
  start: Entry[] = columns(),
  props: Partial<OutlineEditorProps<Entry>> & OutlineLimits = {},
) => {
  const seen: Seen = {
    value: start,
    onChange: vi.fn<(next: Entry[]) => void>(),
    onEdit: vi.fn<(item: Entry, level: OutlineLevel) => void>(),
  };
  const out = render(
    <MantineProvider env="test">
      <Harness start={start} seen={seen} {...props} />
    </MantineProvider>,
  );
  return { seen, ...out };
};

const titles = (list: readonly Entry[]) => list.map((i) => i.title);
const childTitles = (list: readonly Entry[], title: string) =>
  (list.find((i) => i.title === title)?.children ?? []).map((c) => c.title);

const press = async (name: string | RegExp) => {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
    await beat();
  });
};
const choose = async (opener: string, item: string | RegExp) => {
  await press(opener);
  await act(async () => {
    fireEvent.click(await screen.findByRole("menuitem", { name: item }));
    await beat();
  });
};

describe("OutlineEditor, what it draws", () => {
  it("draws every item and each group's children, and names the lists", () => {
    draw();
    expect(screen.getByRole("list", { name: "Footer" })).toBeTruthy();
    expect(screen.getByRole("list", { name: "Inside Help" })).toBeTruthy();
    for (const t of ["Help", "Returns", "Warranty", "About", "Story", "Contact"]) {
      expect(screen.getByText(t)).toBeTruthy();
    }
  });

  it("shows a row's summary, chip and error, and says Untitled for a blank name", () => {
    draw([{ id: "n", title: "", to: "/halaman/x" }], {
      describe: (item) => ({
        name: item.title,
        summary: item.to,
        chip: <b>Draft</b>,
        error: "Address is wrong",
      }),
    });
    expect(screen.getByText("Untitled")).toBeTruthy();
    expect(screen.getByText("/halaman/x")).toBeTruthy();
    expect(screen.getByText("Draft")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toBe("Address is wrong");
  });

  it("says Indonesian words under the Indonesian locale", () => {
    setLocale("id");
    draw([]);
    expect(screen.getByText("Belum ada yang ditambahkan.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Tambah item" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Tambah grup" })).toBeTruthy();
  });

  it("draws no grip, menu or add button when read only", () => {
    render(
      <MantineProvider env="test">
        <ReadOnlyScope readOnly message={null}>
          <OutlineEditor<Entry>
            label="Footer"
            value={columns()}
            onChange={() => {}}
            describe={(i) => ({ name: i.title })}
            createItem={() => make("x")}
            onEdit={() => {}}
          />
        </ReadOnlyScope>
      </MantineProvider>,
    );
    expect(screen.getByText("Help")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("OutlineEditor, add and remove", () => {
  it("adds an item, a group and a child, each reaching onChange, and opens the new one", async () => {
    const { seen } = draw();
    await press("Add item");
    expect(titles(seen.value)).toEqual(["Help", "About", "Contact", "New item 1"]);
    expect(seen.onEdit).toHaveBeenLastCalledWith(
      expect.objectContaining({ title: "New item 1" }),
      "top",
    );

    await press("Add group");
    expect(seen.value.at(-1)?.children).toEqual([]);

    const about = within(screen.getByRole("list", { name: "Footer" }).children[1] as HTMLElement);
    await act(async () => {
      fireEvent.click(about.getByRole("button", { name: "Add sub-item" }));
      await beat();
    });
    expect(childTitles(seen.value, "About")).toEqual(["Story", "New child 3"]);
    expect(seen.onEdit).toHaveBeenLastCalledWith(
      expect.objectContaining({ title: "New child 3" }),
      "child",
    );
  });

  it("does not open the editor for an add when editOnAdd is off", async () => {
    const { seen } = draw(columns(), { editOnAdd: false });
    await press("Add item");
    expect(seen.onEdit).not.toHaveBeenCalled();
  });

  it("removes a child, and a group with its children", async () => {
    const { seen } = draw();
    await choose("Actions for Shipping", "Remove");
    expect(childTitles(seen.value, "Help")).toEqual(["Returns", "Warranty"]);
    await choose("Actions for About", "Remove");
    expect(titles(seen.value)).toEqual(["Help", "Contact"]);
    expect(screen.queryByText("Story")).toBeNull();
  });
});

describe("OutlineEditor, limits", () => {
  it("switches the add item and add group buttons off at maxItems and says why", async () => {
    const { seen } = draw(columns(), { maxItems: 3 });
    const item = screen.getByRole("button", { name: "Add item" }) as HTMLButtonElement;
    expect(item.disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Add group" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(screen.getByText("Up to 3 allowed.")).toBeTruthy();
    fireEvent.click(item);
    expect(seen.onChange).not.toHaveBeenCalled();
  });

  it("caps the groups apart from the items", () => {
    draw(columns(), { maxGroups: 2, maxItems: 10 });
    expect((screen.getByRole("button", { name: "Add group" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect((screen.getByRole("button", { name: "Add item" }) as HTMLButtonElement).disabled).toBe(
      false,
    );
  });

  it("switches a group's add button off at maxChildren, leaving the other groups open", () => {
    draw(columns(), { maxChildren: 3 });
    const buttons = screen.getAllByRole("button", { name: "Add sub-item" }) as HTMLButtonElement[];
    expect(buttons.map((b) => b.disabled)).toEqual([true, false]);
  });

  it("is one flat level when children are not allowed: no group button, no sub-item button", () => {
    draw([make("Promo"), make("All products")], { allowChildren: false, maxItems: 6 });
    expect(screen.queryByRole("button", { name: "Add group" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Add sub-item" })).toBeNull();
    expect(screen.getByRole("button", { name: "Add item" })).toBeTruthy();
  });
});

describe("OutlineEditor, moving from the menu", () => {
  it("moves a top item and a child up and down, announcing each move", async () => {
    const { seen } = draw();
    await choose("Actions for Contact", "Move up");
    expect(titles(seen.value)).toEqual(["Help", "Contact", "About"]);
    expect(document.querySelector("[data-outline-note]")?.textContent).toBe(
      "Contact moved to position 2 of 3.",
    );

    await choose("Actions for Returns", "Move down");
    expect(childTitles(seen.value, "Help")).toEqual(["Shipping", "Returns", "Warranty"]);
  });

  it("switches move up off for the first row and move down off for the last", async () => {
    draw();
    await press("Actions for Help");
    expect(
      (await screen.findByRole("menuitem", { name: "Move up" })).hasAttribute("disabled"),
    ).toBe(true);
    expect(screen.getByRole("menuitem", { name: "Move down" }).hasAttribute("disabled")).toBe(
      false,
    );
  });

  it("moves a child into another group and out to the top level", async () => {
    const { seen } = draw();
    await choose("Actions for Warranty", "Move into About");
    expect(childTitles(seen.value, "Help")).toEqual(["Returns", "Shipping"]);
    expect(childTitles(seen.value, "About")).toEqual(["Story", "Warranty"]);

    await choose("Actions for Story", "Move to the top level");
    expect(titles(seen.value)).toEqual(["Help", "About", "Contact", "Story"]);
  });

  it("offers no move into a full group", async () => {
    draw(columns(), { maxChildren: 3 });
    await press("Actions for Story");
    await screen.findByRole("menuitem", { name: "Move up" });
    expect(screen.queryByRole("menuitem", { name: "Move into Help" })).toBeNull();
  });
});

describe("OutlineEditor, moving by keyboard", () => {
  const keyMove = async (name: string, arrow: string) => {
    const grip = screen.getByRole("button", { name });
    grip.focus();
    await act(async () => {
      fireEvent.keyDown(grip, { key: " ", code: "Space" });
      await beat();
    });
    await act(async () => {
      fireEvent.keyDown(document, { key: arrow, code: arrow });
      await beat();
    });
    await act(async () => {
      fireEvent.keyDown(document, { key: " ", code: "Space" });
      await beat();
    });
  };

  /** jsdom lays nothing out: stack the rows of a list 60px apart so a move has somewhere to go. */
  const layOut = () => {
    for (const list of screen.getAllByRole("list")) {
      for (const [i, tile] of Array.from(list.children).entries()) {
        const rect = {
          x: 0,
          y: i * 60,
          left: 0,
          top: i * 60,
          width: 300,
          height: 50,
          right: 300,
          bottom: i * 60 + 50,
        };
        (tile as HTMLElement).getBoundingClientRect = () =>
          ({ ...rect, toJSON: () => rect }) as DOMRect;
      }
    }
  };

  it("names each grip and lets a screen reader know it can be moved", () => {
    draw();
    const grip = screen.getByRole("button", { name: "Move Contact" });
    expect(grip.getAttribute("aria-roledescription")).toBe("sortable");
  });

  it("moves a child down inside its group with Space and the arrow keys", async () => {
    const { seen } = draw();
    layOut();
    await keyMove("Move Returns", "ArrowDown");
    expect(childTitles(seen.value, "Help")).toEqual(["Shipping", "Returns", "Warranty"]);
    expect(titles(seen.value)).toEqual(["Help", "About", "Contact"]);
  });

  it("moves a top-level item up with the keyboard", async () => {
    const { seen } = draw();
    layOut();
    await keyMove("Move Contact", "ArrowUp");
    expect(titles(seen.value)).toEqual(["Help", "Contact", "About"]);
  });
});

describe("OutlineEditor, value and onChange", () => {
  it("is controlled: it shows the value it is given and changes only through onChange", async () => {
    const onChange = vi.fn();
    render(
      <MantineProvider env="test">
        <OutlineEditor<Entry>
          label="Footer"
          value={columns()}
          onChange={onChange}
          describe={(i) => ({ name: i.title })}
          createItem={() => make("Fresh")}
        />
      </MantineProvider>,
    );
    await press("Add item");
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(titles(onChange.mock.calls[0]?.[0])).toEqual(["Help", "About", "Contact", "Fresh"]);
    // The caller did not take it, so the row is still not drawn.
    expect(screen.queryByText("Fresh")).toBeNull();
  });

  it("lets the caller edit a row from its own sheet through updateItem", async () => {
    const seen: Seen = {
      value: columns(),
      onChange: vi.fn<(next: Entry[]) => void>(),
      onEdit: vi.fn<(item: Entry, level: OutlineLevel) => void>(),
    };
    function Page() {
      const [value, setValue] = useState(columns());
      seen.value = value;
      return (
        <OutlineEditor<Entry>
          label="Footer"
          value={value}
          onChange={setValue}
          describe={(i) => ({ name: i.title })}
          createItem={() => make("Fresh")}
          onEdit={(item) => setValue(updateItem(value, item.id, { title: `${item.title}!` }))}
        />
      );
    }
    render(
      <MantineProvider env="test">
        <Page />
      </MantineProvider>,
    );
    await act(async () => {
      fireEvent.click(screen.getByText("Story"));
      await beat();
    });
    expect(childTitles(seen.value, "About")).toEqual(["Story!"]);
  });
});
