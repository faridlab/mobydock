import { Box, NumberInput } from "@mantine/core";
import { useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useCallback, useContext, useEffect, useRef, useState } from "react";
import { useToast } from "@/components/toastStore";
import { crudKeys } from "@/crud/hooks";
import type { AnyResourceDescriptor, NestedCellEdit, NestedChild } from "@/crud/types";
import { toApiError } from "@/lib/api/client";
import { formatCurrency, formatNumber } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { useIsOnline } from "@/lib/offline/useIsOnline";
import {
  type CellEditorApi,
  CellEditorFrame,
  OPEN_CELL_EVENT,
  openNeighbourCell,
  useCellEditor,
} from "./celledit/CellEditorFrame";
import { CurrencyCell } from "./celledit/CurrencyCell";
import s from "./celledit/cellEditor.module.css";
import { CellSurface } from "./celledit/surface";
import { EDITOR_MIN_WIDTH } from "./celledit/types";

/**
 * A CHILD'S VALUE EDITED IN ITS CELL: a variant's price or stock under its product's row (`NestedColumn.edit`).
 *
 * The same frame, keyboard and behaviour as a row's own cell (`EditableCell`): Enter or F2 opens it, Enter
 * saves, Escape puts back, Tab saves and opens the next editable cell (price → stock → the next variant). The
 * new value shows at once; the resource's own call writes it (`NestedCellEdit.save`); the toast offers Undo,
 * which writes the old value back the same way; a refusal puts the value back and reopens the editor with the
 * reason on the field.
 */

/** The value as a number, or NaN when it is not one. */
export const asNumber = (v: unknown): number =>
  v === "" || v === null || v === undefined ? Number.NaN : Number(v);

/** A child's value in words, the way its column shows it. */
export const nestedValueText = (kind: NestedCellEdit["kind"], n: number): string =>
  kind === "money" ? formatCurrency(n) : formatNumber(n);

/** The input for a nested value: an amount in the configured currency, or a whole number. */
export function NestedValueInput({ kind, min }: { kind: NestedCellEdit["kind"]; min?: number }) {
  const { draft, setDraft, fieldProps } = useCellEditor();
  if (kind === "money") return <CurrencyCell field="" />;
  return (
    <NumberInput
      {...fieldProps}
      value={(draft as number | string | null | undefined) ?? ""}
      onChange={setDraft}
      allowDecimal={false}
      min={min ?? 0}
      hideControls
      inputMode="numeric"
    />
  );
}

/**
 * Save one child's value with the shared behaviour, and Undo for it. Resolves with the reason it was refused,
 * or null once saved.
 */
export function useNestedSave(descriptor: AnyResourceDescriptor) {
  const qc = useQueryClient();
  const toast = useToast();
  const t = useT();
  const refresh = useCallback(() => {
    void qc.invalidateQueries({ queryKey: crudKeys(descriptor.name).all });
    void qc.invalidateQueries({ queryKey: ["nested-facts"] });
  }, [qc, descriptor.name]);

  return useCallback(
    async (
      spec: NestedCellEdit,
      input: { child: NestedChild; row: Record<string, unknown>; next: number; before: number },
      words: { field: string; name: string },
      opts?: { quiet?: boolean },
    ): Promise<string | null> => {
      try {
        await spec.save(input);
      } catch (e) {
        const err = toApiError(e);
        return Object.values(err.fieldErrors ?? {})[0] ?? err.message ?? t("actions.inline.failed");
      }
      refresh();
      if (!opts?.quiet) {
        toast(t("table.nested.updated", words), {
          label: t("actions.undo"),
          run: () => {
            void spec
              .save({ ...input, next: input.before, before: input.next })
              .then(() => toast(t("table.nested.undone", words)))
              .catch(() => toast(t("table.nested.undoFailed", words)))
              .finally(refresh);
          },
        });
      }
      return null;
    },
    [refresh, toast, t],
  );
}

export interface NestedEditableCellProps {
  descriptor: AnyResourceDescriptor;
  child: NestedChild;
  row: Record<string, unknown>;
  spec: NestedCellEdit;
  /** The column's name ("Price") and the child's ("2000W / Red"), for the toast and the field's label. */
  field: string;
  name: string;
  /** What the cell shows when it is not being edited. */
  presenter: ReactNode;
}

export function NestedEditableCell(props: NestedEditableCellProps) {
  // A phone row only shows; its "Ubah" sheet is where a child's value changes.
  if (useContext(CellSurface) === "phone") return <>{props.presenter}</>;
  return <InPlaceNestedCell {...props} />;
}

function InPlaceNestedCell({
  descriptor,
  child,
  row,
  spec,
  field,
  name,
  presenter,
}: NestedEditableCellProps) {
  const t = useT();
  const isOnline = useIsOnline();
  const save = useNestedSave(descriptor);
  const root = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLDivElement>(null);
  const stored = spec.value(child);
  const locked = spec.locked?.(child);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraftState] = useState<unknown>(stored);
  const draftRef = useRef<unknown>(stored);
  const editingRef = useRef(false);
  const refocus = useRef(false);
  // The value just saved, shown until the list reads it back.
  const [shown, setShown] = useState<number | undefined>(undefined);
  const editable = isOnline && stored !== undefined && !locked;

  // A fresh read of the child replaces the value held for it.
  const [readBack, setReadBack] = useState(stored);
  if (readBack !== stored) {
    setReadBack(stored);
    setShown(undefined);
  }

  const setDraft = useCallback((next: unknown) => {
    draftRef.current = next;
    setDraftState(next);
  }, []);
  const current = shown ?? stored;

  const open = useCallback(
    (seed: unknown = current, why: string | null = null) => {
      if (!editable) return;
      setDraft(seed);
      setError(why);
      editingRef.current = true;
      setEditing(true);
    },
    [editable, current, setDraft],
  );
  const close = (keyboard: boolean) => {
    editingRef.current = false;
    refocus.current = keyboard;
    setEditing(false);
  };

  useEffect(() => {
    if (!editing && refocus.current) {
      refocus.current = false;
      opener.current?.focus();
    }
  }, [editing]);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const onOpen = () => {
      opener.current?.focus();
      open();
    };
    el.addEventListener(OPEN_CELL_EVENT, onOpen);
    return () => el.removeEventListener(OPEN_CELL_EVENT, onOpen);
  }, [open]);

  const commit = (next: unknown = draftRef.current, then?: { move?: 1 | -1 }) => {
    if (!editingRef.current || current === undefined) return;
    const n = asNumber(next);
    const move = () => {
      if (then?.move) openNeighbourCell(root.current, then.move);
    };
    if (!Number.isFinite(n) || n < (spec.min ?? 0)) {
      setError(t("table.cell.invalid"));
      return;
    }
    if (n === current) {
      close(!then?.move);
      move();
      return;
    }
    close(!then?.move);
    move();
    setShown(n);
    void save(spec, { child, row, next: n, before: current }, { field, name }).then((why) => {
      if (why === null) return;
      setShown(undefined);
      open(next, why);
    });
  };

  if (!editing) {
    const text = shown !== undefined ? nestedValueText(spec.kind, shown) : presenter;
    if (!editable) {
      return (
        <Box component="span" title={locked}>
          {text}
        </Box>
      );
    }
    return (
      <Box ref={root} data-editable-cell style={{ display: "inline-block", maxWidth: "100%" }}>
        <Box
          ref={opener}
          className={`${s.opener} bb-editable`}
          role="button"
          tabIndex={0}
          aria-label={t("table.cell.editField", { field: `${field} ${name}` })}
          title={t("table.cell.clickToEdit")}
          onClick={(e) => {
            e.stopPropagation();
            open();
          }}
          onKeyDown={(e) => {
            if (e.key !== "Enter" && e.key !== "F2") return;
            e.preventDefault();
            e.stopPropagation();
            open();
          }}
        >
          {text}
        </Box>
      </Box>
    );
  }

  const api: CellEditorApi = {
    value: current,
    draft,
    setDraft: (next) => {
      setDraft(next);
      if (error) setError(null);
    },
    commit,
    pick: (next) => commit(next),
    cancel: () => {
      setError(null);
      close(true);
    },
    error,
    pending: false,
    variant: "cell",
    field,
    label: `${field} ${name}`,
  };
  return (
    <Box ref={root} data-editable-cell>
      <CellEditorFrame
        api={api}
        presenter={presenter}
        minWidth={spec.kind === "money" ? EDITOR_MIN_WIDTH.money : EDITOR_MIN_WIDTH.number}
      >
        <NestedValueInput kind={spec.kind} min={spec.min} />
      </CellEditorFrame>
    </Box>
  );
}
