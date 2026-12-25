import { Button, Group, Stack } from "@mantine/core";
import { lazy, Suspense, useRef, useState } from "react";
import { useController } from "react-hook-form";
import type { CrudMoleculeProps } from "@/crud/types";
import { useT } from "@/lib/i18n";
import { FormSkeleton } from "../../page/Skeletons";

// The map and its tiles are a heavy part for a section most people never open: fetched when the form draws it.
const LocationPicker = lazy(async () => ({
  default: (await import("../../map/LocationPicker")).LocationPicker,
}));

/**
 * A place chosen on a map: a latitude and a longitude set together by tapping or dragging a pin, by the person's
 * own position, or by typing them. Where `GeoPoint` is two plain boxes, this is the picker a person with a phone
 * in a shop can use; read-only (`disabled`) it shows the pin and nothing to move it. A record with no point yet
 * opens on the map's default centre with no pin.
 *
 * On a record screen, where each value is saved as it changes, the pin is shown as it is with a button to change
 * it; the change is kept only when the person presses "Save the point" (`commit`), and "Cancel" puts the old
 * point back.
 *
 * Slots: `latitude` (required), `longitude` (required).
 */
export function GeoPin({ control, bind, disabled, commit }: CrudMoleculeProps) {
  const t = useT();
  const latName = bind.latitude;
  const lngName = bind.longitude;
  const lat = useController({ control, name: latName ?? "latitude" });
  const lng = useController({ control, name: lngName ?? "longitude" });
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const before = useRef<{ latitude: unknown; longitude: unknown } | null>(null);
  if (!latName || !lngName) return null;

  const latitude = typeof lat.field.value === "number" ? lat.field.value : null;
  const longitude = typeof lng.field.value === "number" ? lng.field.value : null;
  const value = latitude !== null && longitude !== null ? { latitude, longitude } : null;

  const picker = (readOnly: boolean) => (
    <Suspense fallback={<FormSkeleton fields={1} />}>
      <LocationPicker
        value={value}
        readOnly={readOnly}
        onChange={(point) => {
          lat.field.onChange(point.latitude);
          lng.field.onChange(point.longitude);
        }}
        error={lat.fieldState.error?.message ?? lng.fieldState.error?.message}
      />
    </Suspense>
  );

  // A form that saves as a whole, or a screen that only reads: the picker alone.
  if (!commit) return picker(Boolean(disabled));

  if (!editing)
    return (
      <Stack gap="sm">
        {picker(true)}
        {disabled ? null : (
          <Group>
            <Button
              variant="default"
              data-geo-pin-edit
              onClick={() => {
                before.current = { latitude: lat.field.value, longitude: lng.field.value };
                setEditing(true);
              }}
            >
              {value ? t("inputs.geoPin.change") : t("inputs.geoPin.set")}
            </Button>
          </Group>
        )}
      </Stack>
    );

  return (
    <Stack gap="sm">
      {picker(false)}
      <Group justify="flex-end">
        <Button
          variant="subtle"
          color="gray"
          onClick={() => {
            lat.field.onChange(before.current?.latitude ?? null);
            lng.field.onChange(before.current?.longitude ?? null);
            setEditing(false);
          }}
        >
          {t("common.cancel")}
        </Button>
        <Button
          loading={saving}
          disabled={!value}
          data-geo-pin-save
          onClick={async () => {
            setSaving(true);
            try {
              await commit([latName, lngName]);
              setEditing(false);
            } finally {
              setSaving(false);
            }
          }}
        >
          {t("inputs.geoPin.save")}
        </Button>
      </Group>
    </Stack>
  );
}
