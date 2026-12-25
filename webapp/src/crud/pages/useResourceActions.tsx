import { Text } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { openConfirm } from "@/components/confirm";
import { resourceLabels } from "@/crud/labels";
import { getErrorMessage } from "@/lib/api/client";
import { useT } from "@/lib/i18n";
import { midSentence } from "@/lib/words";
import {
  useResourceBatchDelete,
  useResourceBatchPermanentDelete,
  useResourceBatchRestore,
  useResourceDelete,
  useResourceEmptyTrash,
  useResourcePermanentDelete,
  useResourceRestore,
  useResourceRestoreAll,
} from "../hooks";
import type { AnyResourceDescriptor } from "../types";

// biome-ignore lint/suspicious/noExplicitAny: rows are per-resource entities
type Row = any;

/**
 * All CRUD side-effects for the list page — single + bulk delete/restore and the
 * trash-wide restore-all / empty-trash — each wrapped in its confirm dialog +
 * success/error toast. Returns the handlers (used by row actions and the
 * selection bar) and the pending flags the bar's buttons spin on.
 */
export function useResourceActions(
  d: AnyResourceDescriptor,
  opts: {
    idField: string;
    selectedIds: string[];
    clearSelection: () => void;
    /**
     * How to name one row in a dialog, when the rows are not the records the
     * server sent. A screen that hands these actions a shape of its own — a
     * display row derived from a record, say — knows the title it is already
     * showing, and the descriptor's label field means nothing against it.
     */
    titleOf?: (row: Row) => string;
  },
) {
  const { idField, selectedIds, clearSelection } = opts;
  const tr = useT();
  // A resource's names as they read inside a sentence.
  const words = () => {
    const l = resourceLabels(d);
    return { noun: midSentence(l.singular), plural: midSentence(l.plural) };
  };
  const confirmLabels = (confirm: string) => ({ confirm, cancel: tr("common.cancel") });

  const deleteMut = useResourceDelete(d);
  const batchDeleteMut = useResourceBatchDelete(d);
  const restoreMut = useResourceRestore(d);
  const permanentDeleteMut = useResourcePermanentDelete(d);
  const batchRestoreMut = useResourceBatchRestore(d);
  const batchPermanentDeleteMut = useResourceBatchPermanentDelete(d);
  const restoreAllMut = useResourceRestoreAll(d);
  const emptyTrashMut = useResourceEmptyTrash(d);

  const notifyError = (title: string, err: unknown) =>
    notifications.show({ color: "red", title, message: getErrorMessage(err) });
  const ok = (message: string) => notifications.show({ color: "teal", message });
  // Falls back to the id rather than to `String(undefined)`: a row that does not
  // carry the label field is a caller mismatch, and "Delete \"undefined\"?" tells
  // an operator nothing about what they are about to delete — where the id at
  // least identifies it.
  const titleOf =
    opts.titleOf ??
    ((row: Row) => {
      const label = d.labelField ? row[d.labelField] : undefined;
      return label == null || label === "" ? String(row[idField]) : String(label);
    });

  // ── Active-mode actions ──
  function confirmBulkDelete() {
    openConfirm({
      title: tr("actions.delete.manyTitle", { count: selectedIds.length, ...words() }),
      children: (
        <Text size="sm">{tr("actions.delete.manyBody", { count: selectedIds.length })}</Text>
      ),
      labels: confirmLabels(tr("common.delete")),
      confirmProps: { color: "red" },
      onConfirm: async () => {
        const n = selectedIds.length;
        try {
          await batchDeleteMut.mutateAsync(selectedIds);
          clearSelection();
          ok(tr("actions.delete.manyDone", { count: n, ...words() }));
        } catch (err) {
          notifyError(tr("actions.delete.failed"), err);
        }
      },
    });
  }

  function confirmDelete(row: Row) {
    const id = String(row[idField]);
    openConfirm({
      title: tr("actions.delete.oneTitle", words()),
      children: <Text size="sm">{tr("actions.delete.oneBody", { title: titleOf(row) })}</Text>,
      labels: confirmLabels(tr("common.delete")),
      confirmProps: { color: "red" },
      onConfirm: async () => {
        try {
          await deleteMut.mutateAsync(id);
          ok(tr("actions.delete.oneDone", { noun: resourceLabels(d).singular }));
        } catch (err) {
          notifyError(tr("actions.delete.failed"), err);
        }
      },
    });
  }

  // ── Trash-mode actions ──
  async function restoreRow(row: Row) {
    try {
      await restoreMut.mutateAsync(String(row[idField]));
      ok(tr("actions.restore.oneDone", { noun: resourceLabels(d).singular }));
    } catch (err) {
      notifyError(tr("actions.restore.failed"), err);
    }
  }

  function confirmPermanentDelete(row: Row) {
    const id = String(row[idField]);
    openConfirm({
      title: tr("actions.purge.oneTitle", words()),
      children: <Text size="sm">{tr("actions.purge.oneBody", { title: titleOf(row) })}</Text>,
      labels: confirmLabels(tr("actions.purge.confirm")),
      confirmProps: { color: "red" },
      onConfirm: async () => {
        try {
          await permanentDeleteMut.mutateAsync(id);
          ok(tr("actions.purge.oneDone", { noun: resourceLabels(d).singular }));
        } catch (err) {
          notifyError(tr("actions.delete.failed"), err);
        }
      },
    });
  }

  async function bulkRestore() {
    const n = selectedIds.length;
    try {
      await batchRestoreMut.mutateAsync(selectedIds);
      clearSelection();
      ok(tr("actions.restore.manyDone", { count: n, ...words() }));
    } catch (err) {
      notifyError(tr("actions.restore.failed"), err);
    }
  }

  function confirmBulkPermanentDelete() {
    openConfirm({
      title: tr("actions.purge.manyTitle", { count: selectedIds.length, ...words() }),
      children: (
        <Text size="sm">{tr("actions.purge.manyBody", { count: selectedIds.length })}</Text>
      ),
      labels: confirmLabels(tr("actions.purge.confirm")),
      confirmProps: { color: "red" },
      onConfirm: async () => {
        const n = selectedIds.length;
        try {
          await batchPermanentDeleteMut.mutateAsync(selectedIds);
          clearSelection();
          ok(tr("actions.purge.manyDone", { count: n, ...words() }));
        } catch (err) {
          notifyError(tr("actions.delete.failed"), err);
        }
      },
    });
  }

  function confirmRestoreAll() {
    openConfirm({
      title: tr("actions.restoreAll.title", words()),
      children: <Text size="sm">{tr("actions.restoreAll.body")}</Text>,
      labels: confirmLabels(tr("actions.restoreAll.confirm")),
      onConfirm: async () => {
        try {
          await restoreAllMut.mutateAsync();
          ok(tr("actions.restoreAll.done", words()));
        } catch (err) {
          notifyError(tr("actions.restore.failed"), err);
        }
      },
    });
  }

  function confirmEmptyTrash() {
    openConfirm({
      title: tr("actions.emptyTrash.title", words()),
      children: <Text size="sm">{tr("actions.emptyTrash.body")}</Text>,
      labels: confirmLabels(tr("actions.emptyTrash.confirm")),
      confirmProps: { color: "red" },
      onConfirm: async () => {
        try {
          await emptyTrashMut.mutateAsync();
          ok(tr("actions.emptyTrash.done"));
        } catch (err) {
          notifyError(tr("actions.emptyTrash.failed"), err);
        }
      },
    });
  }

  return {
    confirmDelete,
    restoreRow,
    confirmPermanentDelete,
    confirmBulkDelete,
    bulkRestore,
    confirmBulkPermanentDelete,
    confirmRestoreAll,
    confirmEmptyTrash,
    pending: {
      batchDelete: batchDeleteMut.isPending,
      batchRestore: batchRestoreMut.isPending,
      batchPermanentDelete: batchPermanentDeleteMut.isPending,
      restoreAll: restoreAllMut.isPending,
      emptyTrash: emptyTrashMut.isPending,
    },
  };
}
