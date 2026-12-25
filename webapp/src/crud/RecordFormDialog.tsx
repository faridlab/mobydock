import { Alert, Button, Center, Loader, Stack, Text } from "@mantine/core";
import { useMemo, useState } from "react";
import { Sheet } from "@/components/Sheet";
import { StateArt } from "@/components/stateArt";
import { useToast } from "@/components/toastStore";
import { CrudForm } from "@/crud/CrudForm";
import { useResourceCreate, useResourceItem, useResourcePatch } from "@/crud/hooks";
import { useResourceLabels } from "@/crud/labels";
import { getResource } from "@/crud/registry";
import type { AnyResourceDescriptor } from "@/crud/types";
import { fieldLabelsOf, unplacedErrors } from "@/crud/unplacedErrors";
import { UploadSessionProvider, useUploadSessionHost } from "@/crud/uploadSession";
import { ApiError, humanizeApiError } from "@/lib/api/client";
import { recordErrorsOf } from "@/lib/api/fieldErrors";
import { withoutRuleNames } from "@/lib/errorText";
import { useLocale, useT } from "@/lib/i18n";
import { midSentence } from "@/lib/words";

const FORM_ID = "bb-record-form-dialog";

/**
 * A small record made and changed in a dialog, without leaving the screen: a resource of a few fields (a saved
 * reply, a tag) whose list opens it this way (`formIn: "dialog"`), or any screen that wants one ("+ New reply"
 * from a picker). The fields are the generic form's (`CrudForm`), so the dialog validates as the page form does.
 *
 * With `id` it reads the record and saves what changed (a PATCH of the edited fields); without, it creates one.
 * A refusal that names fields is put on them; the rest is said above the form, each note starting with its field's
 * label. `onSaved` hears the record the service answered with, and the dialog closes.
 */
export function RecordFormDialog({
  resource,
  id,
  opened,
  onClose,
  onSaved,
  initial,
}: {
  /** The resource, by its registry key or its descriptor. */
  resource: string | AnyResourceDescriptor;
  /** The record to change; none to make a new one. */
  id?: string | null;
  opened: boolean;
  onClose: () => void;
  onSaved?: (row: Record<string, unknown>) => void;
  /** What a new record starts with. */
  initial?: Record<string, unknown>;
}) {
  const descriptor = typeof resource === "string" ? getResource(resource) : resource;
  if (!descriptor || !opened) return null;
  return (
    <FormDialog
      // A new record or another one starts a fresh form.
      key={id ?? "new"}
      descriptor={descriptor}
      id={id ?? undefined}
      onClose={onClose}
      onSaved={onSaved}
      initial={initial}
    />
  );
}

function FormDialog({
  descriptor,
  id,
  onClose,
  onSaved,
  initial,
}: {
  descriptor: AnyResourceDescriptor;
  id?: string;
  onClose: () => void;
  onSaved?: (row: Record<string, unknown>) => void;
  initial?: Record<string, unknown>;
}) {
  const t = useT();
  const locale = useLocale();
  const toast = useToast();
  const labels = useResourceLabels(descriptor.name);
  const fieldLabels = useMemo(() => fieldLabelsOf(descriptor, locale), [descriptor, locale]);
  const noun = midSentence(labels.singular);
  const create = useResourceCreate(descriptor);
  const patch = useResourcePatch(descriptor);
  const record = useResourceItem(descriptor, id);
  const [serverErrors, setServerErrors] = useState<Record<string, string>>();
  const [notes, setNotes] = useState<string[]>([]);
  const editing = Boolean(id);
  const pending = create.isPending || patch.isPending;
  // Photos upload as they are picked; they stay only if the save goes through (`uploadSession`).
  const uploads = useUploadSessionHost({ recordId: id });

  const failed = (e: Error) => {
    void uploads.failed();
    const fields = e instanceof ApiError ? e.fieldErrors : undefined;
    if (fields && Object.keys(fields).length) {
      setServerErrors(fields);
      setNotes([...recordErrorsOf(fields)]);
      return;
    }
    setNotes([
      humanizeApiError(withoutRuleNames(e.message)) || t("shared.formDialog.failed", { noun }),
    ]);
  };
  const done = (row: unknown) => {
    uploads.saved();
    toast(t(editing ? "shared.formDialog.saved" : "shared.formDialog.created", { noun }));
    onSaved?.((row ?? {}) as Record<string, unknown>);
    onClose();
  };

  const submit = (values: Record<string, unknown>, ctx: { dirtyFields: string[] }) => {
    setServerErrors(undefined);
    setNotes([]);
    if (editing && id) {
      const body = Object.fromEntries(ctx.dirtyFields.map((f) => [f, values[f]]));
      if (Object.keys(body).length === 0) {
        onClose();
        return;
      }
      patch.mutate({ id, body }, { onSuccess: done, onError: failed });
    } else create.mutate(values, { onSuccess: done, onError: failed });
  };

  // The form says which errors it put on a field; the rest are said above it, each named by its field.
  const placed = (names: string[]) => {
    if (!serverErrors) return;
    setNotes(unplacedErrors(serverErrors, names, fieldLabels));
  };

  return (
    <Sheet
      opened
      onClose={onClose}
      title={editing ? t("shared.formDialog.edit", { noun }) : t("shared.formDialog.new", { noun })}
      size="lg"
      footer={
        <>
          <Button variant="default" onClick={onClose} disabled={pending}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" form={FORM_ID} loading={pending} disabled={editing && !record.data}>
            {editing ? t("shared.formDialog.save") : t("shared.formDialog.create", { noun })}
          </Button>
        </>
      }
    >
      <Stack gap="md">
        {notes.length > 0 ? (
          <Alert color="red" variant="light" role="alert">
            <Stack gap={4}>
              {notes.map((n) => (
                <Text key={n} fz={13}>
                  {n}
                </Text>
              ))}
            </Stack>
          </Alert>
        ) : null}
        {editing && !record.data ? (
          <Center py="xl">
            <StateArt kind="loading" place="area" fallback={<Loader size="sm" />} />
          </Center>
        ) : (
          <UploadSessionProvider host={uploads}>
            <CrudForm
              descriptor={descriptor}
              mode={editing ? "edit" : "create"}
              initial={editing ? (record.data as Record<string, unknown>) : initial}
              formId={FORM_ID}
              onSubmit={submit}
              serverErrors={serverErrors}
              onServerErrorsPlaced={placed}
            />
          </UploadSessionProvider>
        )}
      </Stack>
    </Sheet>
  );
}
