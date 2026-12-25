import { Center, Loader } from "@mantine/core";
import { StateArt } from "@/components/stateArt";
import { useT } from "@/lib/i18n";

/**
 * What the whole window shows while the signed-in shell is not there yet (the stored session being restored, the
 * registry of resources arriving): a calm loader in the middle, so the wait is one steady picture and never the
 * sign-in page or a frame that is then redrawn.
 */
export function ShellPending(props: { "data-session-restoring"?: boolean }) {
  const t = useT();
  return (
    <Center
      h="var(--bb-app-height, 100dvh)"
      role="status"
      aria-busy="true"
      aria-label={t("common.loading")}
      {...props}
    >
      <StateArt
        kind="loading"
        place="page"
        fallback={<Loader size="sm" color="var(--bb-faint)" />}
      />
    </Center>
  );
}
