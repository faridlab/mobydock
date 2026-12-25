import { Stack, Text } from "@mantine/core";
import { useCallback } from "react";
import { openNotice } from "@/components/confirm";
import { useToast } from "@/components/toastStore";
import { formatDateTime, formatRelative } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { fieldLabel } from "./fieldLabels";
import { listNames } from "./introspect";
import type { AnyResourceDescriptor } from "./types";
import type { UndoEntry } from "./undoJournal";
import { useRevert } from "./useRevert";

/**
 * Running an undo and saying what happened.
 *
 * One place, because the two ways to reach an undo — the button on the save
 * confirmation and the list on the record — must not disagree about what a
 * refusal means. A refusal is the interesting case and it gets a dialog rather
 * than a toast: it is the moment someone learns that the record has moved on
 * without them, and that is worth reading rather than glimpsing.
 */

function Refusal({
  fields,
  editedAt,
  by,
  at,
}: {
  fields: string[];
  editedAt: number;
  by?: string;
  at?: string;
}) {
  const tr = useT();
  return (
    <Stack gap="sm">
      <Text size="sm">
        {tr("actions.undo.youChanged", {
          fields: listNames(fields),
          when: formatRelative(new Date(editedAt)),
        })}
      </Text>
      <Text size="sm">
        {/* Named only as the record's last writer, which is who to ask — not
            provably the author of the change that blocked this. */}
        {at
          ? tr(by ? "actions.undo.writtenAgainBy" : "actions.undo.writtenAgainAt", {
              when: formatRelative(at),
              by: by ?? "",
              at: formatDateTime(at),
            })
          : tr("actions.undo.writtenAgain")}
      </Text>
      <Text size="sm" fw={600}>
        {tr("actions.undo.nothingWritten")}
      </Text>
      <Text size="xs" c="dimmed">
        {tr("actions.undo.changeIt")}
      </Text>
    </Stack>
  );
}

/** Revert one journalled edit and report the outcome. */
export function useUndoAction(d: AnyResourceDescriptor) {
  const revert = useRevert(d);
  const toast = useToast();
  const tr = useT();

  return useCallback(
    async (entry: UndoEntry) => {
      const outcome = await revert(entry);

      if (outcome.ok) {
        toast(
          tr("actions.undo.done", {
            fields: listNames(outcome.fields.map((f) => fieldLabel(d, f))),
          }),
        );
        return;
      }
      if (outcome.reason === "expired") {
        toast(tr("actions.undo.expired"));
        return;
      }
      if (outcome.reason === "required") {
        // Not a conflict with anyone — the record simply cannot hold nothing
        // there, so there is no earlier state to go back to.
        toast(
          tr("actions.undo.required", {
            fields: listNames(outcome.fields.map((f) => fieldLabel(d, f))),
          }),
        );
        return;
      }
      if (outcome.reason === "unreadable") {
        toast(outcome.message);
        return;
      }
      const fields = outcome.fields.map((f) => fieldLabel(d, f));
      openNotice({
        title: tr("actions.undo.refusedTitle", { fields: listNames(fields) }),
        children: <Refusal fields={fields} editedAt={entry.at} by={outcome.by} at={outcome.at} />,
        closeLabel: tr("actions.undo.gotIt"),
      });
    },
    [revert, toast, tr, d],
  );
}
