import { MantineProvider } from "@mantine/core";
import { ModalsProvider } from "@mantine/modals";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { type ReactNode, useState } from "react";
import { useForm } from "react-hook-form";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api/client";
import { setLocale } from "@/lib/i18n";
import { SaveBar, type SaveBarSecondary } from "./SaveBar";
import { SaveScope, useFormSaveSection, useSaveSection } from "./SaveScope";
import { createSaveStore, SectionInvalidError } from "./saveStore";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

type SaveFn = (id: string, value: string) => Promise<void> | void;

/** A plain-state section: one text field, saved through `save`, put back to what was last saved. */
function Field({
  id,
  initial = "",
  save,
  order,
}: {
  id: string;
  initial?: string;
  save: SaveFn;
  order?: number;
}) {
  const [saved, setSaved] = useState(initial);
  const [value, setValue] = useState(initial);
  const status = useSaveSection({
    id,
    label: id,
    order,
    isDirty: value !== saved,
    save: async () => {
      await save(id, value);
      setSaved(value);
    },
    reset: () => setValue(saved),
  });
  return (
    <div>
      <input aria-label={id} value={value} onChange={(e) => setValue(e.currentTarget.value)} />
      {status.error ? <p data-testid={`${id}-error`}>{status.error}</p> : null}
    </div>
  );
}

function Harness({
  children,
  stopOnError,
  secondary,
}: {
  children: ReactNode;
  stopOnError?: boolean;
  secondary?: SaveBarSecondary;
}) {
  return (
    <MantineProvider env="test">
      <ModalsProvider>
        <SaveScope stopOnError={stopOnError}>
          {children}
          <SaveBar secondary={secondary} />
        </SaveScope>
      </ModalsProvider>
    </MantineProvider>
  );
}

const type = (name: string, value: string) =>
  fireEvent.change(screen.getByLabelText(name), { target: { value } });
const bar = () => screen.queryByRole("region", { name: "Unsaved changes" });
const button = (name: string) => screen.getByRole("button", { name });

function deferred() {
  let resolve!: () => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("dirty tracking", () => {
  it("shows the bar only while something changed, with the count of changes", () => {
    const save = vi.fn();
    render(
      <Harness>
        <Field id="name" initial="Toko" save={save} />
        <Field id="phone" initial="0812" save={save} />
      </Harness>,
    );
    expect(bar()).toBeNull();

    type("name", "Toko Baru");
    expect(bar()).not.toBeNull();
    expect(screen.getByRole("status").textContent).toBe("1 unsaved change");

    type("phone", "0813");
    expect(screen.getByRole("status").textContent).toBe("2 unsaved changes");

    // Typed back to what was saved: nothing left to save in that section.
    type("name", "Toko");
    expect(screen.getByRole("status").textContent).toBe("1 unsaved change");
    type("phone", "0812");
    expect(bar()).toBeNull();
  });

  it("counts a react-hook-form section by its changed fields, and saves its values", async () => {
    const onSave = vi.fn(async () => {});
    function Contact() {
      const form = useForm({
        defaultValues: { email: "a@toko.id", phone: "0812", city: "Bandung" },
      });
      useFormSaveSection(form, { id: "contact", label: "Contact", onSave });
      return (
        <form>
          <input aria-label="email" {...form.register("email")} />
          <input aria-label="phone" {...form.register("phone")} />
        </form>
      );
    }
    render(
      <Harness>
        <Contact />
      </Harness>,
    );
    type("email", "b@toko.id");
    type("phone", "0813");
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("2 unsaved changes"));

    fireEvent.click(button("Save"));
    await waitFor(() => expect(bar()).toBeNull());
    expect(onSave).toHaveBeenCalledWith({ email: "b@toko.id", phone: "0813", city: "Bandung" });
  });

  it("fails an invalid react-hook-form section without calling its save, and puts a refusal on its field", async () => {
    const onSave = vi.fn(async () => {
      throw new ApiError(422, "Refused", { phone: "Digits only" });
    });
    function Contact() {
      const form = useForm({ defaultValues: { email: "a@toko.id", phone: "0812" } });
      const status = useFormSaveSection(form, { id: "contact", onSave });
      return (
        <form>
          <input aria-label="email" {...form.register("email", { required: "Required" })} />
          <input aria-label="phone" {...form.register("phone")} />
          <p data-testid="field-error">
            {form.formState.errors.email?.message ?? form.formState.errors.phone?.message}
          </p>
          <p data-testid="section-error">{status.error}</p>
        </form>
      );
    }
    render(
      <Harness>
        <Contact />
      </Harness>,
    );
    type("email", "");
    await waitFor(() => expect(bar()).not.toBeNull());
    fireEvent.click(button("Save"));
    await waitFor(() =>
      expect(screen.getByTestId("section-error").textContent).toBe("Check the highlighted fields."),
    );
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByTestId("field-error").textContent).toBe("Required");
    // The bar asks for a correction, not a retry: its words are the check's, its button stays Save.
    expect(screen.getByRole("status").textContent).toBe("Check the highlighted fields.");
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();

    type("email", "b@toko.id");
    type("phone", "08x");
    fireEvent.click(await screen.findByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.getByTestId("section-error").textContent).toBe("Refused"));
    // The service refused: that one is worth trying again.
    expect(screen.getByRole("status").textContent).toBe("1 section failed to save");
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
    expect(screen.getByTestId("field-error").textContent).toBe("Digits only");
  });
});

describe("saving", () => {
  it("runs the dirty sections' saves in their declared order, skipping the clean ones", async () => {
    const calls: string[] = [];
    const save: SaveFn = async (id) => {
      calls.push(id);
    };
    render(
      <Harness>
        <Field id="photos" order={3} save={save} />
        <Field id="details" order={1} save={save} />
        <Field id="clean" order={0} save={save} />
        <Field id="variants" order={2} save={save} />
        <Field id="notes" save={save} />
      </Harness>,
    );
    type("photos", "x");
    type("notes", "x");
    type("variants", "x");
    type("details", "x");
    fireEvent.click(button("Save"));
    await waitFor(() => expect(bar()).toBeNull());
    // Ordered ones by number, then the unordered one; "clean" had nothing to save.
    expect(calls).toEqual(["details", "variants", "photos", "notes"]);
  });

  it("waits for each save before the next one starts", async () => {
    const first = deferred();
    const save = vi.fn((id: string) => (id === "a" ? first.promise : undefined));
    render(
      <Harness>
        <Field id="a" save={save} />
        <Field id="b" save={save} />
      </Harness>,
    );
    type("a", "x");
    type("b", "x");
    fireEvent.click(button("Save"));
    expect(save).toHaveBeenCalledTimes(1);
    await act(async () => first.resolve());
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
  });

  it("disables both buttons while saving and never saves twice", async () => {
    const pending = deferred();
    const save = vi.fn(() => pending.promise);
    render(
      <Harness>
        <Field id="a" save={save} />
      </Harness>,
    );
    type("a", "x");
    fireEvent.click(button("Save"));
    // The second click and Cmd+S land while the first save is still running.
    fireEvent.click(button("Save"));
    fireEvent.keyDown(screen.getByLabelText("a"), { key: "s", metaKey: true });
    expect(save).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("status").textContent).toBe("Saving…");
    const saveButton = button("Save");
    expect(saveButton.hasAttribute("data-loading")).toBe(true);
    expect((saveButton as HTMLButtonElement).disabled).toBe(true);
    expect((button("Discard") as HTMLButtonElement).disabled).toBe(true);
    await act(async () => pending.resolve());
    await waitFor(() => expect(bar()).toBeNull());
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("keeps only the failed section dirty, says so, and retries only that one", async () => {
    let failShipping = true;
    const calls: string[] = [];
    const save: SaveFn = async (id) => {
      calls.push(id);
      if (id === "shipping" && failShipping) throw new Error("Courier is not reachable");
    };
    render(
      <Harness>
        <Field id="profile" save={save} />
        <Field id="shipping" save={save} />
        <Field id="payment" save={save} />
      </Harness>,
    );
    type("profile", "x");
    type("shipping", "x");
    type("payment", "x");
    fireEvent.click(button("Save"));

    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe("1 section failed to save"),
    );
    expect(calls).toEqual(["profile", "shipping", "payment"]);
    expect(screen.getByTestId("shipping-error").textContent).toBe("Courier is not reachable");
    expect(screen.queryByTestId("profile-error")).toBeNull();
    expect(bar()?.getAttribute("data-save-bar")).toBe("failed");

    failShipping = false;
    fireEvent.click(button("Try again"));
    await waitFor(() => expect(bar()).toBeNull());
    // The retry ran the failed section only; the two that saved stayed saved.
    expect(calls).toEqual(["profile", "shipping", "payment", "shipping"]);
    expect(screen.queryByTestId("shipping-error")).toBeNull();
  });

  it("asks for a correction, not a retry, when a section refused its values, and keeps Save", async () => {
    let refuse = true;
    const save: SaveFn = async () => {
      if (refuse) throw new SectionInvalidError("Check the 2 marked rows first.");
    };
    render(
      <Harness>
        <Field id="rows" save={save} />
      </Harness>,
    );
    type("rows", "x");
    fireEvent.click(button("Save"));
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe("Check the highlighted fields."),
    );
    // The section keeps its own, more exact sentence; the bar does not say it a second time.
    expect(screen.getByTestId("rows-error").textContent).toBe("Check the 2 marked rows first.");
    expect(bar()?.getAttribute("data-save-bar")).toBe("failed");
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();

    refuse = false;
    fireEvent.click(button("Save"));
    await waitFor(() => expect(bar()).toBeNull());
  });

  it("stops at the first failure when the scope says so, and the retry runs what was left", async () => {
    let fail = true;
    const calls: string[] = [];
    const save: SaveFn = async (id) => {
      calls.push(id);
      if (id === "options" && fail) throw new Error("Refused");
    };
    render(
      <Harness stopOnError>
        <Field id="details" order={1} save={save} />
        <Field id="options" order={2} save={save} />
        <Field id="variants" order={3} save={save} />
      </Harness>,
    );
    type("details", "x");
    type("options", "x");
    type("variants", "x");
    fireEvent.click(button("Save"));
    await waitFor(() => expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy());
    expect(calls).toEqual(["details", "options"]);
    fail = false;
    fireEvent.click(button("Try again"));
    await waitFor(() => expect(bar()).toBeNull());
    expect(calls).toEqual(["details", "options", "options", "variants"]);
  });

  it("says it in Indonesian", async () => {
    setLocale("id");
    const save: SaveFn = async (id) => {
      if (id === "b") throw new Error("Gagal");
    };
    render(
      <Harness>
        <Field id="a" save={save} />
        <Field id="b" save={save} />
      </Harness>,
    );
    type("a", "x");
    type("b", "x");
    type("b", "xy");
    expect(screen.getByRole("region", { name: "Perubahan belum disimpan" })).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("2 perubahan belum disimpan");
    expect(button("Batalkan")).toBeTruthy();
    fireEvent.click(button("Simpan"));
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe("1 bagian gagal disimpan"),
    );
    expect(button("Coba lagi")).toBeTruthy();
  });
});

describe("discard", () => {
  it("puts every changed section back and clears a failure", async () => {
    const save: SaveFn = async (id) => {
      if (id === "b") throw new Error("No");
    };
    render(
      <Harness>
        <Field id="a" initial="one" save={save} />
        <Field id="b" initial="two" save={save} />
        <Field id="c" initial="three" save={save} />
      </Harness>,
    );
    type("a", "uno");
    type("b", "dos");
    fireEvent.click(button("Save"));
    await waitFor(() => expect(screen.getByTestId("b-error")).toBeTruthy());
    type("c", "tres");

    fireEvent.click(button("Discard"));
    expect(bar()).toBeNull();
    // "a" saved before the discard, so it keeps its saved value; the others go back.
    expect((screen.getByLabelText("a") as HTMLInputElement).value).toBe("uno");
    expect((screen.getByLabelText("b") as HTMLInputElement).value).toBe("two");
    expect((screen.getByLabelText("c") as HTMLInputElement).value).toBe("three");
    expect(screen.queryByTestId("b-error")).toBeNull();
  });
});

describe("discard asks first from three changes on", () => {
  const three = (save: SaveFn = () => {}) => (
    <Harness>
      <Field id="a" initial="one" save={save} />
      <Field id="b" initial="two" save={save} />
      <Field id="c" initial="three" save={save} />
    </Harness>
  );
  const value = (name: string) => (screen.getByLabelText(name) as HTMLInputElement).value;

  it("puts two changes back at once, without a dialog", () => {
    render(three());
    type("a", "uno");
    type("b", "dos");
    fireEvent.click(button("Discard"));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(bar()).toBeNull();
    expect(value("a")).toBe("one");
    expect(value("b")).toBe("two");
  });

  it("asks before throwing three away; Cancel keeps them, the red button discards", async () => {
    render(three());
    type("a", "uno");
    type("b", "dos");
    type("c", "tres");
    fireEvent.click(button("Discard"));
    const dialog = await screen.findByRole("dialog", { name: "Discard 3 changes?" });
    fireEvent.click(within(dialog).getByRole("button", { name: /Cancel/ }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(value("c")).toBe("tres");
    expect(screen.getByRole("status").textContent).toBe("3 unsaved changes");

    fireEvent.click(button("Discard"));
    const again = await screen.findByRole("dialog", { name: "Discard 3 changes?" });
    const confirm = within(again).getByRole("button", { name: "Discard changes" });
    fireEvent.click(confirm);
    await waitFor(() => expect(bar()).toBeNull());
    expect(value("a")).toBe("one");
    expect(value("b")).toBe("two");
    expect(value("c")).toBe("three");
  });

  it("asks in Indonesian", async () => {
    setLocale("id");
    render(three());
    type("a", "uno");
    type("b", "dos");
    type("c", "tres");
    fireEvent.click(button("Batalkan"));
    const dialog = await screen.findByRole("dialog", { name: "Buang 3 perubahan?" });
    expect(within(dialog).getByRole("button", { name: "Buang perubahan" })).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: /Batal/ })).toBeTruthy();
  });
});

describe("a second way to save", () => {
  it("saves every changed section, then runs its own step with what saved", async () => {
    const order: string[] = [];
    const save: SaveFn = (id) => {
      order.push(`save ${id}`);
    };
    const onSave = vi.fn(async (out: { saved: string[] }) => {
      order.push(`step ${out.saved.join(",")}`);
    });
    render(
      <Harness secondary={{ label: "Save and show", onSave }}>
        <Field id="a" save={save} />
        <Field id="b" save={save} />
      </Harness>,
    );
    type("a", "x");
    type("b", "y");
    // Both ways sit in the bar, the main Save last.
    const names = screen
      .getAllByRole("button")
      .map((b) => b.textContent)
      .filter(Boolean);
    expect(names.slice(-3)).toEqual(["Discard", "Save and show", "Save"]);

    fireEvent.click(button("Save and show"));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(order).toEqual(["save a", "save b", "step a,b"]);
    await waitFor(() => expect(bar()).toBeNull());
  });

  it("skips its step when a section fails, and the main Save never runs it", async () => {
    const onSave = vi.fn();
    const save: SaveFn = async (id) => {
      if (id === "b") throw new Error("No");
    };
    render(
      <Harness secondary={{ label: "Save and show", onSave }}>
        <Field id="a" save={save} />
        <Field id="b" save={save} />
      </Harness>,
    );
    type("a", "x");
    type("b", "y");
    fireEvent.click(button("Save and show"));
    await waitFor(() => expect(screen.getByTestId("b-error")).toBeTruthy());
    expect(onSave).not.toHaveBeenCalled();

    type("b", "");
    type("a", "xy");
    fireEvent.click(button("Save"));
    await waitFor(() => expect(bar()).toBeNull());
    expect(onSave).not.toHaveBeenCalled();
  });

  it("holds the second save back while it is not ready, and says why under the summary", async () => {
    const onSave = vi.fn();
    const save = vi.fn();
    const { rerender } = render(
      <Harness
        secondary={{ label: "Save and show", onSave, disabled: true, hint: "Set a price first." }}
      >
        <Field id="a" save={save} />
      </Harness>,
    );
    type("a", "x");
    expect((button("Save and show") as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("Set a price first.")).toBeTruthy();
    // The main Save still saves.
    expect((button("Save") as HTMLButtonElement).disabled).toBe(false);

    rerender(
      <Harness secondary={{ label: "Save and show", onSave, hint: "Set a price first." }}>
        <Field id="a" save={save} />
      </Harness>,
    );
    expect((button("Save and show") as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByText("Set a price first.")).toBeNull();
    fireEvent.click(button("Save and show"));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
  });

  it("with emphasis primary, makes the second save the dark main button and Save the quiet one", async () => {
    const onSave = vi.fn();
    const save = vi.fn();
    render(
      <Harness secondary={{ label: "Save and show", onSave, emphasis: "primary" }}>
        <Field id="a" save={save} />
      </Harness>,
    );
    type("a", "x");
    const names = screen
      .getAllByRole("button")
      .map((b) => b.textContent)
      .filter(Boolean);
    expect(names.slice(-3)).toEqual(["Discard", "Save", "Save and show"]);
    // The quiet pill is the bar's alternate; the main one is not.
    expect(button("Save").hasAttribute("data-alternate")).toBe(true);
    expect(button("Save and show").hasAttribute("data-alternate")).toBe(false);

    // Each still does its own job: Save never runs the step.
    fireEvent.click(button("Save"));
    await waitFor(() => expect(bar()).toBeNull());
    expect(save).toHaveBeenCalledTimes(1);
    expect(onSave).not.toHaveBeenCalled();

    type("a", "y");
    fireEvent.click(button("Save and show"));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
  });

  it("held back with onBlocked, takes a press on the button or the hint and saves nothing", () => {
    const onSave = vi.fn();
    const onBlocked = vi.fn();
    const save = vi.fn();
    render(
      <Harness
        secondary={{
          label: "Save and show",
          onSave,
          disabled: true,
          hint: "Add a photo to show it.",
          emphasis: "primary",
          onBlocked,
        }}
      >
        <Field id="a" save={save} />
      </Harness>,
    );
    type("a", "x");
    const held = button("Save and show") as HTMLButtonElement;
    // Looks and reads as held back, but is not inert.
    expect(held.disabled).toBe(false);
    expect(held.getAttribute("aria-disabled")).toBe("true");
    expect(held.hasAttribute("data-disabled")).toBe(true);

    fireEvent.click(held);
    fireEvent.click(button("Add a photo to show it."));
    expect(onBlocked).toHaveBeenCalledTimes(2);
    expect(save).not.toHaveBeenCalled();
    expect(onSave).not.toHaveBeenCalled();
    expect(bar()).not.toBeNull();
  });

  it("moves Discard into the ⋯ menu on a phone", () => {
    const original = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      matches: /max-width:\s*639px/.test(query),
      media: query,
      onchange: null,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia;
    try {
      render(
        <Harness secondary={{ label: "Save and show", onSave: () => {} }}>
          <Field id="a" save={() => {}} />
        </Harness>,
      );
      type("a", "x");
      expect(screen.queryByRole("button", { name: "Discard" })).toBeNull();
      expect(button("More actions")).toBeTruthy();
      expect(button("Save and show")).toBeTruthy();
      expect(button("Save")).toBeTruthy();
    } finally {
      window.matchMedia = original;
    }
  });
});

describe("Cmd+S", () => {
  it("saves while dirty, from inside a field, with Cmd or Ctrl", async () => {
    const save = vi.fn();
    render(
      <Harness>
        <Field id="a" save={save} />
      </Harness>,
    );
    type("a", "x");
    const event = new KeyboardEvent("keydown", {
      key: "s",
      metaKey: true,
      bubbles: true,
      cancelable: true,
    });
    act(() => {
      screen.getByLabelText("a").dispatchEvent(event);
    });
    expect(event.defaultPrevented).toBe(true);
    await waitFor(() => expect(bar()).toBeNull());
    expect(save).toHaveBeenCalledTimes(1);

    type("a", "xy");
    fireEvent.keyDown(screen.getByLabelText("a"), { key: "S", ctrlKey: true });
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
  });

  it("does nothing while clean, and leaves a dialog's own save alone", () => {
    const save = vi.fn();
    render(
      <Harness>
        <Field id="a" save={save} />
        <div role="dialog">
          <input aria-label="in dialog" />
        </div>
      </Harness>,
    );
    fireEvent.keyDown(screen.getByLabelText("a"), { key: "s", metaKey: true });
    expect(save).not.toHaveBeenCalled();

    type("a", "x");
    const event = new KeyboardEvent("keydown", {
      key: "s",
      metaKey: true,
      bubbles: true,
      cancelable: true,
    });
    act(() => {
      screen.getByLabelText("in dialog").dispatchEvent(event);
    });
    expect(event.defaultPrevented).toBe(false);
    expect(save).not.toHaveBeenCalled();
  });
});

describe("the store on its own", () => {
  it("treats a section that saved as clean until it reports again", async () => {
    const store = createSaveStore();
    const handlers = { current: { save: vi.fn(), reset: vi.fn() } };
    store.register("a", handlers);
    store.report("a", { isDirty: true, changeCount: 2 });
    expect(store.getState().changeCount).toBe(2);
    const out = await store.save();
    expect(out).toEqual({ ok: true, saved: ["a"], failed: [], skipped: [] });
    // The section has not re-rendered yet: it still says dirty, and is not saved again.
    expect(store.getState().dirty).toBe(false);
    await store.save();
    expect(handlers.current.save).toHaveBeenCalledTimes(1);
    // New edits after the save count again.
    store.report("a", { isDirty: true, changeCount: 3 });
    expect(store.getState().changeCount).toBe(3);
  });
});
