import { Box, Skeleton } from "@mantine/core";
import { useT } from "@/lib/i18n";
import { Card } from "./Card";

/**
 * Pale shapes standing in for content while it loads, so a place keeps its shape instead of showing the word
 * "Loading…". Each is a busy status for a screen reader. Use the one that matches what is coming: a card, a
 * list of rows or a form. (For plain lines of text, `SkeletonLines`.)
 */

const LINE_WIDTHS = ["92%", "78%", "86%", "64%", "72%", "58%", "80%"];

function Busy({ label, children }: { label?: string; children: React.ReactNode }) {
  const t = useT();
  return (
    <div role="status" aria-busy="true" aria-label={label ?? t("inputs.skeleton.loading")}>
      {children}
    </div>
  );
}

/** A card: a title bar, a line of description and a few lines of body. */
export function CardSkeleton({ lines = 3, label }: { lines?: number; label?: string }) {
  return (
    <Busy label={label}>
      <Card aria-hidden>
        <Skeleton height={14} width="34%" radius="xl" />
        <Skeleton height={9} width="52%" radius="xl" mt={10} mb={18} />
        <Box style={{ display: "grid", gap: 10 }}>
          {Array.from({ length: lines }, (_, i) => (
            <Skeleton
              // biome-ignore lint/suspicious/noArrayIndexKey: fixed decorative bars
              key={i}
              height={9}
              width={LINE_WIDTHS[i % LINE_WIDTHS.length]}
              radius="xl"
            />
          ))}
        </Box>
      </Card>
    </Busy>
  );
}

/** Rows of a list: a round mark, two lines and a trailing bar, hairline-separated. */
export function RowSkeleton({ rows = 4, label }: { rows?: number; label?: string }) {
  return (
    <Busy label={label}>
      <Box aria-hidden>
        {Array.from({ length: rows }, (_, i) => (
          <Box
            // biome-ignore lint/suspicious/noArrayIndexKey: fixed decorative rows
            key={i}
            style={{
              display: "grid",
              gridTemplateColumns: "36px minmax(0, 1fr) 64px",
              alignItems: "center",
              gap: 12,
              padding: "12px 0",
              borderTop: i === 0 ? undefined : "1px solid var(--bb-rule-soft)",
            }}
          >
            <Skeleton height={36} circle />
            <Box style={{ display: "grid", gap: 7 }}>
              <Skeleton height={10} width={LINE_WIDTHS[i % LINE_WIDTHS.length]} radius="xl" />
              <Skeleton height={8} width="40%" radius="xl" />
            </Box>
            <Skeleton height={10} radius="xl" />
          </Box>
        ))}
      </Box>
    </Busy>
  );
}

/** A form: a label bar over a field well, repeated, and a button where the save goes. */
export function FormSkeleton({ fields = 4, label }: { fields?: number; label?: string }) {
  return (
    <Busy label={label}>
      <Box aria-hidden style={{ display: "grid", gap: 18 }}>
        {Array.from({ length: fields }, (_, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: fixed decorative fields
          <Box key={i} style={{ display: "grid", gap: 8 }}>
            <Skeleton height={9} width={`${24 + ((i * 11) % 22)}%`} radius="xl" />
            <Skeleton height={36} radius={10} />
          </Box>
        ))}
        <Skeleton height={36} width={120} radius="xl" />
      </Box>
    </Busy>
  );
}
