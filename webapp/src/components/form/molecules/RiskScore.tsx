import { Badge, Group, Text } from "@mantine/core";
import { useWatch } from "react-hook-form";
import type { CrudMoleculeProps } from "@/crud/types";
import { type MessageKey, useT } from "@/lib/i18n";

/**
 * An adaptive-authentication risk score, shown as a band rather than a bare number —
 * "73" means nothing to a reader without knowing the scale, "High (73)" does.
 *
 * Five entities carry one: `DeviceTrust`, `MFADevice`, `MFASession`,
 * `MFABackupCode`, `PasswordResetSecurity`.
 *
 * Read-only. Slots: `score`, `factors`.
 */

/** Bands over a 0–100 score. Anything outside that range is reported as-is rather
 *  than clamped, since a score off the scale is itself worth seeing. */
export function riskBand(score: number): { label: MessageKey; color: string } {
  if (score < 34) return { label: "inputs.risk.low", color: "green" };
  if (score < 67) return { label: "inputs.risk.medium", color: "yellow" };
  return { label: "inputs.risk.high", color: "red" };
}

export function RiskScore({ control, bind }: CrudMoleculeProps) {
  const t = useT();
  const [score, factors] = useWatch({
    control,
    name: [bind.score ?? "", bind.factors ?? ""],
  }) as unknown[];
  if (typeof score !== "number" || Number.isNaN(score)) return null;
  const band = riskBand(score);
  const detail =
    factors && typeof factors === "object" && !Array.isArray(factors)
      ? Object.entries(factors as Record<string, unknown>)
          .filter(([, v]) => typeof v === "number")
          .map(([k, v]) => `${k.replace(/_/g, " ")}: ${v}`)
      : [];
  return (
    <Group gap="xs" wrap="nowrap">
      <Badge color={band.color} variant="light">
        {t(band.label)} ({score})
      </Badge>
      {detail.length > 0 && (
        <Text size="xs" c="dimmed" title={detail.join("\n")}>
          {t("inputs.risk.factors", { count: detail.length })}
        </Text>
      )}
    </Group>
  );
}
