import { Text } from "@mantine/core";
import { IconWifiOff } from "@tabler/icons-react";
import { useEffect, useRef } from "react";
import { useT } from "@/lib/i18n";
import { useIsOnline } from "@/lib/offline/useIsOnline";

/**
 * The CSS variable the banner sets on the page while it shows: its height. The shell frames and the signed-out
 * pages are as tall as the page less this (`--bb-app-height`) and the page starts below it, so the banner takes
 * a strip of its own and covers nothing.
 */
export const OFFLINE_BAR_VAR = "--bb-offline-bar";

/**
 * Global offline indicator. Mounted once in main.tsx (next to <Notifications/>) so it covers EVERY screen —
 * login/onboarding included. A strip across the top edge that takes its own room (`OFFLINE_BAR_VAR`): at the foot
 * of the screen it sat over a sheet's buttons and a pinned save bar, and offline is when those buttons matter
 * most. It sits under Mantine's modals and sheets (z-index 200), and its sentence wraps rather than clips at a
 * narrow screen. Renders nothing while online.
 */
export function OfflineBanner() {
  const online = useIsOnline();
  const t = useT();
  const bar = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = bar.current;
    if (online || !el) return;
    const root = document.documentElement;
    const reserve = (height: number) =>
      root.style.setProperty(OFFLINE_BAR_VAR, `${Math.ceil(height)}px`);
    reserve(el.getBoundingClientRect().height);
    // The sentence may wrap to a second line on a narrow screen: keep the reserved room as tall as the strip.
    const watch =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver((entries) => {
            const box = entries[0]?.borderBoxSize?.[0]?.blockSize ?? entries[0]?.contentRect.height;
            if (box !== undefined) reserve(box);
          });
    watch?.observe(el);
    return () => {
      watch?.disconnect();
      root.style.removeProperty(OFFLINE_BAR_VAR);
    };
  }, [online]);

  if (online) return null;

  return (
    <div
      ref={bar}
      role="status"
      aria-live="polite"
      style={{
        position: "fixed",
        top: 0,
        left: 0,
        right: 0,
        zIndex: 100, // above the page, under Mantine's modals and sheets (200)
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        gap: 8,
        padding: "5px 12px",
        boxSizing: "border-box",
        background: "var(--mantine-color-dark-6)",
        color: "var(--mantine-color-gray-1)",
        textAlign: "center",
      }}
    >
      <IconWifiOff size={14} style={{ flex: "none" }} />
      <Text size="xs" fw={500} lh={1.35} style={{ minWidth: 0, whiteSpace: "normal" }}>
        {t("shell.offline.banner")}
      </Text>
    </div>
  );
}
