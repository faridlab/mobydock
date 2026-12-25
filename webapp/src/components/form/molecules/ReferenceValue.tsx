import { Anchor, Group, Skeleton, Text } from "@mantine/core";
import { IconArrowUpRight } from "@tabler/icons-react";
import { Link } from "@tanstack/react-router";
import type { MouseEvent } from "react";
import { useResourceItem } from "@/crud/hooks";
import { callerCanRead } from "@/crud/permissions";
import { getResource } from "@/crud/registry";
import type { AnyResourceDescriptor } from "@/crud/types";
import { useT } from "@/lib/i18n";
import { appOfKey } from "@/menu";
import { paths } from "@/paths";

/**
 * A foreign key rendered as the thing it points at, rather than as a uuid.
 *
 * Shared by every molecule that displays a reference — `gl-link` today,
 * `polymorphic-ref` next — because resolving "(resource, id) → a readable label and
 * a working link" is the same problem in both, and 44 entities between them show raw
 * identifiers without it.
 *
 * Fetches the single target record via `useResourceItem`, which shares the query
 * cache with that record's own detail page: opening the linked record is then free,
 * and several references to the same row de-duplicate to one request.
 */

/** Identifier-ish fields worth prefixing a label with, most specific first. An
 *  account reads as "1-10100 Cash at Bank", not just "Cash at Bank". */
const CODE_FIELDS = [
  "code",
  "account_number",
  "journal_number",
  "invoice_number",
  "payment_number",
  "number",
  "employee_number",
  "party_code",
];

/** uuid → first segment, for a target that resolves to nothing readable. */
export function shortId(id: string): string {
  return id.length > 8 ? `${id.slice(0, 8)}…` : id;
}

/**
 * Where the referenced record opens.
 *
 * A record lives at `/<group>/<resource>/<id>`, so the resource alone does not
 * locate it — the group it is filed under has to be looked up. A resource with no
 * menu entry has no screen of its own, and returns undefined: its label is still
 * worth resolving, but a link the router cannot match is worse than no link.
 */
export function recordPath(resource: string, id: string): string | undefined {
  const group = appOfKey(resource);
  return group ? paths.record(group.id, resource, id) : undefined;
}

/**
 * Build the display text for a fetched target row: an identifier prefix (when the
 * entity has one) followed by its label field, skipping whichever is missing and
 * collapsing the two when they are the same value.
 */
export function referenceLabel(
  d: Pick<AnyResourceDescriptor, "labelField" | "identity"> | undefined,
  row: Record<string, unknown> | undefined,
  id: string,
): string {
  if (!row) return shortId(id);
  // The resource's own name for a record wins (`descriptor.identity`): a payroll
  // run has no text field, and is "Payroll September 2026" rather than its id.
  try {
    const named = d?.identity?.title?.(row);
    if (named?.trim()) return named;
  } catch {
    // A name that cannot be read for this row falls back to the fields below.
  }
  const str = (v: unknown) => (typeof v === "string" || typeof v === "number" ? String(v) : "");
  const code = str(CODE_FIELDS.map((f) => row[f]).find((v) => str(v) !== ""));
  // The id is never a label: it is what the short form below already says.
  const label = str(d?.labelField && d.labelField !== "id" ? row[d.labelField] : "");
  const parts = code && code !== label ? [code, label] : [label || code];
  const text = parts.filter(Boolean).join(" ").trim();
  return text || shortId(id);
}

interface ReferenceValueProps {
  /** registry key of the target resource (a config/route name). */
  resource?: string;
  id?: unknown;
  /**
   * `link` (the default) makes the label itself the link — right where a molecule
   * shows a reference nobody edits from that spot.
   *
   * `inline` is for a row that is also an editor: the label stays plain text so
   * clicking it still opens the field, and the link moves to a small control at
   * the end of the row. Without the split, the one click a reference row can
   * receive would have to mean both "edit this" and "go there".
   */
  variant?: "link" | "inline";
}

export function ReferenceValue({ resource, id, variant = "link" }: ReferenceValueProps) {
  const value = typeof id === "string" && id !== "" ? id : undefined;
  const d = getResource(resource);
  if (!value)
    return (
      <Text size="sm" c="dimmed">
        —
      </Text>
    );
  // An unresolvable target still shows something stable rather than a broken link. So does one the caller may not
  // read: nothing is asked of the service for it (a refusal for each reference on a record) and no link leads to a
  // screen that would not open.
  if (!d || !callerCanRead(d))
    return (
      <Text size="sm" ff="monospace" title={value}>
        {shortId(value)}
      </Text>
    );
  return <ResolvedReference descriptor={d} id={value} variant={variant} />;
}

/** A dim bar where a reference's label will stand, announced as loading rather than as an id. */
function ReferenceLoading() {
  const t = useT();
  return (
    <Skeleton
      component="span"
      display="inline-block"
      w="7ch"
      h="0.85em"
      radius="xl"
      style={{ verticalAlign: "middle" }}
      role="status"
      aria-label={t("inputs.skeleton.loading")}
      data-reference-loading
    />
  );
}

function ResolvedReference({
  descriptor,
  id,
  variant,
}: {
  descriptor: AnyResourceDescriptor;
  id: string;
  variant: "link" | "inline";
}) {
  const t = useT();
  const { data, isLoading } = useResourceItem(descriptor, id);
  const row = (data ?? undefined) as Record<string, unknown> | undefined;
  // While the target is read nothing is claimed about it, not even the start of its id: a dim bar holds the
  // place, and the label (and its link) take over once it is known.
  if (isLoading) return <ReferenceLoading />;
  const text = referenceLabel(descriptor, row, id);
  const to = recordPath(descriptor.name, id);

  if (variant === "inline")
    return (
      <Group gap={6} wrap="nowrap" style={{ minWidth: 0 }}>
        <Text component="span" fz="inherit" title={id} truncate>
          {text}
        </Text>
        {to && (
          <Anchor
            component={Link}
            to={to}
            // The row around this opens an editor when clicked; the link must not
            // also count as that click.
            onClick={(e: MouseEvent) => e.stopPropagation()}
            aria-label={t("inputs.ref.open", { name: text })}
            title={t("inputs.ref.open", { name: text })}
            c="dimmed"
            style={{ display: "inline-flex", flex: "none" }}
          >
            <IconArrowUpRight size={13} />
          </Anchor>
        )}
      </Group>
    );

  if (!to)
    return (
      <Text size="sm" title={id}>
        {text}
      </Text>
    );

  return (
    <Anchor component={Link} to={to} size="sm" title={id}>
      {text}
    </Anchor>
  );
}
