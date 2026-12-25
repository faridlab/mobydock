import {
  type Announcements,
  closestCenter,
  DndContext,
  type DragEndEvent,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  rectSortingStrategy,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { type CSSProperties, type ReactNode, useRef } from "react";
import { useT } from "@/lib/i18n";
import {
  reordered,
  type SortableGridImplProps,
  type SortHandle,
  useRestoreFocus,
} from "./SortableGrid";

/**
 * Tiles a person puts in order by dragging them: with a mouse (a short move starts a drag, so a click stays a
 * click), by touch (press and hold, so the page still scrolls under a finger) or with the keyboard (Space on a
 * tile's handle, arrows to move, Space to drop, Escape to cancel). Each move is announced in words for a screen
 * reader. The grid wraps, or stacks its tiles in a column (`layout`); either way the order is a single list, read
 * left to right and row by row.
 */
export function SortableGridImpl<T>({
  items,
  getId,
  renderItem,
  onReorder,
  nameOf,
  disabled = false,
  gap = 16,
  label,
  layout = "wrap",
  focusHandoff,
}: SortableGridImplProps<T>) {
  const t = useT();
  const list = useRef<HTMLOListElement>(null);
  useRestoreFocus(list, focusHandoff);
  const ids = items.map(getId);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const position = (id: string | number) => ids.indexOf(String(id));
  const name = (id: string | number) => {
    const at = position(id);
    return at < 0 ? t("inputs.sort.item") : nameOf(items[at] as T, at);
  };
  const announcements: Announcements = {
    onDragStart: ({ active }) =>
      t("inputs.sort.picked", {
        name: name(active.id),
        n: position(active.id) + 1,
        total: ids.length,
      }),
    onDragOver: ({ active, over }) =>
      over
        ? t("inputs.sort.over", {
            name: name(active.id),
            n: position(over.id) + 1,
            total: ids.length,
          })
        : t("inputs.sort.outside", { name: name(active.id) }),
    onDragEnd: ({ active, over }) =>
      over
        ? t("inputs.sort.droppedAt", {
            name: name(active.id),
            n: position(over.id) + 1,
            total: ids.length,
          })
        : t("inputs.sort.dropped", { name: name(active.id) }),
    onDragCancel: ({ active }) => t("inputs.sort.cancelled", { name: name(active.id) }),
  };

  const end = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const from = position(active.id);
    const to = position(over.id);
    if (from < 0 || to < 0) return;
    onReorder(reordered(ids, from, to), { from, to });
  };

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragEnd={end}
      accessibility={{
        announcements,
        screenReaderInstructions: {
          draggable: t("inputs.sort.instructions"),
        },
      }}
    >
      <SortableContext
        items={ids}
        strategy={layout === "column" ? verticalListSortingStrategy : rectSortingStrategy}
        disabled={disabled}
      >
        <ol
          ref={list}
          aria-label={label}
          data-layout={layout}
          style={{
            display: "flex",
            flexDirection: layout === "column" ? "column" : "row",
            flexWrap: layout === "column" ? "nowrap" : "wrap",
            gap,
            listStyle: "none",
            margin: 0,
            padding: 0,
          }}
        >
          {items.map((item, index) => (
            <SortableTile key={ids[index]} id={ids[index] as string} disabled={disabled}>
              {(handle, dragging) => renderItem(item, index, handle, dragging)}
            </SortableTile>
          ))}
        </ol>
      </SortableContext>
    </DndContext>
  );
}

function SortableTile({
  id,
  disabled,
  children,
}: {
  id: string;
  disabled: boolean;
  children: (handle: SortHandle, dragging: boolean) => ReactNode;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id,
    disabled,
  });
  const style: CSSProperties = {
    transform: CSS.Translate.toString(transform),
    transition,
    position: "relative",
    zIndex: isDragging ? 2 : undefined,
    opacity: isDragging ? 0.85 : undefined,
  };
  const handle = {
    ...attributes,
    ...listeners,
    ref: setActivatorNodeRef,
    "data-sort-handle": true,
    style: {
      cursor: disabled ? undefined : isDragging ? "grabbing" : "grab",
      touchAction: "manipulation",
    },
  } as unknown as SortHandle;

  return (
    <li ref={setNodeRef} style={style} data-dragging={isDragging || undefined}>
      {children(handle, isDragging)}
    </li>
  );
}
