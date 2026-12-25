// First, so a strict style policy's nonce is in place before any library adds a `<style>` element.
import "@/lib/cspNonce";
import "@mantine/core/styles.css";
import "@mantine/notifications/styles.css";
import "@mantine/dates/styles.css";
import "@mantine/dropzone/styles.css";
import "@mantine/charts/styles.css";
import "@mantine/spotlight/styles.css";
// Inter, bundled into the build: a store only allows fonts from its own origin.
import "@fontsource-variable/inter";
import "@/components/theme/tokens.css";
// Before the theme is built (the first import of it, below), so a product's palette is in place.
import "@/brandPalette";

import { ModalsProvider } from "@mantine/modals";
import { Notifications } from "@mantine/notifications";
import { onlineManager } from "@tanstack/react-query";
import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { AppRouter } from "@/auth/AppRouter";
import { AuthProvider } from "@/auth/AuthProvider";
import { AppDatesProvider } from "@/components/AppDatesProvider";
import { OfflineBanner } from "@/components/OfflineBanner";
import { QueryDevtools } from "@/components/QueryDevtools";
import { ToastHost } from "@/components/ToastHost";
import { ThemeProvider } from "@/components/theme/ThemeProvider";
import { warmResources } from "@/crud/loadResources";
import { setHttpRequest } from "@/generated/shared/http";
import { generatedHttp } from "@/lib/api/client";
import { applyBrand } from "@/lib/brand";
import { localeReady } from "@/lib/i18n";
import { ignoreAbortRejections } from "@/lib/ignoreAbort";
import { registerPwa } from "@/lib/offline/registerPwa";
import { watchInstallPrompt } from "@/lib/pwa/installPrompt";
import { refetchOnLanguageChange } from "@/lib/query/languageRefetch";
import {
  CACHE_BUSTER,
  CACHE_MAX_AGE,
  queryPersister,
  shouldDehydrateQuery,
} from "@/lib/query/persister";
import { queryClient } from "@/lib/query/queryClient";
import { initSentry } from "@/lib/sentry";

initSentry();
ignoreAbortRejections();
registerPwa();
// The browser offers its install dialog once, early; the install page uses it later.
watchInstallPrompt();
refetchOnLanguageChange();

// Seed connectivity state: onlineManager starts as `true` and only flips on
// window online/offline EVENTS — it never reads navigator.onLine. Without this
// seed, a PWA cold-started offline (airplane mode) is reported online (no
// banner, offline guard passes, mutations hit fetch), and the eventual real
// 'online' event is a no-change no-op so reconnect subscribers never fire.
onlineManager.setOnline(navigator.onLine);

/**
 * Inject the transport (ky + auth/refresh) into generated code ONCE at startup,
 * before any API call. Every generated API client uses this transport.
 */
setHttpRequest((input, init) => generatedHttp(input, init));

const rootElement = document.getElementById("root");
if (!rootElement) throw new Error('Root element "#root" not found');

applyBrand(); // the tab carries the owner's name and icon before the first paint
// The registry of resources is its own chunk: fetched now for a returning session, in idle time otherwise.
warmResources();

// The words of the language in use are fetched first, so the first paint is in it and never shows a raw key.
void localeReady().then(() =>
  createRoot(rootElement).render(
    <StrictMode>
      <ThemeProvider>
        {/* PersistQueryClientProvider restores the IndexedDB-persisted cache.
          Children render immediately, but every useQuery is held in a
          restoring state until hydration completes — so offline boot renders
          cached data, never a transiently-empty cache.
          See docs/plan/offline-capability/. */}
        <PersistQueryClientProvider
          client={queryClient}
          persistOptions={{
            persister: queryPersister,
            maxAge: CACHE_MAX_AGE,
            buster: CACHE_BUSTER,
            dehydrateOptions: { shouldDehydrateQuery },
          }}
        >
          <Notifications position="top-right" />
          {/* The app's own toasts: "saved", with Undo when there is one. */}
          <ToastHost />
          <OfflineBanner />
          <AppDatesProvider>
            <ModalsProvider>
              <AuthProvider>
                <AppRouter />
              </AuthProvider>
            </ModalsProvider>
          </AppDatesProvider>
          <QueryDevtools />
        </PersistQueryClientProvider>
      </ThemeProvider>
    </StrictMode>,
  ),
);
