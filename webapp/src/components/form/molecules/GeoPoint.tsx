import { Anchor, Group, Text } from "@mantine/core";
import { useWatch } from "react-hook-form";
import type { CrudMoleculeProps } from "@/crud/types";
import { useT } from "@/lib/i18n";
import { RHFCoordinateInput } from "../CoordinateInput";

/**
 * A latitude and longitude, which are meaningless apart.
 *
 * `Subdistrict` and `PartyAddress` store a place; `MFASession` stores where a sign-in
 * came from and is read-only there.
 *
 * Deliberately no embedded map. The app carries Leaflet, but mounting a tile map
 * inside a form section costs a network fetch per record for a value that is usually
 * just confirmed at a glance — a link to the coordinates does that for nothing.
 *
 * Slots: `latitude` (required), `longitude` (required).
 */
export function GeoPoint({ control, bind, disabled }: CrudMoleculeProps) {
  const t = useT();
  const latName = bind.latitude;
  const lngName = bind.longitude;
  const [lat, lng] = useWatch({
    control,
    name: [latName ?? "", lngName ?? ""],
  }) as unknown[];

  if (!latName || !lngName) return null;
  const both = typeof lat === "number" && typeof lng === "number";

  return (
    <div>
      <Group align="flex-start" gap="sm" grow wrap="nowrap">
        <RHFCoordinateInput
          control={control}
          name={latName}
          label={t("inputs.geo.latitude")}
          decimalScale={6}
          disabled={disabled}
        />
        <RHFCoordinateInput
          control={control}
          name={lngName}
          label={t("inputs.geo.longitude")}
          decimalScale={6}
          disabled={disabled}
        />
      </Group>
      {both && (
        <Text size="xs" mt={4}>
          <Anchor
            href={`https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=16/${lat}/${lng}`}
            target="_blank"
            rel="noreferrer"
          >
            {t("inputs.geo.viewOnMap")}
          </Anchor>
        </Text>
      )}
    </div>
  );
}
