import { ActionIcon, Button, Group, Menu, Tooltip } from "@mantine/core";
import {
  IconArrowBackUp,
  IconCopy,
  IconDotsVertical,
  IconEye,
  IconLayoutSidebarRightExpand,
  IconPencil,
  IconPlus,
  IconTrash,
  IconTrashX,
} from "@tabler/icons-react";
import { Fragment, type ReactElement, type ReactNode, useContext } from "react";
import { useAuth } from "@/auth/AuthProvider";
import type { RowHandlers } from "@/crud/columns";
import { permissionIn, type ResourceAction } from "@/crud/permissions";
import type { ResourcePermissions } from "@/crud/types";
import { useT } from "@/lib/i18n";
import { CellSurface, PhoneRowEdits } from "./celledit/surface";

/**
 * Per-row actions kebab (⋮) for the table's trailing column. Each item renders
 * only when its handler is supplied, so the active list shows
 * View/Edit/Duplicate/Delete and the trash view shows Restore/Delete-permanently.
 *
 * The items sit in three groups — read, copy, destroy — with a rule between
 * them, so "Delete" never lands directly under "Edit" where a slip costs a
 * record.
 */
export function RowActionsMenu<T>({
  row,
  handlers,
  permissions,
  creates,
  deletes,
  edits,
  extra,
  look = "menu",
}: {
  row: T;
  handlers: RowHandlers<T>;
  permissions?: ResourcePermissions;
  /** `false` for a resource that takes no create: no Duplicate and no "Add child" (`creates`). */
  creates?: false;
  /** `false` for a resource that takes no delete: no Delete, and no delete for good in the trash (`deletes`). */
  deletes?: false;
  /** `false` for a resource that takes no change: no Edit (`edits`). */
  edits?: false;
  /**
   * The resource's own moves on this row (`RecordAction.inMenu`), in their own group after View and Edit. Each
   * starts the move's dialog, which its owner keeps mounted.
   */
  extra?: readonly { id: string; label: string; start: () => void }[];
  /**
   * `menu` (the default): every action behind one ⋮ button. `icons` (`ListLook.rowActions`): edit and delete as
   * icon buttons on the row, and in the trash restore as a small button beside a delete-permanently icon. The row's
   * own moves keep a ⋮ menu after them; view (the row's click), duplicate and add-child are on the record page.
   * On a phone row every action is behind the ⋮, whatever the look, so the record's name keeps the card's width.
   */
  look?: "menu" | "icons";
}) {
  const phone = useContext(CellSurface) === "phone";
  // A phone row with its own edit button offers no second Edit in its menu.
  const rowEdits = useContext(PhoneRowEdits);
  const shape = phone ? "menu" : look;
  // Permissions are resolved here rather than by wrapping each item in <Gate>,
  // because the dividers have to know which items actually render: a gate that
  // hides its child still leaves the rule beside it, stranding a line above an
  // empty group.
  const t = useT();
  const { can } = useAuth();
  const may = (action: ResourceAction) => {
    const p = permissionIn(permissions, action);
    return !p || can(p);
  };
  const mayUpdate = edits !== false && may("update") && !(phone && rowEdits);
  const mayCreate = creates !== false && may("create");
  const mayRestore = may("restore");
  const mayDelete = deletes !== false && may("delete");
  const mayPurge = deletes !== false && may("purge");

  const item = (
    label: string,
    icon: ReactNode,
    onClick: ((row: T) => void) | undefined,
    color?: string,
  ) =>
    onClick ? (
      <Menu.Item key={label} color={color} leftSection={icon} onClick={() => onClick(row)}>
        {label}
      </Menu.Item>
    ) : null;

  const groups = [
    {
      id: "read",
      items: [
        item(t("table.row.view"), <IconEye size={16} />, handlers.onView),
        item(t("common.edit"), <IconPencil size={16} />, mayUpdate ? handlers.onEdit : undefined),
      ],
    },
    {
      id: "own",
      items: (extra ?? []).map((a) => (
        <Menu.Item key={`own:${a.id}`} data-row-action={a.id} onClick={a.start}>
          {a.label}
        </Menu.Item>
      )),
    },
    {
      id: "child",
      items: [
        item(
          handlers.addChildLabel ?? t("table.row.addChild"),
          <IconPlus size={16} />,
          mayCreate ? handlers.onAddChild : undefined,
        ),
      ],
    },
    {
      id: "copy",
      items: [
        item(
          t("common.duplicate"),
          <IconCopy size={16} />,
          mayCreate ? handlers.onDuplicate : undefined,
        ),
      ],
    },
    {
      // Deleting reads like any other item; the red is on the confirm dialog's button.
      id: "destroy",
      items: [
        item(
          t("common.restore"),
          <IconArrowBackUp size={16} />,
          mayRestore ? handlers.onRestore : undefined,
          "teal",
        ),
        item(
          t("common.delete"),
          <IconTrash size={16} />,
          mayDelete ? handlers.onDelete : undefined,
        ),
        item(
          t("table.row.deletePermanently"),
          <IconTrashX size={16} />,
          mayPurge ? handlers.onPermanentDelete : undefined,
        ),
      ],
    },
  ]
    .map((g) => ({ ...g, items: g.items.filter((n): n is ReactElement => n !== null) }))
    .filter((g) => g.items.length > 0);

  if (shape === "icons") {
    const icon = (label: string, glyph: ReactNode, onClick: ((row: T) => void) | undefined) =>
      onClick ? (
        <Tooltip key={label} label={label} withinPortal>
          <ActionIcon
            variant="subtle"
            color="gray"
            aria-label={label}
            onClick={(e) => {
              // The row's own click opens its record; the icon does its own thing.
              e.stopPropagation();
              onClick(row);
            }}
          >
            {glyph}
          </ActionIcon>
        </Tooltip>
      ) : null;
    const restore = mayRestore ? handlers.onRestore : undefined;
    return (
      <Group justify="flex-end" wrap="nowrap" gap={4} className="bb-row-icons">
        {restore ? (
          <Button
            size="compact-sm"
            variant="default"
            onClick={(e) => {
              e.stopPropagation();
              restore(row);
            }}
          >
            {t("common.restore")}
          </Button>
        ) : null}
        {icon(t("common.edit"), <IconPencil size={18} />, mayUpdate ? handlers.onEdit : undefined)}
        {icon(
          t("common.delete"),
          <IconTrash size={18} />,
          mayDelete ? handlers.onDelete : undefined,
        )}
        {icon(
          t("table.row.deletePermanently"),
          <IconTrash size={18} />,
          mayPurge ? handlers.onPermanentDelete : undefined,
        )}
        {extra?.length ? (
          <Menu position="bottom-end" withinPortal shadow="md" width={190}>
            <Menu.Target>
              <ActionIcon
                variant="subtle"
                color="gray"
                aria-label={t("table.row.actions")}
                onClick={(e) => e.stopPropagation()}
              >
                <IconDotsVertical size={16} />
              </ActionIcon>
            </Menu.Target>
            <Menu.Dropdown>{groups.find((g) => g.id === "own")?.items}</Menu.Dropdown>
          </Menu>
        ) : null}
      </Group>
    );
  }

  return (
    <Group justify="flex-end" wrap="nowrap" gap={2}>
      {handlers.onPeek ? (
        <ActionIcon
          variant="subtle"
          color="gray"
          aria-label={t("table.row.peek")}
          title={t("table.row.peek")}
          onClick={(e) => {
            // The row's own click opens its screen; the peek opens the side panel instead.
            e.stopPropagation();
            handlers.onPeek?.(row);
          }}
        >
          <IconLayoutSidebarRightExpand size={16} />
        </ActionIcon>
      ) : null}
      <Menu position="bottom-end" withinPortal shadow="md" width={190}>
        <Menu.Target>
          <ActionIcon variant="subtle" color="gray" aria-label={t("table.row.actions")}>
            <IconDotsVertical size={16} />
          </ActionIcon>
        </Menu.Target>
        <Menu.Dropdown>
          {groups.map((g, i) => (
            <Fragment key={g.id}>
              {i > 0 && <Menu.Divider />}
              {g.items}
            </Fragment>
          ))}
        </Menu.Dropdown>
      </Menu>
    </Group>
  );
}
