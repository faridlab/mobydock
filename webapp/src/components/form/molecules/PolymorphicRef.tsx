import { Stack, Text } from "@mantine/core";
import { useWatch } from "react-hook-form";
import { valueWords } from "@/crud/introspect";
import { getResource } from "@/crud/registry";
import type { CrudMoleculeProps } from "@/crud/types";
import { ReferenceValue, shortId } from "./ReferenceValue";

/**
 * A typed pointer to another record: a discriminator saying WHAT it points at, and an
 * id saying WHICH. Twenty-two entities carry one, in five different vocabularies:
 *
 *   source_type   + source_id       AccountingPost, Journal, JournalLine, Ledger, …
 *   invoice_kind  + invoice_ref     InvoiceTaxLine, PaymentSchedule, AgingBucket, …
 *   party_type    + party_id        JournalLine, Ledger, PaymentEntry, …
 *   resource_type + resource_id     ApprovalRequest, ResourcePermission, …
 *   res_model     + res_id          MailActivity, MailFollowers, AuditLog, …
 *
 * Note `invoice_ref` is the ID and `invoice_kind` the discriminator, which inverts the
 * naming of every other pair — bind carefully.
 *
 * Slots: `kind` (required), `id` (required), `reference` (an optional human label the
 * row already carries, e.g. `source_reference`).
 *
 * Without this, all 22 render a bare uuid and a raw enum value.
 */

/** Discriminator value → registry route key, when one exists.
 *
 *  Values are already resource-shaped (`expense`, `promotion`, `sales_invoice`), so
 *  kebab-casing and probing the registry resolves most of them. Anything unresolved
 *  is reported as-is rather than linked somewhere wrong. */
export function resourceForKind(kind: unknown): string | undefined {
  if (typeof kind !== "string" || !kind) return undefined;
  const key = kind.trim().toLowerCase().replace(/_/g, "-");
  if (getResource(key)) return key;
  // Several discriminators name the document type without its "invoice" suffix.
  for (const suffix of ["-invoice", "-entry"]) {
    if (getResource(key + suffix)) return key + suffix;
  }
  return undefined;
}

export function PolymorphicRef({ control, bind, disabled: _disabled }: CrudMoleculeProps) {
  const kindName = bind.kind;
  const idName = bind.id;
  const refName = bind.reference;
  const [kind, id, reference] = useWatch({
    control,
    name: [kindName ?? "", idName ?? "", refName ?? ""],
  }) as unknown[];

  // An unset pointer is nothing to show. Rendering a lone dash leaves a titled but
  // empty section on every document that has no source — most of them.
  if (!kindName || !idName) return null;
  if (!(typeof id === "string" && id) && !(typeof kind === "string" && kind)) return null;

  const resource = resourceForKind(kind);
  const kindLabel = typeof kind === "string" && kind ? valueWords(kind) : "—";

  return (
    <Stack gap={2}>
      <Text size="sm" fw={500}>
        {kindLabel}
      </Text>
      {resource ? (
        <ReferenceValue resource={resource} id={id} />
      ) : (
        // An unmapped discriminator still shows what it points at, without a link
        // that would go somewhere wrong.
        <Text size="sm" ff="monospace" c="dimmed" title={typeof id === "string" ? id : undefined}>
          {typeof id === "string" && id ? shortId(id) : "—"}
        </Text>
      )}
      {typeof reference === "string" && reference && (
        <Text size="xs" c="dimmed">
          {reference}
        </Text>
      )}
    </Stack>
  );
}
