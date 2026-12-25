import { Affix, Button, Divider, Group, Menu, Paper, Text, Transition } from "@mantine/core";
import {
  IconArrowBackUp,
  IconChecklist,
  IconDots,
  IconPencil,
  IconTrash,
  IconTrashX,
  IconX,
} from "@tabler/icons-react";
import { useT } from "@/lib/i18n";
import { Gate } from "../Gate";
import { permissionIn } from "../permissions";
import type { BulkAction, ResourcePermissions } from "../types";
import c from "./listSelectionBar.module.css";

/**
 * Bulk-selection action bar.
 *
 * The actions are the same ones this bar has always offered — restore /
 * permanent-delete in trash mode, edit / delete otherwise, each behind the same
 * permission gate and carrying the same pending state. What changed is where it
 * sits: it used to render inline in the DataTable's toolbar row, which scrolls
 * out of view on a long list, so the count and the actions left the screen at
 * exactly the point a large selection made them most wanted. Pinned over the
 * table instead, it stays reachable however far down the rows the reader is.
 *
 * It is rendered as a sibling of `DataTable` rather than through its
 * `toolbarActions` slot. `Affix` lifts it out of the flow wherever it sits, and
 * the table decides whether to draw its toolbar band from whether that slot is
 * filled — so feeding a floating bar through it opened an empty band on every
 * selection.
 *
 * Beyond the generic edit and delete it offers the resource's own bulk moves (`bulkActions`, and the `actions`
 * that opted in): the first two as buttons, the rest behind "More actions". Delete is drawn only where the service
 * can batch it (`canBatch`), as Edit is; a resource that cannot is left with its own moves, or no bar at all.
 *
 * `count` of zero renders nothing visible: the surrounding `Affix` stays mounted
 * so `Transition` has something to animate out of.
 */
/** How many of the resource's own moves stand as buttons in the bar before the rest go behind a menu. */
const INLINE_MOVES = 2;

export function ListSelectionBar({
  count,
  trash,
  canBatch,
  permissions,
  deletes,
  edits,
  pending,
  onClear,
  onBulkEdit,
  onBulkDelete,
  onBulkRestore,
  onBulkPermanentDelete,
  bulkActions = [],
  onBulkAction,
  selecting = false,
  paused = false,
}: {
  count: number;
  trash: boolean;
  canBatch: boolean;
  permissions?: ResourcePermissions;
  /** `false` for a resource that takes no delete: no Delete and no delete for good on a selection (`deletes`). */
  deletes?: false;
  /** `false` for a resource that takes no change: no bulk edit on a selection (`edits`). */
  edits?: false;
  pending: { batchDelete: boolean; batchRestore: boolean; batchPermanentDelete: boolean };
  onClear: () => void;
  onBulkEdit: () => void;
  onBulkDelete: () => void;
  onBulkRestore: () => void;
  onBulkPermanentDelete: () => void;
  /** The resource's own moves on the selection, in the order they show (`bulkActionsOf`). */
  bulkActions?: readonly BulkAction[];
  /** Asked when one of them is chosen: the screen opens its dialog. */
  onBulkAction?: (action: BulkAction) => void;
  /**
   * The phone's selection mode is on: the bar stays up while nothing is ticked yet, saying to tap rows, with a
   * Cancel that leaves the mode. (It is on whenever something is selected, as ever.)
   */
  selecting?: boolean;
  /**
   * A dialog about the selection is open: the bar steps down out of sight (the selection stays), so on a phone it
   * never covers the dialog's foot, where its buttons are.
   */
  paused?: boolean;
}) {
  const tr = useT();
  // Plain moves first, those that ask first (danger) after them; two show, the rest wait behind a menu.
  const moves = [
    ...bulkActions.filter((a) => a.role !== "danger"),
    ...bulkActions.filter((a) => a.role === "danger"),
  ];
  const inline = moves.slice(0, INLINE_MOVES);
  const rest = moves.slice(INLINE_MOVES);
  return (
    // Across the screen's foot, with the bar centred in it and above the phone's tab bar when that shows
    // (`--bb-tab-bar`). A bar positioned from `left: 50%` would only have half the screen to grow into.
    <Affix
      position={{ bottom: "calc(24px + var(--bb-tab-bar, 0px))", left: 0, right: 0 }}
      zIndex={220}
      style={{ display: "flex", justifyContent: "center", padding: "0 8px", pointerEvents: "none" }}
    >
      <Transition
        mounted={(count > 0 || selecting) && !paused}
        transition="slide-up"
        // Long enough for the eye to catch the bar rising from the screen's foot, short enough not to wait on.
        duration={200}
        timingFunction="ease-out"
      >
        {(styles) => (
          <Paper
            // Never wider than a phone's screen: a long row of moves scrolls inside the bar.
            style={{ ...styles, maxWidth: "100%", overflowX: "auto", pointerEvents: "auto" }}
            // The floating depth toasts use: the bar sits over the rows, so it has to read as above them.
            className={c.bar}
            withBorder
            radius="lg"
            p={7}
            role="region"
            aria-label={tr("actions.selection.label")}
          >
            <Group gap={4} wrap="nowrap" className={c.row}>
              <Group gap={8} wrap="nowrap" pl={6} pr={2}>
                <IconChecklist size={16} />
                <Text size="sm" fw={600} style={{ whiteSpace: "nowrap" }}>
                  {count > 0
                    ? tr("actions.selection.count", { count })
                    : tr("actions.selection.pick")}
                </Text>
              </Group>

              <Divider orientation="vertical" my={4} />

              {count === 0 ? null : trash ? (
                <>
                  <Gate permission={permissionIn(permissions, "restore")}>
                    <Button
                      size="compact-sm"
                      variant="subtle"
                      color="gray"
                      leftSection={<IconArrowBackUp size={15} />}
                      loading={pending.batchRestore}
                      onClick={onBulkRestore}
                    >
                      {tr("actions.selection.restore")}
                    </Button>
                  </Gate>
                  {deletes !== false && (
                    <Gate permission={permissionIn(permissions, "purge")}>
                      <Button
                        size="compact-sm"
                        variant="subtle"
                        color="red"
                        leftSection={<IconTrashX size={15} />}
                        loading={pending.batchPermanentDelete}
                        onClick={onBulkPermanentDelete}
                      >
                        {tr("actions.purge.confirm")}
                      </Button>
                    </Gate>
                  )}
                </>
              ) : (
                <>
                  {inline.map((a) => (
                    <Button
                      key={a.id}
                      size="compact-sm"
                      variant="subtle"
                      color="gray"
                      data-bulk-action={a.id}
                      onClick={() => onBulkAction?.(a)}
                    >
                      {a.label}
                    </Button>
                  ))}
                  {rest.length ? (
                    <Menu position="top" withinPortal shadow="md">
                      <Menu.Target>
                        <Button
                          size="compact-sm"
                          variant="subtle"
                          color="gray"
                          aria-label={tr("actions.selection.more")}
                          title={tr("actions.selection.more")}
                        >
                          <IconDots size={15} />
                        </Button>
                      </Menu.Target>
                      <Menu.Dropdown>
                        {rest.map((a) => (
                          <Menu.Item
                            key={a.id}
                            data-bulk-action={a.id}
                            onClick={() => onBulkAction?.(a)}
                          >
                            {a.label}
                          </Menu.Item>
                        ))}
                      </Menu.Dropdown>
                    </Menu>
                  ) : null}
                  {canBatch && edits !== false && (
                    <Gate permission={permissionIn(permissions, "update")}>
                      <Button
                        size="compact-sm"
                        variant="subtle"
                        color="gray"
                        leftSection={<IconPencil size={15} />}
                        onClick={onBulkEdit}
                      >
                        {tr("actions.selection.edit")}
                      </Button>
                    </Gate>
                  )}
                  {canBatch && deletes !== false && (
                    <Gate permission={permissionIn(permissions, "delete")}>
                      <Button
                        size="compact-sm"
                        variant="subtle"
                        color="red"
                        leftSection={<IconTrash size={15} />}
                        loading={pending.batchDelete}
                        onClick={onBulkDelete}
                      >
                        {tr("actions.selection.delete")}
                      </Button>
                    </Gate>
                  )}
                </>
              )}

              {count === 0 ? null : <Divider orientation="vertical" my={4} />}

              {count === 0 ? (
                // Selection mode with nothing ticked yet (a phone): the word says how to leave it.
                <Button
                  size="compact-sm"
                  variant="subtle"
                  color="gray"
                  leftSection={<IconX size={15} />}
                  onClick={onClear}
                >
                  {tr("common.cancel")}
                </Button>
              ) : (
                // With a selection the cross alone clears it: the bar stays short, the name is on hover and for
                // screen readers.
                <Button
                  size="compact-sm"
                  variant="subtle"
                  color="gray"
                  px={6}
                  aria-label={tr("actions.selection.clear")}
                  title={tr("actions.selection.clear")}
                  onClick={onClear}
                >
                  <IconX size={16} />
                </Button>
              )}
            </Group>
          </Paper>
        )}
      </Transition>
    </Affix>
  );
}
