import { ActionIcon, Button, Menu, VisuallyHidden } from "@mantine/core";
import { IconDots, IconGripVertical, IconPlus } from "@tabler/icons-react";
import { type ReactNode, useState } from "react";
import { useT } from "@/lib/i18n";
import { useReadOnly } from "../page/ReadOnlyScope";
import { SortableGrid, type SortHandle } from "../SortableGrid";
import {
  addChild,
  addGroup,
  addItem,
  canAddChild,
  canAddGroup,
  canAddItem,
  findItem,
  isGroup,
  moveBy,
  moveTargets,
  moveTo,
  type OutlineLevel,
  type OutlineLimits,
  type OutlineNode,
  removeItem,
  reorderLevel,
} from "./outline";
import s from "./outline.module.css";

/** What a row says about its item. The part knows no fields: the caller turns an item into these. */
export interface OutlineDescription {
  /** The item's name: the row's title, and how a move or a button names it. Empty shows "Untitled". */
  name: string;
  /** One line under the name. */
  summary?: ReactNode;
  /** A small status mark under the summary (a warning, a badge). */
  chip?: ReactNode;
  /** A refusal to show on the row. */
  error?: string;
}

/** What a new entry is: a plain item, a group (which holds children), or a child inside a group. */
export type OutlineKind = "item" | "group" | "child";

export interface OutlineEditorProps<T extends OutlineNode<T>> extends OutlineLimits {
  /** The list, in order. Every item has an id that stays the same while it is edited. */
  value: readonly T[];
  /** The list after a change: an add, a remove, a move. Called only for a change that was made. */
  onChange: (next: T[]) => void;
  /** Turns an item into what its row shows. */
  describe: (item: T, level: OutlineLevel) => OutlineDescription;
  /** A blank new entry, with a fresh id. The part adds it, and makes it a group when the kind says so. */
  createItem: (kind: OutlineKind) => T;
  /**
   * The row was pressed: open the item's fields, in a sheet or a popover of the caller's own, and send the
   * changed list through `onChange` (`updateItem` helps). Also called for an entry just added (`editOnAdd`).
   * Without it a row is not pressable.
   */
  onEdit?: (item: T, level: OutlineLevel) => void;
  /** Call `onEdit` for an entry the person has just added, so they can fill it in. Default true. */
  editOnAdd?: boolean;
  /** The list's accessible name. */
  label: string;
  /** The add buttons' words; defaults say "Add item", "Add group" and "Add sub-item". */
  addItemLabel?: string;
  addGroupLabel?: string;
  addChildLabel?: string;
  /** What to say while the list is empty. */
  empty?: ReactNode;
  /** Controls off but drawn. */
  disabled?: boolean;
  /** Rows only: no grip, menu or add button. Follows the nearest `ReadOnlyScope` when left out. */
  readOnly?: boolean;
}

/**
 * An ordered list of items, each of which may hold an ordered list of children: two levels, such as the columns
 * and links of a footer or a flat row of links. It edits the order and the shape, and knows nothing of what an
 * item is: a row shows what `describe` says, a press calls `onEdit` so the caller can open its own fields, and
 * the value is the caller's (`value` and `onChange`), so a page's save scope sees every change.
 *
 * A row is moved by dragging its grip (mouse, press and hold on touch, or Space, the arrows and Space from the
 * keyboard, each move announced) or from its "⋯" menu: up, down, into another group, out to the top level, and
 * remove. The menu is the way for a keyboard or a thumb that does not want to drag. Dragging stays inside one
 * level; moving between groups goes through the menu.
 *
 * Limits are props: `maxItems` (top level, groups included), `maxGroups`, `maxChildren` (per group) and
 * `allowChildren` (false makes one flat level). At a limit the add button is off and a line says so.
 */
export function OutlineEditor<T extends OutlineNode<T>>({
  value,
  onChange,
  describe,
  createItem,
  onEdit,
  editOnAdd = true,
  label,
  addItemLabel,
  addGroupLabel,
  addChildLabel,
  empty,
  disabled = false,
  readOnly,
  ...limits
}: OutlineEditorProps<T>) {
  const t = useT();
  const inScope = useReadOnly();
  const fixed = readOnly ?? inScope;
  const [note, setNote] = useState("");
  const items = value as readonly T[];
  const name = (item: T, level: OutlineLevel) =>
    describe(item, level).name.trim() || t("shared.outline.untitled");
  const commit = (next: T[]) => {
    if (next !== (items as T[])) onChange(next);
  };

  const add = (kind: OutlineKind, groupId?: string) => {
    const fresh = createItem(kind);
    const next =
      kind === "child"
        ? addChild(items, groupId as string, fresh, limits)
        : kind === "group"
          ? addGroup(items, fresh, limits)
          : addItem(items, fresh, limits);
    if (next === (items as T[])) return;
    onChange(next);
    if (editOnAdd && onEdit) {
      const found = findItem(next, fresh.id);
      if (found) onEdit(found.item, found.level);
    }
  };

  const moveUpDown = (item: T, delta: number) => {
    const next = moveBy(items, item.id, delta);
    commit(next);
    const at = findItem(next, item.id);
    if (at && next !== (items as T[])) {
      const total =
        at.parentId === null
          ? next.length
          : (next.find((i) => i.id === at.parentId)?.children?.length ?? 0);
      setNote(t("shared.outline.moved", { name: name(item, at.level), n: at.index + 1, total }));
    }
  };

  const moveInto = (item: T, parentId: string | null) => {
    const next = moveTo(items, item.id, { parentId }, limits);
    commit(next);
    if (next === (items as T[])) return;
    const group = parentId === null ? null : items.find((i) => i.id === parentId);
    const to = group ? name(group, "top") : t("shared.outline.topLevel");
    setNote(t("shared.outline.movedInto", { name: name(item, "child"), group: to }));
  };

  const remove = (item: T, level: OutlineLevel) => {
    commit(removeItem(items, item.id));
    setNote(t("shared.outline.removed", { name: name(item, level) }));
  };

  const limitNote = (max: number | undefined) =>
    max === undefined ? null : (
      <span className={s.limit}>{t("shared.outline.limit", { max })}</span>
    );

  const row = (
    item: T,
    level: OutlineLevel,
    index: number,
    siblings: number,
    handle?: SortHandle,
  ) => {
    const d = describe(item, level);
    const title = d.name.trim() || t("shared.outline.untitled");
    const group = level === "top" && isGroup(item);
    const body = (
      <>
        <span
          className={s.name}
          data-group={group || undefined}
          data-blank={!d.name.trim() || undefined}
        >
          {title}
        </span>
        {d.summary ? <span className={s.summary}>{d.summary}</span> : null}
        {d.chip ? <span className={s.chip}>{d.chip}</span> : null}
        {d.error ? (
          <span className={s.error} role="alert">
            {d.error}
          </span>
        ) : null}
      </>
    );
    const targets = fixed ? [] : moveTargets(items, item.id, limits);
    const groupName = (id: string | null) => {
      const g = items.find((i) => i.id === id);
      return g ? name(g, "top") : t("shared.outline.topLevel");
    };
    return (
      <div className={s.row} data-level={level} data-read-only={fixed || undefined}>
        {fixed || !handle ? null : (
          <button
            type="button"
            {...handle}
            className={s.grip}
            disabled={disabled}
            aria-label={t("shared.outline.grip", { name: title })}
          >
            <IconGripVertical size={18} aria-hidden />
          </button>
        )}
        {onEdit && !fixed ? (
          <button
            type="button"
            className={s.main}
            disabled={disabled}
            onClick={() => onEdit(item, level)}
          >
            {body}
          </button>
        ) : (
          <div className={s.main}>{body}</div>
        )}
        {fixed ? null : (
          <Menu position="bottom-end" withinPortal shadow="md" width={232} disabled={disabled}>
            <Menu.Target>
              <ActionIcon
                variant="transparent"
                size={40}
                radius="var(--bb-r-ctl)"
                className={s.menu}
                disabled={disabled}
                aria-label={t("shared.outline.menu", { name: title })}
              >
                <IconDots size={18} aria-hidden />
              </ActionIcon>
            </Menu.Target>
            <Menu.Dropdown>
              <Menu.Item disabled={index === 0} onClick={() => moveUpDown(item, -1)}>
                {t("shared.outline.moveUp")}
              </Menu.Item>
              <Menu.Item disabled={index === siblings - 1} onClick={() => moveUpDown(item, 1)}>
                {t("shared.outline.moveDown")}
              </Menu.Item>
              {targets.map((target) => (
                <Menu.Item
                  key={target.parentId ?? "top"}
                  onClick={() => moveInto(item, target.parentId)}
                >
                  {target.parentId === null
                    ? t("shared.outline.moveOut")
                    : t("shared.outline.moveInto", { group: groupName(target.parentId) })}
                </Menu.Item>
              ))}
              <Menu.Divider />
              <Menu.Item color="red" onClick={() => remove(item, level)}>
                {t("shared.outline.remove")}
              </Menu.Item>
            </Menu.Dropdown>
          </Menu>
        )}
      </div>
    );
  };

  const childList = (group: T) => {
    const kids = group.children ?? [];
    const full = !canAddChild(items, group.id, limits);
    return (
      <>
        {kids.length > 0 ? (
          <div className={s.children}>
            <SortableGrid
              items={kids}
              getId={(c) => c.id}
              nameOf={(c) => name(c, "child")}
              label={t("shared.outline.childrenOf", { name: name(group, "top") })}
              gap={0}
              layout="column"
              disabled={disabled || fixed}
              onReorder={(ids) => commit(reorderLevel(items, group.id, ids))}
              renderItem={(c, i, handle) => row(c, "child", i, kids.length, handle)}
            />
          </div>
        ) : null}
        {fixed ? null : (
          <div className={s.addRow}>
            <Button
              variant="default"
              size="compact-sm"
              leftSection={<IconPlus size={14} />}
              disabled={disabled || full}
              onClick={() => add("child", group.id)}
            >
              {addChildLabel ?? t("shared.outline.addChild")}
            </Button>
            {full ? limitNote(limits.maxChildren) : null}
          </div>
        )}
      </>
    );
  };

  const canItem = canAddItem(items, limits);
  const canGroup = canAddGroup(items, limits);
  const topFull = !canItem;

  return (
    <div className={s.root} data-outline>
      {items.length === 0 ? <p className={s.none}>{empty ?? t("shared.outline.none")}</p> : null}
      {items.length > 0 ? (
        <SortableGrid
          items={items}
          getId={(i) => i.id}
          nameOf={(i) => name(i, "top")}
          label={label}
          gap={12}
          layout="column"
          disabled={disabled || fixed}
          onReorder={(ids) => commit(reorderLevel(items, null, ids))}
          renderItem={(item, index, handle, dragging) => (
            <div className={s.card} data-dragging={dragging || undefined}>
              {row(item, "top", index, items.length, handle)}
              {isGroup(item) && limits.allowChildren !== false ? childList(item) : null}
            </div>
          )}
        />
      ) : null}
      {fixed ? null : (
        <div className={s.rootAdd}>
          <Button
            variant="default"
            size="compact-sm"
            leftSection={<IconPlus size={14} />}
            disabled={disabled || !canItem}
            onClick={() => add("item")}
          >
            {addItemLabel ?? t("shared.outline.addItem")}
          </Button>
          {limits.allowChildren === false ? null : (
            <Button
              variant="default"
              size="compact-sm"
              leftSection={<IconPlus size={14} />}
              disabled={disabled || !canGroup}
              onClick={() => add("group")}
            >
              {addGroupLabel ?? t("shared.outline.addGroup")}
            </Button>
          )}
          {topFull
            ? limitNote(limits.maxItems)
            : !canGroup && limits.allowChildren !== false
              ? limitNote(limits.maxGroups)
              : null}
        </div>
      )}
      <VisuallyHidden role="status" aria-live="polite" data-outline-note>
        {note}
      </VisuallyHidden>
    </div>
  );
}
