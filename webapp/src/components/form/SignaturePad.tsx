import { Box, Button, Group, Input, Stack } from "@mantine/core";
import { type PointerEvent, useRef, useState } from "react";
import { type FieldValues, useController } from "react-hook-form";
import { useT } from "@/lib/i18n";
import type { RHFBaseProps } from "./rhfBase";

/**
 * Canvas-based signature capture (covers mobile SignaturePad). Draw with mouse /
 * touch / pen; "Clear" resets. Emits a PNG data-URL `string` (empty when blank).
 * No external library — a raw `<canvas>` with pointer events.
 */
export interface SignaturePadProps {
  value?: string;
  onChange?: (dataUrl: string) => void;
  label?: React.ReactNode;
  error?: React.ReactNode;
  width?: number;
  height?: number;
  strokeColor?: string;
  strokeWidth?: number;
}

export function SignaturePad({
  onChange,
  label,
  error,
  width = 400,
  height = 180,
  strokeColor = "#212121",
  strokeWidth = 2.5,
}: SignaturePadProps) {
  const t = useT();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const [dirty, setDirty] = useState(false);

  const ctx = () => canvasRef.current?.getContext("2d") ?? null;
  const pos = (e: PointerEvent<HTMLCanvasElement>) => {
    const r = canvasRef.current?.getBoundingClientRect();
    return { x: e.clientX - (r?.left ?? 0), y: e.clientY - (r?.top ?? 0) };
  };

  const start = (e: PointerEvent<HTMLCanvasElement>) => {
    const c = ctx();
    if (!c) return;
    drawing.current = true;
    c.beginPath();
    const { x, y } = pos(e);
    c.moveTo(x, y);
    canvasRef.current?.setPointerCapture(e.pointerId);
  };
  const move = (e: PointerEvent<HTMLCanvasElement>) => {
    const c = ctx();
    if (!drawing.current || !c) return;
    const { x, y } = pos(e);
    c.lineTo(x, y);
    c.strokeStyle = strokeColor;
    c.lineWidth = strokeWidth;
    c.lineCap = "round";
    c.stroke();
    setDirty(true);
  };
  const end = () => {
    if (!drawing.current) return;
    drawing.current = false;
    if (canvasRef.current) onChange?.(canvasRef.current.toDataURL("image/png"));
  };
  const clear = () => {
    const c = ctx();
    if (c && canvasRef.current)
      c.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
    setDirty(false);
    onChange?.("");
  };

  return (
    <Stack gap={4}>
      {label && <Input.Label>{label}</Input.Label>}
      <Box
        style={{
          border: "1px dashed var(--bb-border-hover)",
          // Paper stays white in the dark look too: the stroke is dark ink.
          background: "var(--bb-paper)",
          borderRadius: 8,
          width,
          height,
          touchAction: "none",
        }}
      >
        <canvas
          ref={canvasRef}
          width={width}
          height={height}
          onPointerDown={start}
          onPointerMove={move}
          onPointerUp={end}
          onPointerLeave={end}
          style={{ display: "block", cursor: "crosshair" }}
        />
      </Box>
      <Group justify="space-between">
        <Button variant="subtle" size="compact-xs" onClick={clear} disabled={!dirty}>
          {t("common.clear")}
        </Button>
        {error && <Input.Error>{error}</Input.Error>}
      </Group>
    </Stack>
  );
}

export function RHFSignaturePad<T extends FieldValues>({
  control,
  name,
  ...props
}: RHFBaseProps<T> & Omit<SignaturePadProps, "value" | "onChange" | "error">) {
  const { field, fieldState } = useController({ control, name });
  return (
    <SignaturePad
      {...props}
      value={field.value ?? ""}
      onChange={field.onChange}
      error={fieldState.error?.message}
    />
  );
}
