import { ActionIcon, Group, MantineProvider, NumberInput } from "@mantine/core";
import { IconMinus, IconPlus } from "@tabler/icons-react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { useToasts } from "@/components/toastStore";
import { ApiError } from "@/lib/api/client";
import { useT } from "@/lib/i18n";
import { listing } from "@/test/fixtures";
import { useCellEditor } from "./CellEditorFrame";

/**
 * The worked example of `docs/reference/cell-editors.md` §7, run: a resource's own editor gets the frame's
 * keyboard, click guard and error display by sitting in it, and reads its draft from `useCellEditor()`.
 */
function QtyStepperCell() {
  const t = useT();
  const { draft, setDraft, fieldProps } = useCellEditor();
  const n = Number(draft ?? 0);
  return (
    <Group gap={4} wrap="nowrap">
      <ActionIcon variant="default" aria-label={t("common.less")} onClick={() => setDraft(n - 1)}>
        <IconMinus size={14} />
      </ActionIcon>
      <NumberInput {...fieldProps} value={n} onChange={setDraft} hideControls w={72} />
      <ActionIcon variant="default" aria-label={t("common.more")} onClick={() => setDraft(n + 1)}>
        <IconPlus size={14} />
      </ActionIcon>
    </Group>
  );
}

beforeAll(() => {
  window.matchMedia = (q: string) =>
    ({
      matches: false,
      media: q,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      onchange: null,
      dispatchEvent: () => false,
    }) as unknown as MediaQueryList;
});

const { mutateAsync } = vi.hoisted(() => ({ mutateAsync: vi.fn() }));
vi.mock("@/crud/hooks", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/crud/hooks")>()),
  useResourcePatch: () => ({ mutateAsync, isPending: false }),
}));

import { EditableCell } from "../EditableCell";

function renderStepper(onRow = vi.fn()) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MantineProvider>
        {/* biome-ignore lint/a11y/noStaticElementInteractions: stands in for the table row's handler */}
        {/* biome-ignore lint/a11y/useKeyWithClickEvents: stands in for the table row's handler */}
        <div data-cell-grid onClick={onRow}>
          <EditableCell
            descriptor={listing}
            field="stock"
            kind="number"
            rowId="r-1"
            value={4}
            presenter={<span>4 left</span>}
            row={{ id: "r-1", stock: 4 }}
            editor={{ component: QtyStepperCell }}
          />
          <EditableCell
            descriptor={listing}
            field="name"
            kind="string"
            rowId="r-1"
            value="Drill"
            presenter={<span>Drill</span>}
            row={{ id: "r-1", name: "Drill" }}
          />
        </div>
      </MantineProvider>
    </QueryClientProvider>,
  );
  return onRow;
}

afterEach(() => {
  cleanup();
  useToasts.setState({ toasts: [] });
});
beforeEach(() => {
  mutateAsync.mockReset();
  mutateAsync.mockResolvedValue({});
});

describe("a resource's own cell editor (the documented stepper)", () => {
  it("steps without saving or opening the row, and Enter saves the stepped number", () => {
    const onRow = renderStepper();
    fireEvent.click(screen.getByText("4 left"));
    fireEvent.click(screen.getByRole("button", { name: "One more" }));
    fireEvent.click(screen.getByRole("button", { name: "One more" }));
    expect(mutateAsync).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter" });
    expect(mutateAsync).toHaveBeenCalledWith({ id: "r-1", body: { stock: 6 } });
    expect(onRow).not.toHaveBeenCalled();
  });

  it("Escape puts it back, and Tab saves and moves to the next cell", () => {
    renderStepper();
    fireEvent.click(screen.getByText("4 left"));
    fireEvent.click(screen.getByRole("button", { name: "One less" }));
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Escape" });
    expect(mutateAsync).not.toHaveBeenCalled();

    fireEvent.click(screen.getByText("4 left"));
    fireEvent.click(screen.getByRole("button", { name: "One less" }));
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Tab" });
    expect(mutateAsync).toHaveBeenCalledWith({ id: "r-1", body: { stock: 3 } });
    expect((screen.getByRole("textbox") as HTMLInputElement).value).toBe("Drill");
  });

  it("shows a refusal under the stepper", async () => {
    mutateAsync.mockRejectedValue(
      new ApiError(422, "Invalid", { stock: "Not that many in the warehouse" }),
    );
    renderStepper();
    fireEvent.click(screen.getByText("4 left"));
    fireEvent.click(screen.getByRole("button", { name: "One more" }));
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter" });
    expect((await screen.findByRole("alert")).textContent).toBe("Not that many in the warehouse");
  });
});
