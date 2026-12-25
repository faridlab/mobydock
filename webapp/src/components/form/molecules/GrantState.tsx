import { Badge, Group, Stack, Text } from "@mantine/core";
import { useWatch } from "react-hook-form";
import { ActorName } from "@/components/ActorName";
import type { CrudMoleculeProps } from "@/crud/types";
import { formatDateTime, formatRelative } from "@/lib/format";
import { useT } from "@/lib/i18n";

/**
 * The envelope every permission grant shares: who granted it, when, until when, and
 * whether it was revoked.
 *
 * Six entities have IDENTICAL grant mechanics and differ only in their subject —
 * `UserPermission`, `DirectPermissionGrant`, `TemporaryPermission`,
 * `ResourcePermission`, `OrganizationPermission`, `RoleAssignment`. That overlap is
 * itself a finding (F17 asks the backend to collapse them).
 *
 * Time-to-expiry is shown prominently: a grant that has expired but still reads
 * "active" is a security reporting failure, so an elapsed `expires_at` is called out
 * regardless of what `status` says.
 *
 * Read-only. Slots: `status`, `granted_by`, `granted_at`, `expires_at`, `revoked_by`,
 * `revoked_at`, `revocation_reason`, `reason`.
 */
export function GrantState({ control, bind }: CrudMoleculeProps) {
  const t = useT();
  const [status, grantedBy, grantedAt, expiresAt, revokedBy, revokedAt, revocationReason, reason] =
    useWatch({
      control,
      name: [
        bind.status ?? "",
        bind.granted_by ?? "",
        bind.granted_at ?? "",
        bind.expires_at ?? "",
        bind.revoked_by ?? "",
        bind.revoked_at ?? "",
        bind.revocation_reason ?? "",
        bind.reason ?? "",
      ],
    }) as unknown[];

  const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);
  const revoked = str(revokedAt);
  const expires = str(expiresAt);
  const expired = expires ? Date.parse(expires) < Date.now() : false;
  const state = revoked
    ? t("inputs.grant.revoked")
    : expired
      ? t("inputs.grant.expired")
      : (str(status) ?? t("inputs.grant.active"));
  const colour = revoked || expired ? "red" : "green";
  if (!str(grantedAt) && !str(status)) return null;

  return (
    <Stack gap={4}>
      <Group gap="xs" wrap="nowrap">
        <Badge color={colour} variant="light">
          {state}
        </Badge>
        {expires && (
          <Text size="xs" c={expired ? "red" : "dimmed"} title={formatDateTime(expires)}>
            {t(expired ? "inputs.grant.expiredWhen" : "inputs.grant.expiresWhen", {
              when: formatRelative(expires),
            })}
          </Text>
        )}
      </Group>
      {str(grantedAt) && (
        <Text size="xs" c="dimmed" title={formatDateTime(grantedAt as string)}>
          {t("inputs.grant.grantedWhen", { when: formatRelative(grantedAt as string) })}
          {str(grantedBy) ? (
            <>
              {` ${t("inputs.grant.by")} `}
              <ActorName id={grantedBy as string} />
            </>
          ) : (
            ""
          )}
        </Text>
      )}
      {revoked && (
        <Text size="xs" c="red" title={formatDateTime(revoked)}>
          {t("inputs.grant.revokedWhen", { when: formatRelative(revoked) })}
          {str(revokedBy) ? (
            <>
              {` ${t("inputs.grant.by")} `}
              <ActorName id={revokedBy as string} />
            </>
          ) : (
            ""
          )}
          {str(revocationReason) ? ` — ${str(revocationReason)}` : ""}
        </Text>
      )}
      {str(reason) && (
        <Text size="xs" c="dimmed">
          {str(reason)}
        </Text>
      )}
    </Stack>
  );
}
