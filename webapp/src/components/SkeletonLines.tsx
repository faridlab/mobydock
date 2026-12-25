import { Box, Skeleton, Stack } from "@mantine/core";
import { useT } from "@/lib/i18n";

/**
 * Pale bars standing in for content while it loads, in the reference's style: a title bar, then lines of
 * varied length, so the place keeps its shape instead of showing a spinner in the middle of nothing.
 */
export function SkeletonLines({
  lines = 5,
  title = true,
  p = 20,
  label,
}: {
  lines?: number;
  title?: boolean;
  p?: number | string;
  label?: string;
}) {
  const t = useT();
  const widths = ["92%", "78%", "86%", "64%", "72%", "58%", "80%"];
  return (
    <Box p={p} role="status" aria-label={label ?? t("inputs.skeleton.loading")} aria-busy>
      <Stack gap={10}>
        {title ? <Skeleton height={14} width="38%" radius="xl" mb={6} /> : null}
        {Array.from({ length: lines }, (_, i) => (
          <Skeleton
            key={widths[i % widths.length] + String(i)}
            height={9}
            width={widths[i % widths.length]}
            radius="xl"
          />
        ))}
      </Stack>
    </Box>
  );
}
