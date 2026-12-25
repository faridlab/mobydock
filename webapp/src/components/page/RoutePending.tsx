import { Box, Center, Skeleton } from "@mantine/core";
import { StateArt, stateArtFor } from "@/components/stateArt";
import { useT } from "@/lib/i18n";
import { RowSkeleton } from "./Skeletons";

/**
 * What the router shows in a screen's place while the screen is still being fetched: a heading and a toolbar bar, then
 * rows, in the page's own padding, so the frame keeps the shape of what is coming and nothing jumps when it lands.
 */
export function RoutePending() {
  const t = useT();
  // A product that draws its own wait (`setStateArt("loading", …)`) shows it in the middle of the room instead.
  if (stateArtFor("loading")) {
    return (
      <Center py={96} role="status" aria-busy="true" aria-label={t("common.loading")}>
        <StateArt kind="loading" place="area" fallback={null} />
      </Center>
    );
  }
  return (
    <Box p={{ base: 16, sm: 24 }}>
      <Skeleton height={22} width="28%" radius="xl" />
      <Skeleton height={36} width="100%" radius="md" mt={20} mb={16} />
      <RowSkeleton rows={6} />
    </Box>
  );
}
