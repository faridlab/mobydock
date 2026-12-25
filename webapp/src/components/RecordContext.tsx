import { Box, Group, Stack, Text, UnstyledButton } from "@mantine/core";
import { Fragment, type ReactNode, useMemo } from "react";
import { ActorName } from "@/components/ActorName";
import { useChildCount } from "@/components/ChildRecords";
import { ReferenceValue } from "@/components/form/molecules/ReferenceValue";
import { historyHeadline } from "@/components/RecordHistory";
import { RelativeTime } from "@/components/RelativeTime";
import { type ChildRelation, relatedCollectionsOf } from "@/crud/childRelations";
import { fieldLabel, valueWord } from "@/crud/fieldLabels";
import { useRecordHistory } from "@/crud/history";
import { useResourceItem, useResourceList } from "@/crud/hooks";
import { deriveFields, HIDDEN_BY_DEFAULT, valueWords } from "@/crud/introspect";
import { isRawField } from "@/crud/rawFields";
import { drawsRoad } from "@/crud/recordActions";
import { getResource } from "@/crud/registry";
import { relationTargetOf, resolveRelation } from "@/crud/relations";
import { pathTo, treeParentOf } from "@/crud/tree";
import type { AnyResourceDescriptor, FieldMeta } from "@/crud/types";
import { formatRelative } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { appOfKey } from "@/menu";
import { paths, useGo } from "@/paths";
import { Eyebrow, InlineLink, Panel, StatusPill } from "./primitives";
import { useTreeRows } from "./TreeList";

/** A collection's identity among a record's related ones: the resource holding it and the key it points back by. */
export function childKey(relation: ChildRelation): string {
  return `${relation.resource}:${relation.fk}`;
}

/** Who acted and which scope a row is filed under: stamps, not references a
 *  reader follows. The same rule `childRelations.ts` applies to tabs. */
const ATTRIBUTION = /(_by|^org_unit_id$|^company_id$)$/;
/** The key a record carries to the approval that decides it. */
const APPROVAL_KEY = "approval_request_id";
/** How many collections hanging off a record the context counts. */
const CHILDREN_SHOWN = 6;

export interface FieldSplit {
  /** The record's own values, list columns first. */
  own: FieldMeta[];
  /** Its references, each with the resource it points at. */
  refs: { meta: FieldMeta; resource: string }[];
}

/**
 * A descriptor's fields, split into its own values and its references. A field the resource hides
 * (`fields: [{ field, hidden: true }]`) is in neither, as on the record screen.
 */
export function splitFields(d: AnyResourceDescriptor): FieldSplit {
  const metas = deriveFields(d.schema.entity ?? d.schema.update);
  const names = metas.map((m) => m.name);
  const hidden = new Set((d.fields ?? []).filter((f) => f.hidden).map((f) => f.field));
  const listed = new Set<string>(d.listFields ?? []);
  const rank = (m: FieldMeta) => (listed.has(m.name) ? 0 : 1);
  const own: FieldMeta[] = [];
  const refs: FieldSplit["refs"] = [];
  for (const m of metas) {
    if (HIDDEN_BY_DEFAULT.has(m.name) || hidden.has(m.name)) continue;
    const rel = resolveRelation(d, m);
    if (rel) {
      if (!ATTRIBUTION.test(m.name) && m.name !== APPROVAL_KEY)
        refs.push({ meta: m, resource: rel.resource });
      continue;
    }
    // A key the resolver cannot place still names the approval; it is shown as
    // the chain below, never as a value.
    if (m.kind === "json" || m.name === APPROVAL_KEY) continue;
    // A key that names no record, a version counter or a morph type is plumbing, not a value to read.
    if (isRawField(d, m.name, names)) continue;
    own.push(m);
  }
  own.sort((a, b) => rank(a) - rank(b));
  return { own, refs };
}

const present = (v: unknown): v is string => typeof v === "string" && v !== "";

/** The sections a record gets when its resource names none. */
const DEFAULT_CONTEXT = ["approval", "refs", "children", "history"] as const;

/**
 * What surrounds a record, read in the pane beside it.
 *
 * The resource names its sections, in order (`descriptor.context`); one that
 * names none gets the generic set, derived from the schema the same way for
 * every entity: the approval deciding it when it carries one, what it points
 * at resolved to names, the collections that point back at it (`related`, when
 * authored) with their sizes, and the last changes the server recorded. A
 * token the engine does not know is looked up in the resource's own
 * `contextSections`. Nothing here edits, and nothing decides: an approval is
 * decided where approvals are, and the link says so.
 */
export function RecordContext({
  descriptor,
  id,
  values,
  onOpenChild,
  skip,
  inTabs,
  inDetails,
}: {
  descriptor: AnyResourceDescriptor;
  id: string;
  /** Sections the screen draws itself (the record screen's road is its lifecycle). */
  skip?: readonly string[];
  /** The record as the API returned it. */
  values: Record<string, unknown>;
  /** Opens one of the collections; absent leaves the counts as plain rows. */
  onOpenChild?: (relation: ChildRelation) => void;
  /**
   * The collections the screen already counts on its own tabs, as `childKey(relation)`. Each count is said in
   * one place: these are left out of the related list, which keeps the ones that have no tab of their own.
   */
  inTabs?: readonly string[];
  /** Fields the screen's Details card already shows, so the "linked to" list does not say them twice. */
  inDetails?: ReadonlySet<string>;
}) {
  const tr = useT();
  const { refs } = useMemo(() => splitFields(descriptor), [descriptor]);
  const related = useMemo(() => relatedCollectionsOf(descriptor), [descriptor]);
  const children = related
    .filter(({ relation }) => !inTabs?.includes(childKey(relation)))
    .slice(0, CHILDREN_SHOWN);
  const pointed = refs.filter((r) => present(values[r.meta.name]) && !inDetails?.has(r.meta.name));
  const approvalId = values[APPROVAL_KEY];
  const tree = treeParentOf(descriptor);
  // A tree-shaped record says where it sits, after its approval and before the rest.
  const tokens = (
    descriptor.context ??
    (tree ? ["approval", "tree", "refs", "children", "history"] : DEFAULT_CONTEXT)
  ).filter((t) => !skip?.includes(t) && !(t === "history" && descriptor.history === false));

  const section = (token: string) => {
    switch (token) {
      case "approval":
        return present(approvalId) ? <ApprovalChain requestId={approvalId} /> : null;
      case "lifecycle":
        return <LifecycleSteps descriptor={descriptor} values={values} />;
      case "tree":
        return tree ? <TreePath descriptor={descriptor} parentField={tree} id={id} /> : null;
      case "refs":
        return pointed.length > 0 ? (
          <Panel p={18}>
            <Eyebrow mb={8}>{tr("record.context.linkedTo")}</Eyebrow>
            <Stack gap={0}>
              {pointed.map((r) => (
                <ContextRow key={r.meta.name} label={fieldLabel(descriptor, r.meta.name)}>
                  <ReferenceValue resource={r.resource} id={values[r.meta.name] as string} />
                </ContextRow>
              ))}
            </Stack>
          </Panel>
        ) : null;
      case "children":
        return children.length > 0 ? (
          <Panel p={18}>
            <Eyebrow mb={4}>{tr("record.context.related")}</Eyebrow>
            <Stack gap={0}>
              {children.map(({ relation, label }) => (
                <ChildCount
                  key={`${relation.resource}:${relation.fk}`}
                  relation={relation}
                  label={label}
                  parentId={id}
                  onOpen={onOpenChild ? () => onOpenChild(relation) : undefined}
                />
              ))}
            </Stack>
          </Panel>
        ) : null;
      case "history":
        return <RecentAudit descriptor={descriptor} id={id} />;
      default: {
        const Own = descriptor.contextSections?.[token];
        return Own ? <Own descriptor={descriptor} row={values} /> : null;
      }
    }
  };

  return (
    <>
      {tokens.map((t) => (
        <Fragment key={t}>{section(t)}</Fragment>
      ))}
    </>
  );
}

/**
 * Where a record stands in its lifecycle (`descriptor.lifecycle`), for states
 * that are a sequence (`lifecycle.sequence`): the states in order, the ones behind it marked, the one it is in ringed. A terminal
 * state off the main line (refused, cancelled) is said as where it ended.
 */
function LifecycleSteps({
  descriptor,
  values,
}: {
  descriptor: AnyResourceDescriptor;
  values: Record<string, unknown>;
}) {
  const tr = useT();
  const lc = descriptor.lifecycle;
  // States that are only conditions (active, suspended) are no steps to walk: the status pill says them.
  if (!lc?.states?.length || !drawsRoad(descriptor)) return null;
  const current = typeof values[lc.field] === "string" ? (values[lc.field] as string) : undefined;
  const terminal = new Set(lc.terminal ?? []);
  // The main line is the states that are not terminal side-exits, plus the
  // current one when the record ended on a side-exit.
  const line = lc.states.filter((st) => !terminal.has(st) || st === current);
  const at = current ? line.indexOf(current) : -1;
  return (
    <Panel p={18}>
      <Eyebrow mb={8}>{tr("record.context.lifecycle")}</Eyebrow>
      <Stack gap={6}>
        {line.map((st, i) => {
          const done = at >= 0 && i < at;
          const now = i === at;
          return (
            <Group key={st} gap={10} wrap="nowrap">
              <Box
                aria-hidden
                style={{
                  width: 12,
                  height: 12,
                  borderRadius: 6,
                  flex: "none",
                  background: done ? "var(--bb-good)" : "var(--bb-surface)",
                  border: `2px solid ${done ? "var(--bb-good)" : now ? "var(--bb-accent)" : "var(--bb-border-strong)"}`,
                  boxShadow: now ? "0 0 0 3px var(--bb-accent-wash)" : undefined,
                }}
              />
              <Text
                fz={13}
                fw={now ? 600 : 400}
                c={now ? "var(--bb-ink)" : done ? "var(--bb-text)" : "var(--bb-dim)"}
              >
                {lc.field ? valueWord(descriptor, lc.field, st) : valueWords(st)}
              </Text>
            </Group>
          );
        })}
      </Stack>
    </Panel>
  );
}

/** One collection pointing back at the record, with its size. */
function ChildCount({
  relation,
  label,
  parentId,
  onOpen,
}: {
  relation: ChildRelation;
  label: string;
  parentId: string;
  onOpen?: () => void;
}) {
  const query = useChildCount(relation, parentId);
  const total = query.data?.total;
  const body = (
    <>
      <Text fz={13} c="var(--bb-text)" style={{ flex: 1, minWidth: 0 }} truncate>
        {label}
      </Text>
      <Text fz={13} fw={600} c="var(--bb-ink)" style={{ fontVariantNumeric: "tabular-nums" }}>
        {query.isLoading ? "…" : (total ?? "—")}
      </Text>
    </>
  );
  const style = { display: "flex", alignItems: "center", gap: 10, padding: "8px 4px" };
  if (!onOpen) return <Box style={style}>{body}</Box>;
  return (
    <UnstyledButton onClick={onOpen} className="bb-hover-row" style={{ ...style, borderRadius: 8 }}>
      {body}
    </UnstyledButton>
  );
}

/**
 * The approval deciding this record: the request's state and each step in the
 * chain, with who holds it and what they said. Read from the approvals module
 * itself, so it is the chain the service is running rather than a picture of
 * one. Deciding a step is the Approvals inbox's job, where the service checks
 * who may decide it; this links there while a step is still open.
 */
function ApprovalChain({ requestId }: { requestId: string }) {
  const go = useGo();
  const tr = useT();
  const requestD = getResource("approval-request");
  const stepD = getResource("approval-step");
  const request = useResourceItem(requestD, requestId);
  const filters = useMemo(() => [{ field: "request_id", op: "eq", value: requestId }], [requestId]);
  const steps = useResourceList(stepD ?? (requestD as AnyResourceDescriptor), {
    page: 1,
    pageSize: 20,
    filters,
    sort: [{ field: "step_no", dir: "asc" }],
    allFields: true,
  });
  if (!requestD || !stepD) return null;
  const req = (request.data ?? null) as Record<string, unknown> | null;
  const rows = (steps.data?.data ?? []) as Record<string, unknown>[];
  const assignee = relationTargetOf(stepD, "assigned_to") ?? "employee";
  const open = req?.status === "pending";

  return (
    <Panel p={18}>
      <Group justify="space-between" mb={8}>
        <Eyebrow>{tr("record.context.approval")}</Eyebrow>
        {typeof req?.status === "string" ? <StatusPill status={valueWords(req.status)} /> : null}
      </Group>
      {request.isError ? (
        <Text fz={12.5} c="var(--bb-dim)">
          {tr("record.context.approvalUnreadable")}
        </Text>
      ) : rows.length === 0 ? (
        <Text fz={12.5} c="var(--bb-dim)">
          {steps.isLoading ? tr("record.context.readingChain") : tr("record.context.noSteps")}
        </Text>
      ) : (
        <Stack gap={0}>
          {rows.map((s) => (
            <Box
              key={String(s.id)}
              py={8}
              style={{ borderTop: "1px solid var(--bb-rule)", display: "grid", gap: 2 }}
            >
              <Group justify="space-between" wrap="nowrap" gap={8}>
                <Text fz={12} c="var(--bb-dim)">
                  {tr("record.context.step", { step: String(s.step_no ?? "") })}
                </Text>
                {typeof s.status === "string" ? <StatusPill status={valueWords(s.status)} /> : null}
              </Group>
              <Box fz={13} c="var(--bb-ink)" style={{ minWidth: 0 }}>
                {present(s.assigned_to) ? (
                  <ReferenceValue variant="inline" resource={assignee} id={s.assigned_to} />
                ) : (
                  tr("record.context.unassigned")
                )}
              </Box>
              {present(s.acted_at) ? (
                <Text fz={11.5} c="var(--bb-dim)">
                  {tr("record.context.decided", { when: formatRelative(s.acted_at) })}
                </Text>
              ) : null}
              {present(s.comment) ? (
                <Text fz={12.5} c="var(--bb-text)" style={{ overflowWrap: "anywhere" }}>
                  {s.comment}
                </Text>
              ) : null}
            </Box>
          ))}
        </Stack>
      )}
      {open ? (
        <Box mt={10}>
          <InlineLink onClick={() => go(paths.decisions)}>{tr("record.context.decide")}</InlineLink>
        </Box>
      ) : null}
    </Panel>
  );
}

/** The last few changes the server recorded, when the table keeps a trail. */
function RecentAudit({ descriptor, id }: { descriptor: AnyResourceDescriptor; id: string }) {
  const tr = useT();
  const trail = useRecordHistory(descriptor, id);
  const entries = trail.data?.kind === "entries" ? trail.data.entries.slice(0, 3) : [];
  if (entries.length === 0) return null;
  return (
    <Panel p={18}>
      <Eyebrow mb={8}>{tr("record.recent.title")}</Eyebrow>
      <Stack gap={8}>
        {entries.map((e) => (
          <Box key={`${e.at}:${e.action}`}>
            <Text fz={12.5} c="var(--bb-ink)">
              {historyHeadline(e, descriptor)}
            </Text>
            <Text fz={11.5} c="var(--bb-dim)">
              {e.actor ? (
                <>
                  <ActorName id={e.actor} />
                  {" · "}
                </>
              ) : (
                ""
              )}
              <RelativeTime at={e.at} />
            </Text>
          </Box>
        ))}
      </Stack>
    </Panel>
  );
}

/** A label and a value, one per row. */
export function ContextRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Box
      style={{
        display: "grid",
        gridTemplateColumns: "112px minmax(0, 1fr)",
        gap: 10,
        padding: "7px 0",
        borderTop: "1px solid var(--bb-rule)",
        fontSize: 13,
      }}
    >
      <Text fz={12.5} c="var(--bb-dim)">
        {label}
      </Text>
      <Box style={{ minWidth: 0, overflowWrap: "anywhere", color: "var(--bb-ink)" }}>
        {children}
      </Box>
    </Box>
  );
}

/**
 * Where a record sits in its tree: each level from the root down to it, the
 * levels above it links to their own records.
 */
function TreePath({
  descriptor,
  parentField,
  id,
}: {
  descriptor: AnyResourceDescriptor;
  parentField: string;
  id: string;
}) {
  const go = useGo();
  const tr = useT();
  const t = useTreeRows(descriptor, parentField);
  const path = pathTo(t.rows, t.parentOf, id);
  const app = appOfKey(descriptor.name);
  if (t.isLoading || path.length === 0) return null;
  const byId = new Map(t.rows.map((r) => [r.id, r]));
  const under = t.nodes.find((n) => n.id === id)?.children ?? 0;
  return (
    <Panel p={18}>
      <Eyebrow mb={8}>{tr("record.context.tree")}</Eyebrow>
      <Stack gap={4}>
        {path.map((pid, i) => {
          const r = byId.get(pid);
          const here = pid === id;
          return (
            <Group key={pid} gap={8} wrap="nowrap" style={{ paddingLeft: i * 14 }}>
              <Box
                aria-hidden
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: 2,
                  flex: "none",
                  border: "2px solid var(--bb-border-strong)",
                  background: here ? "var(--bb-ink)" : undefined,
                  borderColor: here ? "var(--bb-ink)" : undefined,
                }}
              />
              {here || !app ? (
                <Text fz={13} fw={here ? 600 : 400} c="var(--bb-ink)" truncate>
                  {r?.name ?? pid}
                </Text>
              ) : (
                <InlineLink onClick={() => go(paths.record(app.id, descriptor.name, pid))}>
                  {r?.name ?? pid}
                </InlineLink>
              )}
            </Group>
          );
        })}
      </Stack>
      <Text fz={12} c="var(--bb-dim)" mt={8}>
        {under === 0
          ? tr("record.context.nothingUnder")
          : tr("record.context.under", { count: under })}
      </Text>
    </Panel>
  );
}
