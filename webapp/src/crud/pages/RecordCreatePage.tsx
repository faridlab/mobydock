import { Alert, Box, Button, Center, Checkbox, Loader, Stack, Text } from "@mantine/core";
import { type ToOptions, useNavigate, useSearch } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { keycap } from "@/components/keycap";
import { BackButton, Crumbs, PageHeading } from "@/components/PageHeading";
import { EmptyState, Eyebrow, Panel, RailLayout } from "@/components/primitives";
import { LeaveGuard } from "@/components/save/SaveScope";
import { useToast } from "@/components/toastStore";
import { CrudForm } from "@/crud/CrudForm";
import { writesGenerically } from "@/crud/editability";
import { formChrome, formLayout } from "@/crud/formLayout";
import { useResourceCreate, useResourceItem } from "@/crud/hooks";
import { deriveFields } from "@/crud/introspect";
import { treeParentOf } from "@/crud/tree";
import { fieldLabelsOf, unplacedErrors } from "@/crud/unplacedErrors";
import type { LiveResource } from "@/data/live";
import type { ResourceDef } from "@/data/types";
import { ApiError, humanizeApiError } from "@/lib/api/client";
import { describeFieldErrors } from "@/lib/api/fieldErrors";
import { withoutRuleNames } from "@/lib/errorText";
import { type MessageKey, useLocale, useT } from "@/lib/i18n";
import { useEscapeKey } from "@/lib/useEscapeKey";
import { midSentence } from "@/lib/words";
import { findApp } from "@/menu";
import { fillOf, paths, useGo } from "@/paths";
import { useAppContext } from "@/shell/context";
import { useFoldRecordPanel } from "@/shell/useRecordPanel";
import { UploadSessionProvider, useUploadSessionHost } from "../uploadSession";
import s from "./recordCreatePage.module.css";

const FORM_ID = "bb-create-form";

/** Fields that identify the source record rather than describe it. A duplicate
 *  is a new record: it gets its own id and its own audit trail, so copying these
 *  across would either be rejected by the server or silently claim the
 *  original's history. */
const IDENTITY_FIELDS = [
  "metadata",
  "created_at",
  "updated_at",
  "deleted_at",
  "created_by",
  "updated_by",
  "deleted_by",
];

function stripIdentity(row: Record<string, unknown>, idField: string): Record<string, unknown> {
  const drop = new Set([...IDENTITY_FIELDS, idField]);
  return Object.fromEntries(Object.entries(row).filter(([k]) => !drop.has(k)));
}

/**
 * The create screen.
 *
 * The fields come from `CrudForm`, the same form the schema-driven admin uses:
 * it reads the generated create schema, renders the right input per field
 * through the shared registry, and validates with the schema's own Zod resolver
 * before anything is sent.
 *
 * It replaces the form this screen used to build from a resource's three list
 * columns. That form could be filled in completely and still be rejected, because
 * three columns are not the record — a real create has required fields the list
 * never shows. Deriving the form from the same schema the server validates
 * against is the only version of this screen that can actually create anything.
 *
 * The page around the form is unchanged: heading, panel, side rail, and the
 * save actions in the same places.
 */
export function RecordCreatePage() {
  const go = useGo();
  const t = useT();
  const { appId, resourceId, resource, live } = useAppContext();
  if (!resource || !resourceId || !live) {
    return <PageHeading title={t("list.unknown.title")} sub={t("form.unknown.sub")} />;
  }
  // A record the service makes through its own verbs (a payslip by its run, a
  // leave request by being asked for) has no generic create, so the address
  // says where one comes from instead of offering a form the service refuses.
  if (!writesGenerically(live.descriptor)) {
    return (
      <>
        <PageHeading title={t("form.new", { noun: midSentence(resource.noun) })} />
        <Panel>
          <EmptyState
            title={t("form.notHere.title", { noun: midSentence(resource.noun) })}
            body={t("form.notHere.body")}
            actions={
              <Button variant="default" h={36} onClick={() => go(paths.list(appId, resourceId))}>
                {t("form.backToList")}
              </Button>
            }
          />
        </Panel>
      </>
    );
  }
  return (
    <RecordCreate
      appId={appId}
      resourceId={resourceId}
      resource={resource}
      live={live}
      key={`${appId}.${resourceId}`}
    />
  );
}

function RecordCreate({
  appId,
  resourceId,
  resource,
  live,
}: {
  appId: string;
  resourceId: string;
  resource: ResourceDef;
  live: LiveResource;
}) {
  const go = useGo();
  const navigate = useNavigate();
  const toast = useToast();
  const t = useT();
  const locale = useLocale();
  const create = useResourceCreate(live.descriptor);
  // Photos upload as they are picked; they stay only if the record is created (`uploadSession`).
  const uploads = useUploadSessionHost();
  // Typed into: leaving (Cancel, Escape, a link) asks first, since nothing is written until the record is created.
  const [dirty, setDirty] = useState(false);
  const chrome = formChrome();
  // Ticked, a saved record leaves a fresh form (`FormChrome.saveAndAddAnother`); each save mounts the form anew.
  const [another, setAnother] = useState(false);
  const [round, setRound] = useState(0);

  // `?from=<id>` is how "Duplicate" reaches this screen. The copy is a normal
  // create seeded with the source record — nothing is written until the person
  // saves, so a unique name or code can be changed before it collides.
  // `?parent=<id>` is how a tree row's "Add child" reaches it: the resource's tree field starts on that record.
  // The router reads a number-looking value as a number, so the id is read back as text.
  // `?fill={"name":"…"}` (`paths.createWith`) starts named fields with the given text, over a copy and under a parent.
  const { from, parent, fill } = useSearch({ strict: false }) as {
    from?: string;
    parent?: string | number;
    fill?: unknown;
  };
  const source = useResourceItem(live.descriptor, from);
  const treeField = treeParentOf(live.descriptor);
  const initial = useMemo(() => {
    const own = {
      ...fillOf(fill),
      ...(treeField && parent !== undefined && parent !== ""
        ? { [treeField]: String(parent) }
        : {}),
    };
    if (!source.data) return Object.keys(own).length ? own : undefined;
    return {
      ...stripIdentity(source.data as Record<string, unknown>, live.descriptor.idField ?? "id"),
      ...own,
    };
  }, [source.data, live, treeField, parent, fill]);

  // Described from the create schema rather than the list columns, so the rail
  // reports the shape of the thing actually being submitted.
  const shape = useMemo(() => {
    const fields = deriveFields(live.descriptor.schema.create);
    return { total: fields.length, required: fields.filter((f) => f.required).length };
  }, [live]);
  // "N of N fields are needed … the rest can be filled in later" says nothing when there is no rest: with every
  // field required, the side card and the line under the title are left out.
  const everyFieldRequired = shape.required >= shape.total;

  const cancel = () => go(paths.list(appId, resourceId));
  // Escape leaves the form, the way it leaves a dialog, and asks first the way
  // Cancel does once something was typed. Suspended while the create is in flight,
  // which is also when the button is disabled: navigating away mid-request
  // would leave the person on the list wondering whether it went through.
  useEscapeKey(cancel, !create.isPending);

  // The record panel takes a third of the width, which left the form a sliver. It folds away while a
  // record is being made, and comes back when the screen is left, if it was open when this one opened.
  useFoldRecordPanel();

  // What the server refused on the last submit, put on the fields it names.
  const [serverErrors, setServerErrors] = useState<Record<string, string>>();
  // …and what of it no field shows, said above the form so nothing is lost.
  const [notes, setNotes] = useState<string[]>([]);
  const labels = useMemo(() => fieldLabelsOf(live.descriptor, locale), [live, locale]);

  // The form says which errors it put on a field; the rest are said here.
  const placed = (names: string[]) => {
    if (!serverErrors) return;
    setNotes(unplacedErrors(serverErrors, names, labels));
    const refused = Object.fromEntries(names.map((n) => [n, serverErrors[n]]));
    toast(
      names.length
        ? describeFieldErrors(refused, (field) => labels.get(field))
        : t("form.create.failedAbove", { noun: midSentence(resource.noun) }),
    );
  };

  const submit = (body: Record<string, unknown>) => {
    setServerErrors(undefined);
    setNotes([]);
    create.mutate(body, {
      onSuccess: (row) => {
        uploads.saved();
        const id = (row as { id?: string } | undefined)?.id;
        toast(t("form.create.done", { noun: resource.noun }));
        if (another && chrome.saveAndAddAnother) {
          setDirty(false);
          setRound((r) => r + 1);
          window.scrollTo({ top: 0 });
          return;
        }
        // Land on the new record when the server returned one; otherwise the
        // list, which will have been invalidated and refetched. What was typed
        // is saved now, so the leave warning stands aside.
        void navigate({
          to: (id
            ? paths.record(appId, resourceId, id)
            : paths.list(appId, resourceId)) as ToOptions["to"],
          ignoreBlocker: true,
        });
      },
      onError: (e: Error) => {
        void uploads.failed();
        const fields = e instanceof ApiError ? e.fieldErrors : undefined;
        if (fields && Object.keys(fields).length) {
          // The toast follows once the form has placed what it can (`placed`).
          setServerErrors(fields);
          return;
        }
        toast(
          humanizeApiError(withoutRuleNames(e.message)) ||
            t("form.create.failed", { noun: midSentence(resource.noun) }),
        );
      },
    });
  };

  // The form is built once, from `initial` — seeding it after the fact would
  // leave whatever the person had already typed fighting the record loading in
  // behind them.
  if (from && source.isLoading) {
    return (
      <Center py="xl">
        <Loader />
      </Center>
    );
  }

  // The product's form layout (`setFormLayout`): label-left draws its own cards and has no completeness rail.
  const labelLeft = formLayout() === "label-left";
  const notesAlert =
    notes.length > 0 ? (
      <Alert
        color="red"
        variant="light"
        mb={labelLeft ? 0 : "md"}
        title={t("form.create.notCreated")}
      >
        <Stack gap={4}>
          {notes.map((n) => (
            <Text key={n} fz={13}>
              {n}
            </Text>
          ))}
        </Stack>
      </Alert>
    ) : null;
  const form = (
    <UploadSessionProvider host={uploads}>
      <CrudForm
        key={round}
        descriptor={live.descriptor}
        mode="create"
        initial={initial}
        formId={FORM_ID}
        onSubmit={submit}
        serverErrors={serverErrors}
        onServerErrorsPlaced={placed}
        onDirtyChange={setDirty}
      />
    </UploadSessionProvider>
  );

  return (
    <>
      <LeaveGuard when={dirty && !create.isPending} />
      <PageHeading
        title={
          from
            ? t("form.duplicate", { noun: midSentence(resource.noun) })
            : chrome.titleFromCreateLabel && live.descriptor.createLabel
              ? t(live.descriptor.createLabel as MessageKey)
              : t("form.new", { noun: midSentence(resource.noun) })
        }
        sub={
          from
            ? t("form.duplicate.sub", { noun: midSentence(resource.noun) })
            : live.descriptor.createSub
              ? t(live.descriptor.createSub as MessageKey)
              : everyFieldRequired
                ? undefined
                : t("form.new.sub")
        }
        backButton={
          chrome.trail ? <BackButton label={t("form.backToList")} onClick={cancel} /> : undefined
        }
        breadcrumb={
          chrome.trail ? (
            <Crumbs
              items={[
                ...(findApp(appId)?.name ? [{ label: findApp(appId)?.name ?? "" }] : []),
                { label: resource.label, onClick: cancel },
              ]}
            />
          ) : undefined
        }
      />

      {labelLeft ? (
        // The label-left form's sections are cards of their own, so they stand on the page with no panel around
        // them, and the way out and the save sit in a bar that stays at the foot of the screen while it scrolls.
        <Box style={{ minWidth: 0 }}>
          <Stack gap={20}>
            {notesAlert}
            {form}
          </Stack>
          <div className={`${s.footer} bb-action-row`} data-create-footer>
            {chrome.saveAndAddAnother && !from ? (
              <Checkbox
                className={s.another}
                label={t("form.create.another")}
                checked={another}
                onChange={(e) => setAnother(e.currentTarget.checked)}
              />
            ) : null}
            <Button variant="outline" onClick={cancel} disabled={create.isPending}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" form={FORM_ID} loading={create.isPending}>
              {chrome.plainSave
                ? t("common.save")
                : t("form.create.submit", { noun: midSentence(resource.noun) })}
            </Button>
          </div>
        </Box>
      ) : (
        <RailLayout
          rail={
            everyFieldRequired ? undefined : (
              <Stack gap={14}>
                <Panel p="16px 18px">
                  <Eyebrow mb={8}>{t("form.rail.title")}</Eyebrow>
                  <Text fz={13} c="var(--bb-muted)">
                    {t("form.rail.required", { required: shape.required, total: shape.total })}
                  </Text>
                </Panel>
              </Stack>
            )
          }
        >
          {/* The actions sit on the card's own band, the way a dialog's do —
              quiet way out on the left, the committing action on the right —
              rather than floating right-aligned at the end of the fields. A form
              is the same kind of thing as a dialog: something you fill in and
              then either commit or abandon, and the band is what marks where the
              filling in stops.

              The `esc` chip is the same one the dialogs carry, and it is honest
              here for the same reason: the key is wired (see `useEscapeKey`),
              including standing down while a field's own dropdown has Escape to
              itself. */}
          <Panel
            p="20px 22px"
            footer={
              <>
                <Button
                  variant="subtle"
                  size="sm"
                  onClick={cancel}
                  disabled={create.isPending}
                  rightSection={keycap("esc")}
                >
                  {t("common.cancel")}
                </Button>
                <Button type="submit" form={FORM_ID} size="sm" loading={create.isPending}>
                  {t("form.create.submit", { noun: midSentence(resource.noun) })}
                </Button>
              </>
            }
          >
            <Box style={{ minWidth: 0 }}>
              {notesAlert}
              {form}
            </Box>
          </Panel>
        </RailLayout>
      )}
    </>
  );
}
