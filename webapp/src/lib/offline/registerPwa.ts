import { registerSW } from "virtual:pwa-register";
import { notifications } from "@mantine/notifications";
import { t } from "@/lib/i18n/core";
import { appPathname } from "@/lib/routerHistory";
import { isPublicPage } from "./publicPages";

/**
 * Register the PWA service worker (app-shell precache — static assets only;
 * API data is owned by the persisted query cache, never the SW).
 *
 * `registerType: "prompt"` (vite.config.ts): a new deploy shows a notification
 * instead of auto-reloading — the data-cache buster invalidates per build, so
 * an unexpected reload could yank a user's cached data mid-task.
 *
 * Only imported from main.tsx: `virtual:pwa-register` doesn't resolve under
 * vitest, so this module must never be pulled into tested code.
 */
export function registerPwa(): void {
  const updateSW = registerSW({
    onNeedRefresh() {
      notifications.show({
        id: "pwa-update",
        color: "brand",
        title: t("shell.pwa.updateTitle"),
        message: t("shell.pwa.updateBody"),
        autoClose: false,
        withCloseButton: true,
        onClick: () => updateSW(true),
        style: { cursor: "pointer" },
      });
    },
    onOfflineReady() {
      // Said once, when the app is first cached: not on a screen the person sees before signing in.
      if (isPublicPage(appPathname(), import.meta.env.BASE_URL)) return;
      notifications.show({
        color: "teal",
        message: t("shell.pwa.offlineReady"),
      });
    },
  });
}
