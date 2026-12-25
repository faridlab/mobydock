import type { KeyboardEvent, PointerEvent } from "react";
import s from "./shell.module.css";

/**
 * A column's draggable edge: dragged, it sets the column's width within its bounds; the arrow keys move it in
 * steps (Shift for larger ones), Home and End go to the narrowest and widest, and a double-click puts the
 * default back. `edge` says which side of the column it sits on: dragging away from the column widens it.
 */
export function ResizeHandle({
  width,
  onWidth,
  bounds,
  edge,
  label,
}: {
  width: number;
  onWidth: (w: number) => void;
  bounds: { initial: number; min: number; max: number };
  edge: "left" | "right";
  label: string;
}) {
  const clamp = (w: number) => Math.round(Math.min(bounds.max, Math.max(bounds.min, w)));
  const sign = edge === "right" ? 1 : -1;
  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = width;
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    document.body.dataset.bbResizing = "";
    const move = (ev: globalThis.PointerEvent) =>
      onWidth(clamp(startW + sign * (ev.clientX - startX)));
    const up = () => {
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", up);
      target.removeEventListener("pointercancel", up);
      delete document.body.dataset.bbResizing;
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", up);
    target.addEventListener("pointercancel", up);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 48 : 16;
    if (e.key === "ArrowLeft") onWidth(clamp(width - sign * step));
    else if (e.key === "ArrowRight") onWidth(clamp(width + sign * step));
    else if (e.key === "Home") onWidth(bounds.min);
    else if (e.key === "End") onWidth(bounds.max);
    else return;
    e.preventDefault();
  };
  return (
    // biome-ignore lint/a11y/useSemanticElements: a resizable splitter has no native element; role=separator is its pattern
    <div
      className={s.resizer}
      data-edge={edge}
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuemin={bounds.min}
      aria-valuemax={bounds.max}
      aria-valuenow={width}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onKeyDown={onKeyDown}
      onDoubleClick={() => onWidth(bounds.initial)}
    />
  );
}
