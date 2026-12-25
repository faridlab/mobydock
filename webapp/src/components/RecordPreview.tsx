import { ActionIcon, Box, CopyButton, Group, Kbd, Stack, Text, Tooltip } from "@mantine/core";
import {
  IconArrowsMaximize,
  IconCheck,
  IconChevronDown,
  IconChevronUp,
  IconLink,
  IconX,
} from "@tabler/icons-react";
import { type ToOptions, useRouter } from "@tanstack/react-router";
import { useEffect, useMemo, useRef } from "react";
import { MarkdownView } from "@/components/markdown/MarkdownView";
import { SkeletonLines } from "@/components/SkeletonLines";
import { defaultCell } from "@/crud/columns";
import { fieldLabel } from "@/crud/fieldLabels";
import { isMarkdownField } from "@/crud/inputTokens";
import { resourceLabels } from "@/crud/labels";
import { useRecordWalk } from "@/crud/recordWalk";
import type { AnyResourceDescriptor } from "@/crud/types";
import { fieldsTheBandSays, planFields, useLiveRecord } from "@/data/live";
import { formatRelative } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { useTouch } from "@/lib/touch";
import { useEscapeKey } from "@/lib/useEscapeKey";
import { appOfKey } from "@/menu";
import { paths, useGo } from "@/paths";
import { hasStatus, PanelSheet, StatusPill } from "./primitives";
import { breakable } from "./profile/ProfileBand";
import { RecordActions } from "./RecordActions";
import { ContextRow, RecordContext, splitFields } from "./RecordContext";
import { RecordPicture } from "./RecordPicture";
import ps from "./recordPreview.module.css";
import { toneOf } from "./theme/tone";

/** How many of the record's own fields the sheet reads out before its sections. */
const FIELDS_SHOWN = 8;

/**
 * A record read beside a list, as one sheet: a toolbar (its id, open it in
 * full, copy its link, close), its title and state, its own fields, the
 * actions it offers in that state, then the same context the record screen
 * keeps (`RecordContext`), each section ruled off the last. J and K step to the
 * next and previous row of the list it was opened from; Esc closes it.
 * Nothing is edited here; the record screen is one click away for that.
 */
export function RecordPreview({
  descriptor: d,
  id,
  onOpen,
  onClose,
  onNext,
  onPrev,
  among,
  amongLabel,
  onTitle,
  chrome = "panel",
}: {
  descriptor: AnyResourceDescriptor;
  id: string;
  /** The ids of the list page this was opened from, in its order, and that
   *  list's name: opened in full, the record screen steps through them. */
  among?: readonly string[];
  amongLabel?: string;
  /** Opens the record screen; absent, the route is found through the menu, and
   *  a resource with no screen of its own offers none. */
  onOpen?: () => void;
  onClose: () => void;
  /** The next and previous row of the list, when there is one. */
  onNext?: () => void;
  onPrev?: () => void;
  /** Told the record's name once it is read, for a tab that names it. */
  onTitle?: (title: string) => void;
  /**
   * `panel` (the default): the record panel's sheet, with its toolbar and key hints. `drawer`: the drawer look
   * (`setPanelLook`): a header naming the record with its status, header moves and a close button; the record's
   * sections; a footer of moves.
   */
  chrome?: "panel" | "drawer";
}) {
  const go = useGo();
  const tr = useT();
  const router = useRouter();
  // The panel's footer names keys; a touch screen has none to press.
  const touch = useTouch();
  const plan = useMemo(() => planFields(d), [d]);
  const { row, record, isLoading, error } = useLiveRecord({ descriptor: d, plan }, id);
  const { own } = useMemo(() => splitFields(d), [d]);
  const values = (row ?? {}) as Record<string, unknown>;
  const noun = resourceLabels(d).singular;
  const said = useMemo(() => {
    const out = fieldsTheBandSays(plan, values);
    if (d.lifecycle?.field) out.add(d.lifecycle.field);
    return out;
  }, [plan, values, d.lifecycle?.field]);
  const app = appOfKey(d.name);
  const href = app ? paths.record(app.id, d.name, id) : undefined;
  const setWalk = useRecordWalk((st) => st.setWalk);
  const goFull = onOpen ?? (href ? () => go(href) : undefined);
  // The address to share, with the app's base path (`/admin/…` where the app is served under one).
  const link = href
    ? `${window.location.origin}${router.history.createHref(router.buildLocation({ to: href as ToOptions["to"] }).href)}`
    : undefined;
  const open = goFull
    ? () => {
        setWalk(
          among?.includes(id)
            ? { resource: d.name, ids: among, label: amongLabel ?? resourceLabels(d).plural }
            : null,
        );
        goFull();
      }
    : undefined;

  useEffect(() => {
    if (record?.name) onTitle?.(record.name);
  }, [record?.name, onTitle]);

  useEscapeKey(onClose, true);
  useStepKeys(onNext, onPrev);

  const meta = (values.metadata ?? {}) as Record<string, unknown>;
  const created = typeof meta.created_at === "string" ? meta.created_at : undefined;
  const updated = typeof meta.updated_at === "string" ? meta.updated_at : undefined;
  const stamps = [
    created && tr("record.preview.created", { when: formatRelative(created) }),
    updated && tr("record.preview.updated", { when: formatRelative(updated) }),
  ]
    .filter(Boolean)
    .join(" · ");

  if (chrome === "drawer") {
    const byline = (() => {
      try {
        return d.identity?.byline?.(values) ?? record?.sub;
      } catch {
        return record?.sub;
      }
    })();
    const statusValue = values[plan.status ?? ""];
    return (
      <Box className={ps.drawer}>
        <header className={ps.drawerHead}>
          <div className={ps.drawerTitles}>
            <Text className={ps.drawerEyebrow}>
              {tr("record.preview.eyebrow", { noun: noun.toLowerCase() })}
            </Text>
            <Text component="h2" className={ps.drawerTitle}>
              {breakable(record?.name ?? noun)}
            </Text>
            {byline ? <Text className={ps.drawerByline}>{byline}</Text> : null}
          </div>
          <Group gap={8} wrap="nowrap" className={ps.drawerTools}>
            {record && hasStatus(record.status) ? (
              <StatusPill
                status={record.status}
                tone={toneOf(typeof statusValue === "string" ? statusValue : record.status, d.name)}
              />
            ) : null}
            {row ? (
              <RecordActions
                descriptor={d}
                row={values}
                identity={record ?? undefined}
                slot="header"
              />
            ) : null}
            <ActionIcon
              variant="default"
              size={36}
              radius={8}
              aria-label={tr("record.preview.close")}
              onClick={onClose}
            >
              <IconX size={20} stroke={1.6} />
            </ActionIcon>
          </Group>
        </header>
        <Box className={ps.drawerBody}>
          {isLoading ? (
            <SkeletonLines lines={6} label={tr("record.loading", { noun: noun.toLowerCase() })} />
          ) : error || !row ? (
            <Text fz={13} c="var(--bb-dim)" p={20}>
              {tr("record.preview.unreadable")}
            </Text>
          ) : (
            <PanelSheet.Provider value={true}>
              <RecordContext descriptor={d} id={id} values={values} onOpenChild={open} />
            </PanelSheet.Provider>
          )}
        </Box>
        {row ? (
          <footer className={ps.drawerFoot}>
            <RecordActions
              descriptor={d}
              row={values}
              identity={record ?? undefined}
              slot="footer"
            />
          </footer>
        ) : null}
      </Box>
    );
  }

  return (
    <Box style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0 }}>
      {/* Toolbar */}
      <Group
        gap={6}
        wrap="nowrap"
        px={14}
        py={10}
        style={{ borderBottom: "1px solid var(--bb-rule)", flex: "none" }}
      >
        <Text fz={12.5} c="var(--bb-dim)" truncate style={{ flex: 1 }}>
          {noun}
        </Text>
        {onPrev || onNext ? (
          <>
            <Tooltip label={tr("record.preview.prevTip")} openDelay={300}>
              <ActionIcon
                variant="subtle"
                color="gray"
                aria-label={tr("record.preview.prev")}
                disabled={!onPrev}
                onClick={onPrev}
              >
                <IconChevronUp size={16} />
              </ActionIcon>
            </Tooltip>
            <Tooltip label={tr("record.preview.nextTip")} openDelay={300}>
              <ActionIcon
                variant="subtle"
                color="gray"
                aria-label={tr("record.preview.next")}
                disabled={!onNext}
                onClick={onNext}
              >
                <IconChevronDown size={16} />
              </ActionIcon>
            </Tooltip>
          </>
        ) : null}
        {open ? (
          <Tooltip label={tr("record.preview.open")} openDelay={300}>
            <ActionIcon
              variant="subtle"
              color="gray"
              aria-label={tr("record.preview.open")}
              onClick={open}
            >
              <IconArrowsMaximize size={16} />
            </ActionIcon>
          </Tooltip>
        ) : null}
        {href ? (
          <CopyButton value={link ?? ""} timeout={1500}>
            {({ copied, copy }) => (
              <Tooltip
                label={copied ? tr("record.link.copied") : tr("record.link.copy")}
                openDelay={300}
              >
                <ActionIcon
                  variant="subtle"
                  color="gray"
                  aria-label={tr("record.link.copy")}
                  onClick={copy}
                >
                  {copied ? <IconCheck size={16} /> : <IconLink size={16} />}
                </ActionIcon>
              </Tooltip>
            )}
          </CopyButton>
        ) : null}
        <Tooltip label={tr("record.preview.closeTip")} openDelay={300}>
          <ActionIcon
            variant="subtle"
            color="gray"
            aria-label={tr("record.preview.close")}
            onClick={onClose}
          >
            <IconX size={16} />
          </ActionIcon>
        </Tooltip>
      </Group>

      {/* The sheet */}
      <Box style={{ flex: 1, minHeight: 0, overflowY: "auto" }}>
        {isLoading ? (
          <SkeletonLines lines={6} label={tr("record.loading", { noun: noun.toLowerCase() })} />
        ) : error || !row ? (
          <Text fz={13} c="var(--bb-dim)" p={20}>
            {tr("record.preview.unreadable")}
          </Text>
        ) : (
          <>
            <Stack gap={10} px={20} pt={18} pb={16}>
              <Group gap={12} wrap="nowrap" align="flex-start">
                {record?.picture ? (
                  <RecordPicture picture={record.picture} name={record.name} size={48} />
                ) : null}
                <Text
                  fz={19}
                  fw={600}
                  c="var(--bb-ink)"
                  style={{
                    flex: 1,
                    minWidth: 0,
                    letterSpacing: "-0.015em",
                    lineHeight: 1.25,
                    overflowWrap: "break-word",
                  }}
                >
                  {breakable(record?.name ?? noun)}
                </Text>
              </Group>
              {record?.sub ? (
                <Text fz={12.5} c="var(--bb-dim)" mt={-6}>
                  {record.sub}
                </Text>
              ) : null}
              {record && hasStatus(record.status) ? (
                <Box>
                  <StatusPill
                    status={record.status}
                    tone={toneOf(
                      typeof values[plan.status ?? ""] === "string"
                        ? String(values[plan.status ?? ""])
                        : record.status,
                      d.name,
                    )}
                  />
                </Box>
              ) : null}
              <Stack gap={0} mt={4}>
                {own
                  // The title, the line under it and the pill above already say their fields: each fact once.
                  .filter(
                    (m) =>
                      !said.has(m.name) && values[m.name] !== undefined && values[m.name] !== null,
                  )
                  .slice(0, FIELDS_SHOWN)
                  .map((m) => {
                    // A Markdown field reads formatted here too, never as its raw marks.
                    if (isMarkdownField(d, m.name))
                      return (
                        <ContextRow key={m.name} label={fieldLabel(d, m.name)}>
                          <MarkdownView source={String(values[m.name] ?? "")} />
                        </ContextRow>
                      );
                    const shown = defaultCell(m, values[m.name], values, d.formats?.[m.name], d);
                    return (
                      <ContextRow key={m.name} label={fieldLabel(d, m.name)}>
                        {/* A record number or slug wraps between its parts, not mid-digit. */}
                        {typeof shown === "string" ? breakable(shown) : shown}
                      </ContextRow>
                    );
                  })}
              </Stack>
              <Group gap={8} mt={4}>
                <RecordActions descriptor={d} row={values} identity={record ?? undefined} />
              </Group>
            </Stack>
            <PanelSheet.Provider value={true}>
              <RecordContext descriptor={d} id={id} values={values} onOpenChild={open} />
            </PanelSheet.Provider>
          </>
        )}
      </Box>

      {/* Footer: when it was made and changed, and the keys */}
      <Group
        justify="space-between"
        gap={8}
        wrap="nowrap"
        px={14}
        py={8}
        style={{ borderTop: "1px solid var(--bb-rule)", flex: "none" }}
      >
        <Text fz={11.5} c="var(--bb-faint)" truncate>
          {stamps}
        </Text>
        {touch ? null : (
          <Group gap={10} wrap="nowrap">
            {onNext || onPrev ? (
              <Text fz={11} c="var(--bb-faint)">
                <Kbd size="xs">J</Kbd> <Kbd size="xs">K</Kbd> {tr("record.preview.stepKeys")}
              </Text>
            ) : null}
            <Text fz={11} c="var(--bb-faint)">
              <Kbd size="xs">Esc</Kbd> {tr("record.preview.closeKey")}
            </Text>
          </Group>
        )}
      </Group>
    </Box>
  );
}

/**
 * J steps to the next record, K to the previous, while the sheet is open, as
 * long as the key is not typing into something or answering a dialog.
 */
function useStepKeys(onNext?: () => void, onPrev?: () => void) {
  const latest = useRef({ onNext, onPrev });
  latest.current = { onNext, onPrev };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      // The target is the document itself when nothing has focus.
      const t = e.target instanceof Element ? e.target : null;
      if (t?.closest("input, textarea, select, [contenteditable=true], [role=combobox]")) return;
      if (document.querySelector(".mantine-Modal-root [role=dialog]")) return;
      if (e.key === "j") latest.current.onNext?.();
      else if (e.key === "k") latest.current.onPrev?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}
