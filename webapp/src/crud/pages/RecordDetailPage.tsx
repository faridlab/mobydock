import {
  ActionIcon,
  Box,
  Button,
  Group,
  Menu,
  ScrollArea,
  Stack,
  Tabs,
  Text,
  Tooltip,
  UnstyledButton,
} from "@mantine/core";
import {
  IconArrowRight,
  IconCheck,
  IconDots,
  IconLink,
  IconPencil,
  IconTrash,
} from "@tabler/icons-react";
import { Navigate, type ToOptions, useRouterState, useSearch } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "@/auth/AuthProvider";
import { ActorName } from "@/components/ActorName";
import { ChildRecordsPanel, useChildCount } from "@/components/ChildRecords";
import { openConfirm } from "@/components/confirm";
import { AuditRows, auditEntries } from "@/components/form/molecules/AuditPanel";
import { LoadError } from "@/components/LoadError";
import { BackButton, Crumbs, PageHeading } from "@/components/PageHeading";
import {
  EmptyState,
  Eyebrow,
  hasStatus,
  ListRow,
  Panel,
  PanelSheet,
} from "@/components/primitives";
import { ProfileBand } from "@/components/profile/ProfileBand";
import { WalkPager } from "@/components/profile/WalkPager";
import { RecentChanges } from "@/components/RecentChanges";
import { RecordActions } from "@/components/RecordActions";
import { childKey, RecordContext, splitFields } from "@/components/RecordContext";
import { RecordHistoryList } from "@/components/RecordHistory";
import { RecordPicture } from "@/components/RecordPicture";
import { RecordRoad } from "@/components/RecordRoad";
import { RecordSiblings } from "@/components/RecordSiblings";
import { RelativeTime } from "@/components/RelativeTime";
import { SkeletonLines } from "@/components/SkeletonLines";
import { TONE_VARS, toneOf } from "@/components/theme/tone";
import { useToast } from "@/components/toastStore";
import { useActorNames } from "@/crud/actorNames";
import { CrudForm } from "@/crud/CrudForm";
import { type ChildRelation, relatedCollectionsOf } from "@/crud/childRelations";
import { defaultCell } from "@/crud/columns";
import { editableFieldsOf, writesGenerically } from "@/crud/editability";
import { fieldLabel, valueWord } from "@/crud/fieldLabels";
import { changesByField, useRecordHistory } from "@/crud/history";
import { useResourceCreate, useResourceDelete } from "@/crud/hooks";
import { isBlank } from "@/crud/introspect";
import { resourceLabels } from "@/crud/labels";
import { keepActiveTabInView } from "@/crud/pages/tabStrip";
import { permissionFor } from "@/crud/permissions";
import { availableActions, drawsRoad, lifecycleStateOf } from "@/crud/recordActions";
import { recordLook } from "@/crud/recordLook";
import { detailFieldsOf } from "@/crud/recordSheet";
import { recordTabsFor } from "@/crud/recordTabs";
import { useRecordWalk } from "@/crud/recordWalk";
import type { AnyResourceDescriptor } from "@/crud/types";
import { useFieldCommit } from "@/crud/useFieldCommit";
import { useResourceAccess } from "@/crud/useResourceAccess";
import { fieldsTheBandSays, type LiveResource, useLiveRecord } from "@/data/live";
import type { ResourceDef } from "@/data/types";
import { statusOf } from "@/lib/api/friendlyError";
import { formatDate } from "@/lib/format";
import { type MessageKey, useT } from "@/lib/i18n";
import { midSentence } from "@/lib/words";
import { appOfKey, findApp } from "@/menu";
import { paths, useGo } from "@/paths";
import { useAppContext } from "@/shell/context";
import { noteRecord } from "@/shell/recents";
import { UploadSessionProvider, useUploadSessionHost } from "../uploadSession";
import rs from "./recordPage.module.css";

const TABS = ["Overview", "History"] as const;
/** What each fixed tab reads as; the tab's value stays the English word the screen compares. */
const TAB_LABEL: Record<(typeof TABS)[number], MessageKey> = {
  Overview: "record.tab.overview",
  History: "record.tab.history",
};

/**
 * How many child collections the tab bar shows before the rest go behind one
 * menu. A record can be named by fifty other entities — every one of them is
 * reachable, but a bar of fifty chips is a wall, and the ones past the first
 * few are mentions rather than what the record owns.
 */
const CHILD_TABS_IN_BAR = 4;

/**
 * A single record: its own fields, its history, and the collections that hang
 * off it, all read from the schema. A document's lines are one of those
 * collections (a child the roles table marks LINE); the approval deciding a
 * record sits beside it, read from the approvals module.
 *
 * The record sits between the list it came from and a pane of its context.
 *
 * Each fact is said once. The header carries the title, its status and the line
 * under it, with the record's own picture when it has one (a person's avatar, a
 * product's photo) and no tile when it has none. The facts under the name are the
 * record's list fields the header does not say and Details cannot edit; Details
 * lists the rest, and is not drawn when nothing is left. The full id is copied
 * from the menu, never printed.
 */
/** Records that are ended through their own process, never deleted: an employee is offboarded. */
const NEVER_DELETED = new Set(["employee", "employment"]);

export function RecordDetailPage() {
  const { appId, resourceId, recordId, resource, live } = useAppContext();
  const pathname = useRouterState({ select: (st) => st.location.pathname });
  const { can } = useAuth();
  // Guard before the body: it opens with a query and a long run of hooks, so it
  // must never mount without the resource that query needs.
  if (!resource || !resourceId || !recordId || !live) {
    return <MissingRecord appId={appId} resourceId={resourceId ?? ""} />;
  }
  // A resource with a screen of its own for one record is read and changed there: one place, not two. Someone who
  // may only read it keeps the record page, since the edit screen is not theirs to open.
  const editor = live.descriptor.editor;
  const update = permissionFor(live.descriptor, "update");
  const screen = !update || can(update) ? editor?.edit?.(recordId) : undefined;
  if (screen) {
    // Already there (an address the router could not place falls back to this route): stop, never loop.
    if (screen === pathname) return null;
    return <Navigate to={screen as ToOptions["to"]} replace />;
  }
  return (
    <RecordDetail
      appId={appId}
      resourceId={resourceId}
      recordId={recordId}
      resource={resource}
      live={live}
      // Remount per record so tab, draft, and line-edit state never carries
      // from one record to the next.
      key={`${appId}.${resourceId}.${recordId}`}
    />
  );
}

function RecordDetail({
  appId,
  resourceId,
  recordId,
  resource,
  live,
}: {
  appId: string;
  resourceId: string;
  recordId: string;
  resource: ResourceDef;
  live: LiveResource;
}) {
  const go = useGo();
  const toast = useToast();
  const tr = useT();
  // The list this record was opened from, when it was: the band steps through it.
  const walk = useRecordWalk((st) => st.walk);

  const { row, record, isLoading, error, refetch } = useLiveRecord(live, recordId);
  // A field here is saved as soon as it is left, so a photo is kept the moment it is uploaded.
  const uploads = useUploadSessionHost({ recordId, final: true });
  // The palette's "Recently opened" remembers the records a person came to, by their name.
  const recordName = record?.name;
  useEffect(() => {
    if (recordName) noteRecord(resourceId, recordId, recordName);
  }, [resourceId, recordId, recordName]);
  // The audit trail, when this record's table keeps one; the History tab
  // prefers it over the lifecycle stamps.
  // A resource that says `history: false` has none worth reading: no tab, no read of its trail, no change marks.
  const showHistory = live.descriptor.history !== false;
  const trail = useRecordHistory(showHistory ? live.descriptor : null, recordId);
  // Each field's recorded changes, shown beside its value, and the people who made them by name.
  const fieldChanges = useMemo(
    () => (trail.data?.kind === "entries" ? changesByField(trail.data.entries) : {}),
    [trail.data],
  );
  const changedFields = Object.keys(fieldChanges).length;
  const nameOf = useActorNames(
    useMemo(
      () => (trail.data?.kind === "entries" ? trail.data.entries.map((e) => e.actor) : []),
      [trail.data],
    ),
  );
  const commitFields = useFieldCommit(live.descriptor);
  const remove = useResourceDelete(live.descriptor);
  const create = useResourceCreate(live.descriptor);

  // ── What hangs off this record ───────────────────────────────────────────
  //
  // Every entity carrying a key back to this one, read off the schema rather
  // than authored here (`src/crud/childRelations.ts`): a country arrives with
  // its provinces, cities, districts and subdistricts, an order with its lines,
  // and an entity added to the schema tomorrow arrives with whatever names it.
  const childTabs = useMemo(
    () =>
      relatedCollectionsOf(live.descriptor).map(({ relation, label }) => ({
        key: `child:${relation.resource}:${relation.fk}`,
        relation,
        label,
      })),
    [live.descriptor],
  );

  // The tabs the resource draws itself (`recordTabs`), the ones the caller holds the permission for.
  const { can: holds } = useAuth();
  const ownTabs = useMemo(() => recordTabsFor(live.descriptor, holds), [live.descriptor, holds]);

  const [tab, setTab] = useState<string>("Overview");
  // The tab strip scrolls sideways on a phone: the tab picked is brought fully into view, not left half behind the edge.
  const tabStrip = useRef<HTMLDivElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs again when the picked tab changes
  useEffect(() => {
    if (!isLoading) keepActiveTabInView(tabStrip.current);
  }, [tab, isLoading]);
  /** A collection promoted out of the overflow menu, so it stays visible. */
  const [pickedChild, setPickedChild] = useState<string | null>(null);
  // The server's word on the field an inline edit was refused for, shown on it.
  const [inlineErrors, setInlineErrors] = useState<Record<string, string>>();
  // The `cards` layout (`setRecordLook`): the cards read only until "Edit", or a list's edit button (`?edit=1`).
  const cardsLayout = recordLook().layout === "cards";
  const { edit: editParam } = useSearch({ strict: false }) as { edit?: string | number | boolean };
  const [editingCards, setEditingCards] = useState(
    () => editParam === 1 || editParam === "1" || editParam === true,
  );
  // The context rail's sections each decide for themselves whether they have anything to say, some only
  // once a read lands. A rail none of them filled is not drawn: an empty card under a record says nothing.
  const [railEmpty, setRailEmpty] = useState(false);
  const watchRail = useCallback((el: HTMLElement | null) => {
    if (!el) return;
    const check = () => setRailEmpty(el.childElementCount === 0);
    check();
    const watch = new MutationObserver(check);
    watch.observe(el, { childList: true });
    return () => watch.disconnect();
  }, []);

  const shownChildTabs = childTabs.slice(0, CHILD_TABS_IN_BAR);
  const restChildTabs = childTabs.slice(CHILD_TABS_IN_BAR);
  const promotedChild = restChildTabs.find((c) => c.key === pickedChild);
  const barChildTabs = promotedChild ? [...shownChildTabs, promotedChild] : shownChildTabs;
  const openChild = childTabs.find((c) => c.key === tab);
  const openOwn = ownTabs.find((o) => o.key === tab);
  // Whether the service takes generic writes here (`descriptor.writes`); a
  // record moved only by its verbs offers no duplicate or delete.
  const generic = writesGenerically(live.descriptor);
  // …and whether the caller may change or remove records, which only the permissions of their role can tell.
  const { may } = useResourceAccess();
  const mayUpdate = generic && may(live.descriptor, "update");
  const mayDuplicate = generic && may(live.descriptor, "create");
  /** Opens a collection's tab from the context pane, promoting it into the bar
   *  when it sits behind the overflow menu. */
  const openChildTab = (relation: ChildRelation) => {
    const key = `child:${relation.resource}:${relation.fk}`;
    if (restChildTabs.some((c) => c.key === key)) setPickedChild(key);
    setTab(key);
  };

  if (isLoading) {
    return (
      <>
        <PageHeading title={resource.noun} />
        <Panel>
          <SkeletonLines
            lines={7}
            label={tr("record.loading", { noun: resource.noun.toLowerCase() })}
          />
        </Panel>
      </>
    );
  }

  // Only a 404 means the record is gone. A refusal or a server failure is said
  // as what it is, with a retry — "no longer exists" would send someone looking
  // for a deletion that never happened.
  if (error && statusOf(error) !== 404) {
    return (
      <>
        <PageHeading title={resource.noun} />
        <LoadError
          error={error}
          what={tr("record.loadWhat", { noun: midSentence(resource.noun) })}
          onRetry={refetch}
        />
      </>
    );
  }

  if (!record || !row) return <MissingRecord appId={appId} resourceId={resourceId} />;

  // The field model comes from the schema now, through the same builder the
  // create form uses (see `CrudForm inline` below). The screen used to keep its
  // own: a name, a subtitle, three unnamed cells and a status, mapped from the
  // list's column plan. That could render a record whose shape no longer matched
  // the entity — an empty row where a cell had no field behind it, a status on an
  // entity that has none — and it disagreed with the create form by definition.

  // `record.sub` is a real field on most resources — a work email, whoever
  // raised the request — and empty on one that has no subtitle field of its own,
  // where the line under the name is left out rather than filled with the id.
  const hasSub = !!live.plan.sub || !!live.descriptor.identity?.subtitle;
  const sub = hasSub && !isBlank(record.sub) && record.sub !== "—" ? record.sub : "";

  // The record's history is what the server recorded about it and nothing more.
  // This list used to be four invented lines — two named colleagues who do not
  // exist, an approval chain nobody ran, an import from a file that was never
  // uploaded — sitting beside the real audit block further down and contradicting
  // it. Placeholder text a reader cannot tell apart from data is worse than an
  // empty panel, so the entries now come from the same `metadata` blob the audit
  // block reads: created / updated / deleted, each with the actor and the time the
  // server actually stamped. Three of the two hundred and forty entities carry no
  // such blob; those get an empty state rather than something made up.
  const history = auditEntries(
    (row as Record<string, unknown>).metadata,
    row as Record<string, unknown>,
  )
    .map((e) => ({
      // One row per lifecycle stamp, so the label is a stable key.
      label: e.label,
      title: tr("record.stamp", { name: record.name, event: e.label.toLowerCase() }),
      // Stored as a user id; named where it is shown (`ActorName`).
      by: e.by ?? null,
      at: e.at,
    }))
    // Most recent first: "Recent history" is read from the top, and the audit
    // rows arrive in lifecycle order, which is the opposite.
    .sort((a, b) => Date.parse(b.at ?? "") - Date.parse(a.at ?? ""));

  // The record's in-place rows save through the same hook as a list cell: the value shows at once, the toast
  // offers Undo, and a refusal puts it back with the service's word on the field (`useFieldCommit`). One edit
  // can carry several fields — a cascade empties the levels below the one that changed — and the toast names
  // every one, because watching three rows change with no account of why is how a person stops trusting a
  // screen.
  const commitInline = (changes: Record<string, unknown>) => {
    setInlineErrors(undefined);
    void commitFields({ id: record.id, row: row as Record<string, unknown>, changes }).then(
      (out) => {
        if (out.ok) return;
        setInlineErrors(out.fieldErrors);
        // Said aloud only when no field carries it: a field's own error is shown on the field.
        if (!Object.keys(out.fieldErrors).some((f) => f in changes)) toast(out.message);
      },
    );
  };

  // The facts people look up first, under the name: the fields the resource
  // lists by default, read the way its list cells read them. What the header
  // says (the title, the line under it, the status) is not said again, and a
  // field Details edits in place stays there, where it changes.
  const values = row as Record<string, unknown>;
  const lifecycleField = live.descriptor.lifecycle?.field;
  const editable = editableFieldsOf(live.descriptor);
  const said = fieldsTheBandSays(live.plan, values);
  if (lifecycleField) said.add(lifecycleField);
  const factMetas = factFields(live.descriptor)
    .filter((m) => !said.has(m.name) && !editable.has(m.name) && !isBlank(values[m.name]))
    .slice(0, FACTS_SHOWN);
  const facts = factMetas.map((m) => ({
    label: fieldLabel(live.descriptor, m.name),
    value: defaultCell(
      m,
      values[m.name],
      values,
      live.descriptor.formats?.[m.name],
      live.descriptor,
    ),
  }));
  // Details lists what is left: nothing said above it again, no empty value nobody can fill in here.
  const saidAbove = new Set([...said, ...factMetas.map((m) => m.name)]);
  const detailFields = detailFieldsOf(live.descriptor, values, editable, saidAbove);
  const hasDetails = detailFields.length > 0;
  // A read-only fact Details already lists is not said again beside the record; one that can be edited there keeps
  // its link in the context, which is where it opens.
  const inDetails = new Set(detailFields.filter((name) => !editable.has(name)));
  const hasRoad = drawsRoad(live.descriptor);
  const hasMoves = availableActions(live.descriptor, values).length > 0;

  const copyId = () => {
    void navigator.clipboard
      ?.writeText(record.id)
      .then(() => toast(tr("common.copied")))
      .catch(() => toast(tr("record.link.failed")));
  };
  const copyLink = () => {
    // The link is copied, not just announced as copied.
    void navigator.clipboard
      ?.writeText(window.location.href)
      .then(() => toast(tr("record.link.copied")))
      .catch(() => toast(tr("record.link.failed")));
  };
  const deletable = !NEVER_DELETED.has(resourceId) && generic && may(live.descriptor, "delete");
  const confirmDelete = () =>
    openConfirm({
      title: tr("actions.record.deleteTitle", { name: record.name }),
      children: <Text fz={13.5}>{tr("actions.record.deleteBody")}</Text>,
      labels: { confirm: tr("common.delete"), cancel: tr("actions.record.keep") },
      confirmProps: { color: "red" },
      onConfirm: () =>
        remove.mutate(record.id, {
          onSuccess: () => {
            toast(tr("actions.record.deleted", { name: record.name }));
            go(paths.list(appId, resourceId));
          },
          onError: (e: Error) => toast(e.message || tr("actions.record.deleteFailed")),
        }),
    });
  const duplicate = () => {
    // Strip what the server owns; everything else is copied as it was fetched,
    // so the duplicate is a real record, not a sketch.
    const { id: _id, metadata: _metadata, ...body } = row;
    create.mutate(body, {
      onSuccess: () => toast(tr("actions.record.duplicated", { name: record.name })),
      onError: (e: Error) => toast(e.message || tr("actions.record.duplicateFailed")),
    });
  };

  if (cardsLayout) {
    const toList = () => go(paths.list(appId, resourceId));
    const appName = findApp(appId)?.name;
    return (
      <Box className="bb-record-wrap" data-record-layout="cards">
        <PageHeading
          backButton={<BackButton label={tr("form.backToList")} onClick={toList} />}
          breadcrumb={
            <Crumbs
              items={[
                ...(appName ? [{ label: appName }] : []),
                { label: resource.label, onClick: toList },
              ]}
            />
          }
          title={record.name}
          sub={sub || undefined}
          actions={
            <>
              <RecordActions
                descriptor={live.descriptor}
                row={values}
                identity={record ?? undefined}
              />
              {mayDuplicate ? (
                <Menu position="bottom-end" radius="lg" shadow="xl" withinPortal>
                  <Menu.Target>
                    <ActionIcon
                      variant="default"
                      size={36}
                      radius="var(--bb-r-sm)"
                      aria-label={tr("record.more")}
                    >
                      <IconDots size={18} />
                    </ActionIcon>
                  </Menu.Target>
                  <Menu.Dropdown>
                    <Menu.Item onClick={copyLink}>{tr("record.link.copy")}</Menu.Item>
                    <Menu.Item onClick={copyId}>{tr("record.copyId")}</Menu.Item>
                    <Menu.Item onClick={duplicate}>{tr("common.duplicate")}</Menu.Item>
                  </Menu.Dropdown>
                </Menu>
              ) : null}
              {deletable ? (
                <Button
                  variant="default"
                  leftSection={<IconTrash size={18} />}
                  onClick={confirmDelete}
                >
                  {tr("common.delete")}
                </Button>
              ) : null}
              {mayUpdate ? (
                <Button
                  leftSection={editingCards ? <IconCheck size={18} /> : <IconPencil size={18} />}
                  onClick={() => setEditingCards((on) => !on)}
                  data-editing={editingCards || undefined}
                >
                  {editingCards ? tr("common.done") : tr("common.edit")}
                </Button>
              ) : null}
            </>
          }
        />
        <Box className="bb-record-cards">
          <Stack gap={24} style={{ minWidth: 0 }}>
            <RecordRoad descriptor={live.descriptor} values={values} />
            {editingCards ? (
              <Text fz={13} c="var(--bb-muted)">
                {tr("record.details.editHint")}
              </Text>
            ) : null}
            <UploadSessionProvider host={uploads}>
              <CrudForm
                descriptor={live.descriptor}
                mode="edit"
                inline
                cards
                readOnly={!editingCards}
                changes={editingCards ? fieldChanges : undefined}
                nameOf={nameOf}
                initial={values}
                serverErrors={inlineErrors}
                onCommit={(_field, changes) => commitInline(changes)}
              />
            </UploadSessionProvider>
            <RecentChanges descriptor={live.descriptor} recordId={recordId} />
          </Stack>
          <Stack gap={24} style={{ minWidth: 0 }}>
            <SummaryCard
              collections={childTabs.map((c) => c.relation)}
              parentId={recordId}
              values={values}
            />
            <Box
              component="aside"
              aria-label={tr("record.context.label")}
              className={`bb-record-context ${rs.rail}`}
              ref={watchRail}
              data-empty={railEmpty || undefined}
              style={railEmpty ? { display: "none" } : undefined}
            >
              <PanelSheet.Provider value={true}>
                <RecordContext
                  descriptor={live.descriptor}
                  id={record.id}
                  values={values}
                  onOpenChild={(relation) => {
                    const app = appOfKey(relation.resource)?.id;
                    if (app)
                      go(
                        paths.list(app, relation.resource, [
                          { field: relation.fk, op: "eq", value: record.id },
                        ]),
                      );
                  }}
                  skip={hasRoad ? ["lifecycle"] : undefined}
                  inTabs={childTabs.map((c) => childKey(c.relation))}
                  inDetails={new Set(detailFields)}
                />
              </PanelSheet.Provider>
            </Box>
          </Stack>
        </Box>
      </Box>
    );
  }

  const tabList = (
    <Tabs.List ref={tabStrip}>
      {TABS.filter((t) => t !== "History" || showHistory).map((t) => (
        <Tabs.Tab key={t} value={t}>
          {tr(TAB_LABEL[t])}
        </Tabs.Tab>
      ))}
      {ownTabs.map((o) => (
        <Tabs.Tab key={o.key} value={o.key}>
          {tr(o.label as MessageKey)}
        </Tabs.Tab>
      ))}
      {barChildTabs.map((c) => (
        <Tabs.Tab key={c.key} value={c.key}>
          {c.label}
          <ChildCountBadge relation={c.relation} parentId={recordId} />
        </Tabs.Tab>
      ))}
      {/* Fifty-six entities carry a key into a user, so the bar shows the
      collections the record owns most directly and the rest answer to one
      menu. Picking one keeps it in the bar, so the reader can see which tab
      they are on. */}
      {restChildTabs.length ? (
        <Menu position="bottom-start" radius="lg" shadow="xl" withinPortal>
          <Menu.Target>
            <UnstyledButton className={rs.more}>
              {tr("record.tab.more")}
              <span className={rs.tabCount}>{restChildTabs.length}</span>
            </UnstyledButton>
          </Menu.Target>
          <Menu.Dropdown>
            <ScrollArea.Autosize mah={320} type="hover" scrollbarSize={6}>
              {restChildTabs.map((c) => (
                <Menu.Item
                  key={c.key}
                  onClick={() => {
                    setPickedChild(c.key);
                    setTab(c.key);
                  }}
                >
                  {c.label}
                </Menu.Item>
              ))}
            </ScrollArea.Autosize>
          </Menu.Dropdown>
        </Menu>
      ) : null}
    </Tabs.List>
  );

  return (
    <Box className="bb-record-wrap">
      <Tabs
        value={tab}
        onChange={(t) => setTab(t ?? "Overview")}
        classNames={{ list: rs.tabsList, tab: rs.tab }}
      >
        <ProfileBand
          compact
          // The record's own picture is the tile when its resource names one (a person's avatar draws their
          // initials); a thing with no picture gets no tile, never letters.
          mark={
            record.picture ? (
              <RecordPicture picture={record.picture} name={record.name} size={52} />
            ) : undefined
          }
          name={record.name}
          state={bandState(live.descriptor, values, record.status)}
          placement={sub || undefined}
          actions={
            <>
              {walk && walk.resource === live.descriptor.name && walk.ids.includes(record.id) ? (
                <WalkPager
                  at={walk.ids.indexOf(record.id)}
                  of={walk.ids.length}
                  label={walk.label}
                  onStep={(by) => {
                    const next = walk.ids[walk.ids.indexOf(record.id) + by];
                    if (next) go(paths.record(appId, resourceId, next));
                  }}
                />
              ) : null}
              {/* What the record itself offers in the state it is in: the
              module's verbs, never a generic write of its status. What waits
              for a later state is said on the road instead. */}
              <RecordActions
                descriptor={live.descriptor}
                row={values}
                identity={record ?? undefined}
              />
              <Tooltip label={tr("record.link.copy")} withArrow>
                <ActionIcon
                  variant="default"
                  size={36}
                  radius="md"
                  aria-label={tr("record.link.copy")}
                  onClick={copyLink}
                >
                  <IconLink size={16} />
                </ActionIcon>
              </Tooltip>
              <Menu position="bottom-end" radius="lg" shadow="xl" withinPortal>
                <Menu.Target>
                  <ActionIcon
                    variant="default"
                    size={36}
                    radius="md"
                    aria-label={tr("record.more")}
                  >
                    <IconDots size={16} />
                  </ActionIcon>
                </Menu.Target>
                <Menu.Dropdown>
                  {/* The full id, for a query, a ticket or a support thread: copied whole, never printed. */}
                  <Menu.Item onClick={copyId}>{tr("record.copyId")}</Menu.Item>
                  {mayDuplicate ? (
                    <Menu.Item onClick={duplicate}>{tr("common.duplicate")}</Menu.Item>
                  ) : null}
                  {/* A person is never deleted from here: a leaver is
                  offboarded, which keeps their history and closes their access. */}
                  {deletable ? (
                    <Menu.Item onClick={confirmDelete}>{tr("common.delete")}</Menu.Item>
                  ) : null}
                </Menu.Dropdown>
              </Menu>
            </>
          }
          facts={facts}
          foot={tabList}
        />

        <Box className="bb-record-panes" mt={14}>
          <RecordSiblings
            live={live}
            resource={resource}
            currentId={record.id}
            onOpen={(id) => go(paths.record(appId, resourceId, id))}
          />
          <Stack gap={14} style={{ minWidth: 0 }}>
            {/* A child collection — the rows of another entity that name this
            record. Derived from the schema, so every record screen has them. */}
            {openChild ? (
              <Panel p="6px 22px 18px">
                <Group justify="space-between" align="center" pt={16} pb={6}>
                  <Text fz={15} fw={600}>
                    {openChild.label}
                  </Text>
                  <Text fz={12.5} c="var(--bb-dim)">
                    {tr("record.child.filter", {
                      field: fieldLabel(live.descriptor, openChild.relation.fk.replace(/_id$/, "")),
                      name: record.name,
                    })}
                  </Text>
                </Group>
                <ChildRecordsPanel
                  key={openChild.key}
                  relation={openChild.relation}
                  label={openChild.label}
                  parentId={recordId}
                  parentName={record.name}
                />
              </Panel>
            ) : null}

            {/* A tab the resource draws itself: its own component reads and shows what it needs. */}
            {openOwn ? (
              <Panel p="6px 22px 18px">
                <Group justify="space-between" align="center" pt={16} pb={6}>
                  <Text fz={15} fw={600}>
                    {tr(openOwn.label as MessageKey)}
                  </Text>
                </Group>
                <openOwn.component key={openOwn.key} descriptor={live.descriptor} row={values} />
              </Panel>
            ) : null}

            {/* Where it goes from here, with what it waits on and the moves
            that open later — before the fields, because it is what a person
            opened the record to find out. */}
            {tab === "Overview" ? (
              <RecordRoad descriptor={live.descriptor} values={values} />
            ) : null}

            {/* The record's own fields, through the same component the create
            form uses: identical sections, identical order, and the input a
            field's type calls for the moment it is clicked. Not drawn when the
            record has nothing left to list. */}
            {tab === "Overview" && hasDetails ? (
              <Panel p="6px 22px 18px">
                <Group justify="space-between" align="center" pt={16} pb={6}>
                  <Text fz={15} fw={600}>
                    {tr("record.details.title")}
                  </Text>
                  <Text fz={12} c="var(--bb-dim)">
                    {changedFields
                      ? `${tr("record.details.changed", { count: changedFields })}${mayUpdate || hasMoves ? " · " : ""}`
                      : ""}
                    {mayUpdate
                      ? tr("record.details.editHint")
                      : hasMoves
                        ? tr("record.details.verbHint")
                        : ""}
                  </Text>
                </Group>

                <UploadSessionProvider host={uploads}>
                  <CrudForm
                    descriptor={live.descriptor}
                    mode="edit"
                    inline
                    compact
                    said={saidAbove}
                    changes={fieldChanges}
                    nameOf={nameOf}
                    initial={values}
                    serverErrors={inlineErrors}
                    onCommit={(_field, changes) => commitInline(changes)}
                  />
                </UploadSessionProvider>
              </Panel>
            ) : null}

            {/* What this browser changed here in the last hour, with the way back. */}
            {tab === "Overview" ? (
              <RecentChanges descriptor={live.descriptor} recordId={recordId} />
            ) : null}

            {/* What the server recorded about the record, under its own details. */}
            {tab === "Overview" && auditEntries(values.metadata, values).length ? (
              <Panel p="16px 22px">
                <Eyebrow mb={10}>{tr("record.audit")}</Eyebrow>
                <AuditRows metadata={values.metadata} record={values} />
              </Panel>
            ) : null}

            {tab === "History" && showHistory ? (
              <HistoryPanel
                trail={trail.data}
                history={history}
                nameOf={nameOf}
                resource={live.descriptor}
              />
            ) : null}
          </Stack>
          {/* The context beside the record, as one grey rail of sections
          rather than a stack of cards. */}
          <Box
            component="aside"
            aria-label={tr("record.context.label")}
            className={`bb-record-context ${rs.rail}`}
            ref={watchRail}
            data-empty={railEmpty || undefined}
            style={railEmpty ? { display: "none" } : undefined}
          >
            <PanelSheet.Provider value={true}>
              <RecordContext
                descriptor={live.descriptor}
                id={record.id}
                values={values}
                onOpenChild={openChildTab}
                skip={hasRoad ? ["lifecycle"] : undefined}
                // The tabs count what they hold; the related list is for the collections behind "More".
                inTabs={barChildTabs.map((c) => childKey(c.relation))}
                inDetails={inDetails}
              />
            </PanelSheet.Provider>
          </Box>
        </Box>
      </Tabs>
    </Box>
  );
}

/**
 * Where the record stands, for the band: a lifecycle state in the words the
 * road under it uses ("Waiting for approval"), else the status the record
 * plan reads.
 */
function bandState(d: AnyResourceDescriptor, values: Record<string, unknown>, status: string) {
  const state = lifecycleStateOf(d, values);
  const label = state
    ? valueWord(d, d.lifecycle?.field, state)
    : hasStatus(status)
      ? status
      : undefined;
  // The tone follows the stored lifecycle state; a record without one reads it off the word its plan shows.
  return label
    ? { label, color: TONE_VARS[toneOf(state || status || label, d.name)].fg }
    : undefined;
}

/** How many facts the band reads out under the name. */
const FACTS_SHOWN = 5;

/** The record's own short fields, the ones its list shows by default first. */
function factFields(d: AnyResourceDescriptor) {
  const listed = new Set<string>(d.listFields ?? []);
  const { own } = splitFields(d);
  const short = own.filter((m) => m.kind !== "text" && m.kind !== "json");
  // A resource that names its list columns gets those; one that names none
  // gets its first few short fields.
  return listed.size ? short.filter((m) => listed.has(m.name)) : short.slice(0, FACTS_SHOWN);
}

/** A collection's size beside its tab, once it is known. */
function ChildCountBadge({ relation, parentId }: { relation: ChildRelation; parentId: string }) {
  const total = useChildCount(relation, parentId).data?.total;
  return typeof total === "number" ? <span className={rs.tabCount}>{total}</span> : null;
}

/** One lifecycle stamp, for a record whose table keeps no audit trail. */
interface StampLine {
  label: string;
  title: string;
  by: string | null;
  at: string | undefined;
}

/**
 * The History tab: the audit trail when this table keeps one, which says who
 * changed which fields from what to what; otherwise the lifecycle stamps the
 * record itself carries.
 */
function HistoryPanel({
  trail,
  history,
  nameOf,
  resource,
}: {
  trail: ReturnType<typeof useRecordHistory>["data"];
  history: StampLine[];
  nameOf: (actor: string) => string;
  resource: AnyResourceDescriptor;
}) {
  const tr = useT();
  if (trail?.kind === "entries") {
    return (
      <Panel p="6px 22px 18px">
        <Text fz={15} fw={600} pt={16} pb={4}>
          {tr("record.history.title")}
        </Text>
        <RecordHistoryList entries={trail.entries} nameOf={nameOf} resource={resource} />
      </Panel>
    );
  }
  if (!history.length) {
    return (
      <Panel p={0}>
        <EmptyState
          title={tr("record.history.none.title")}
          body={tr("record.history.none.body")}
          hatch={{ w: 170, h: 84 }}
          py={60}
        />
      </Panel>
    );
  }
  return (
    <Panel p="6px 22px 18px">
      <Text fz={15} fw={600} pt={16} pb={4}>
        {tr("record.history.title")}
      </Text>
      {history.map((e, i) => (
        <ListRow key={e.label} first={i === 0} py={13}>
          <Group gap={14} align="flex-start" wrap="nowrap">
            <Box
              style={{
                width: 7,
                height: 7,
                borderRadius: 4,
                background: "var(--bb-faintest)",
                marginTop: 6,
                flex: "none",
              }}
            />
            <Box style={{ flex: 1, minWidth: 0 }}>
              <Text fz={13.5}>{e.title}</Text>
              {/* Nothing stands in for an actor the server did not record. */}
              {e.by ? (
                <Text fz={12} c="var(--bb-dim)">
                  <ActorName id={e.by} />
                </Text>
              ) : null}
            </Box>
            <RelativeTime
              at={e.at}
              fz={12}
              c="var(--bb-dim)"
              style={{ flex: "none", fontVariantNumeric: "tabular-nums" }}
            />
          </Group>
        </ListRow>
      ))}
    </Panel>
  );
}

/** Shown when the URL names a record this resource does not have. */
function MissingRecord({ appId, resourceId }: { appId: string; resourceId: string }) {
  const go = useGo();
  const tr = useT();
  return (
    <>
      <PageHeading title={tr("record.missing.title")} />
      <Panel>
        <EmptyState
          title={tr("record.missing.heading")}
          body={tr("record.missing.body")}
          actions={
            <Button h={36} onClick={() => go(paths.list(appId, resourceId))}>
              {tr("record.missing.back")}
            </Button>
          }
        />
      </Panel>
    </>
  );
}

/**
 * The `cards` layout's "Summary" beside the record: how many of each collection hang off it, each a link to that
 * list narrowed to this record, then when it was made and last changed, and by whom.
 */
export function SummaryCard({
  collections,
  parentId,
  values,
}: {
  collections: readonly ChildRelation[];
  parentId: string;
  values: Record<string, unknown>;
}) {
  const tr = useT();
  const stamps = auditEntries(values.metadata, values).filter((e) => e.label);
  const lastBy = [...stamps].reverse().find((e) => e.by)?.by;
  if (!collections.length && !stamps.length) return null;
  return (
    <section className="bb-detail-card" data-summary>
      <header className="bb-detail-card-head">
        <h2>{tr("record.summary.title")}</h2>
      </header>
      <div className="bb-summary-body">
        {collections.map((c) => (
          <SummaryCollection key={`${c.resource}:${c.fk}`} relation={c} parentId={parentId} />
        ))}
        {stamps.map((e) => (
          <div key={e.label} className="bb-summary-row">
            <span>{e.label}</span>
            <strong>{formatDate(e.at)}</strong>
          </div>
        ))}
        {lastBy ? (
          <div className="bb-summary-row">
            <span>{tr("record.summary.by")}</span>
            <strong>
              <ActorName id={lastBy} />
            </strong>
          </div>
        ) : null}
        {collections[0] ? <SummaryLink relation={collections[0]} parentId={parentId} /> : null}
      </div>
    </section>
  );
}

/**
 * One collection's count in the summary. Where the collection has a list in the menu, the row opens it, narrowed to
 * this record, as the link under the rows does for the first: a record with several collections reaches each.
 */
function SummaryCollection({ relation, parentId }: { relation: ChildRelation; parentId: string }) {
  const go = useGo();
  const total = useChildCount(relation, parentId).data?.total;
  const app = appOfKey(relation.resource)?.id;
  const content = (
    <>
      <span>{relation.label}</span>
      <strong>{typeof total === "number" ? total : "—"}</strong>
    </>
  );
  if (!app) return <div className="bb-summary-row">{content}</div>;
  return (
    <UnstyledButton
      className="bb-summary-row"
      data-opens={relation.resource}
      onClick={() =>
        go(paths.list(app, relation.resource, [{ field: relation.fk, op: "eq", value: parentId }]))
      }
    >
      {content}
    </UnstyledButton>
  );
}

/** The way to the first collection's list, narrowed to this record: "See 48 products". */
function SummaryLink({ relation, parentId }: { relation: ChildRelation; parentId: string }) {
  const tr = useT();
  const go = useGo();
  const total = useChildCount(relation, parentId).data?.total;
  const app = appOfKey(relation.resource)?.id;
  if (!app) return null;
  return (
    <UnstyledButton
      className="bb-summary-link"
      onClick={() =>
        go(paths.list(app, relation.resource, [{ field: relation.fk, op: "eq", value: parentId }]))
      }
    >
      {tr("record.summary.see", {
        count: typeof total === "number" ? total : "",
        plural: midSentence(resourceLabels(relation.resource).plural),
      })}
      <IconArrowRight size={16} />
    </UnstyledButton>
  );
}
