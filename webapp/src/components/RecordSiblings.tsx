import { Box, Group, Loader, Stack, Text, TextInput, UnstyledButton } from "@mantine/core";
import { useDebouncedValue } from "@mantine/hooks";
import { IconSearch } from "@tabler/icons-react";
import { useState } from "react";
import { treeParentOf } from "@/crud/tree";
import { type LiveResource, useLiveList } from "@/data/live";
import type { ResourceDef } from "@/data/types";
import { useT } from "@/lib/i18n";
import { midSentence } from "@/lib/words";
import { hasStatus, Panel, StatusPill } from "./primitives";
import { TreeList, useTreeRows } from "./TreeList";

/** Rows the pane reads. It is a way to step between records, not the list. */
const PAGE_SIZE = 30;
/** Same wait as the list screen's search box. */
const SEARCH_DEBOUNCE_MS = 300;

/**
 * The records beside the one in view, so the next one is a click away rather
 * than a trip back to the list. The first page of the resource, searchable,
 * with the record in view marked; the whole list, with its filters and views,
 * stays on the list screen.
 */
export function RecordSiblings({
  live,
  resource,
  currentId,
  onOpen,
}: {
  live: LiveResource;
  resource: ResourceDef;
  currentId: string;
  onOpen: (id: string) => void;
}) {
  const tr = useT();
  const [query, setQuery] = useState("");
  const [search] = useDebouncedValue(query.trim(), SEARCH_DEBOUNCE_MS);
  const list = useLiveList(live, { page: 1, pageSize: PAGE_SIZE, search: search || undefined });
  // A tree-shaped resource (a department under its parent) is shown as its
  // tree, the record in view opened to; a search reads as a flat list of matches.
  const tree = treeParentOf(live.descriptor);

  return (
    <Box component="nav" aria-label={resource.plural} className="bb-record-siblings">
      <Panel p="14px 10px 10px">
        <Stack gap={8}>
          <Group justify="space-between" px={6}>
            <Text fz={14} fw={600} c="var(--bb-ink)">
              {resource.label}
            </Text>
            {list.total ? (
              <Text fz={11.5} c="var(--bb-dim)" style={{ fontVariantNumeric: "tabular-nums" }}>
                {list.total}
              </Text>
            ) : null}
          </Group>
          {live.descriptor.search === false ? null : (
            <TextInput
              id="record-siblings-search"
              aria-label={tr("record.siblings.search", { plural: midSentence(resource.plural) })}
              placeholder={
                resource.search ??
                tr("list.search.placeholder", { plural: midSentence(resource.plural) })
              }
              leftSection={<IconSearch size={14} />}
              value={query}
              onChange={(e) => setQuery(e.currentTarget.value)}
              px={4}
            />
          )}
          {tree && !search ? (
            <SiblingTree live={live} parentField={tree} currentId={currentId} onOpen={onOpen} />
          ) : list.isLoading ? (
            <Group justify="center" py={16}>
              <Loader size="xs" />
            </Group>
          ) : list.rows.length === 0 ? (
            <Text fz={12.5} c="var(--bb-dim)" px={6} py={8}>
              {tr("record.siblings.none", { plural: midSentence(resource.plural) })}
            </Text>
          ) : (
            <Stack gap={2}>
              {list.rows.map((r) => {
                const on = r.id === currentId;
                return (
                  <UnstyledButton
                    key={r.id}
                    onClick={() => onOpen(r.id)}
                    aria-current={on ? "page" : undefined}
                    className={on ? undefined : "bb-hover-row"}
                    style={{
                      display: "grid",
                      gridTemplateColumns: "minmax(0, 1fr) auto",
                      gap: "1px 8px",
                      padding: "9px 10px",
                      borderRadius: 10,
                      background: on ? "var(--bb-surface-sunken)" : undefined,
                    }}
                  >
                    <Text fz={13} fw={600} c="var(--bb-ink)" truncate>
                      {r.name}
                    </Text>
                    {hasStatus(r.status) ? <StatusPill status={r.status} /> : <span />}
                    <Text fz={12} c="var(--bb-dim)" truncate style={{ gridColumn: "1 / -1" }}>
                      {r.sub}
                    </Text>
                  </UnstyledButton>
                );
              })}
            </Stack>
          )}
        </Stack>
      </Panel>
    </Box>
  );
}

/** The whole tree beside the record, its branch opened to it. */
function SiblingTree({
  live,
  parentField,
  currentId,
  onOpen,
}: {
  live: LiveResource;
  parentField: string;
  currentId: string;
  onOpen: (id: string) => void;
}) {
  const t = useTreeRows(live.descriptor, parentField);
  return (
    <TreeList
      nodes={t.nodes}
      rows={t.rows}
      parentOf={t.parentOf}
      currentId={currentId}
      onOpen={onOpen}
      isLoading={t.isLoading}
      capped={t.capped}
      dense
    />
  );
}
