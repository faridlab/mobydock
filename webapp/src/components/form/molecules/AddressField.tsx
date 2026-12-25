import { SimpleGrid, Stack } from "@mantine/core";
import { fieldLabel } from "@/crud/fieldLabels";
import { renderField } from "@/crud/fieldRegistry";
import { relationTargetOf } from "@/crud/relations";
import type { CrudMoleculeProps, FieldMeta } from "@/crud/types";
import { useT } from "@/lib/i18n";
import { RHFTextInput } from "../inputs";
import { RHFPostalCodeInput } from "../PostalCodeInput";

/**
 * A postal address, in either of the two shapes the schema currently has.
 *
 * `PartyAddress` stores a five-level cascade of uuid FKs into `backbone_geo`
 * (country → province → city → district → subdistrict) with street lines, geocode and
 * usage flags. `Company` and `Branch` store a single `address` string plus free-text
 * `city` / `province` and a two-character `country` — no district, no subdistrict, and
 * nothing that can be joined against `geo.City`.
 *
 * That split is finding F2, and it is a SCHEMA problem. The `freetext` mode here is a
 * temporary accommodation so the UI is not blocked on the fix: when `Company` and
 * `Branch` move onto geo FKs, delete the mode and no call site changes.
 *
 * The mode is inferred from the bound fields rather than configured — a `country` slot
 * bound to a relation means the cascade, a string means free text — so a config cannot
 * drift out of sync with the schema it describes.
 *
 * Slots: `line1`, `line2`, `country`, `province`, `city`, `district`, `subdistrict`,
 * `postal_code`, `latitude`, `longitude`, plus any flags passed through as extras.
 */

/** Ordered coarse → fine; each level filters the next in referenced mode. */
const CASCADE = ["country", "province", "city", "district", "subdistrict"] as const;

export function addressMode(
  bind: Record<string, string>,
  metas: Record<string, FieldMeta>,
): "referenced" | "freetext" {
  const country = bind.country ? metas[bind.country] : undefined;
  return country?.kind === "relation" ? "referenced" : "freetext";
}

export function AddressField({ control, bind, metas, descriptor, disabled }: CrudMoleculeProps) {
  const t = useT();
  const mode = addressMode(bind, metas);
  const lines = [bind.line1, bind.line2].filter((n): n is string => Boolean(n));
  const levels = CASCADE.map((slot) => ({ slot, name: bind[slot] })).filter(
    (l): l is { slot: (typeof CASCADE)[number]; name: string } =>
      Boolean(l.name) && Boolean(metas[l.name]),
  );
  if (!lines.length && !levels.length) return null;

  return (
    <Stack gap="md">
      {lines.map((name) => (
        <RHFTextInput
          key={name}
          control={control}
          name={name}
          label={fieldLabel(descriptor, name)}
          disabled={disabled}
        />
      ))}

      <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md">
        {levels.map(({ slot, name }, i) => {
          if (mode === "freetext") {
            // Plain strings: no relation, no cascade, nothing to filter by.
            return (
              <RHFTextInput
                key={name}
                control={control}
                name={name}
                label={fieldLabel(descriptor, name)}
                disabled={disabled}
              />
            );
          }
          // Each level is filtered by the one above it, using the engine's existing
          // cascading-reference support — picking a country narrows provinces, and
          // changing it clears everything beneath.
          const parent = i > 0 ? levels[i - 1].name : undefined;
          const resource = relationTargetOf(descriptor, name);
          return (
            <div key={name}>
              {renderField({
                control,
                name,
                label: fieldLabel(descriptor, slot),
                meta: metas[name],
                disabled,
                relation: resource
                  ? { resource, labelField: "name", dependsOn: parent }
                  : undefined,
              })}
            </div>
          );
        })}

        {bind.postal_code && (
          <RHFPostalCodeInput
            control={control}
            name={bind.postal_code}
            label={t("inputs.address.postalCode")}
            disabled={disabled}
          />
        )}
      </SimpleGrid>
    </Stack>
  );
}
