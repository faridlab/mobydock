import "@mantine/core/styles.css";
import "@mantine/notifications/styles.css";
import "@fontsource-variable/inter";
import "@/components/theme/tokens.css";

import { createRoot } from "react-dom/client";
import type { PaneStatusTone } from "@/components/shared";
import { ThemeProvider } from "@/components/theme/ThemeProvider";
import { chooseAppearance } from "@/lib/appearance";
import { localeReady } from "@/lib/i18n";
import { ChatKitFixture } from "./ChatKitFixture";

/**
 * A development page, not part of the app: `pnpm dev`, then open `/chat-kit.fixture.html`. It shows every state of
 * the chat kit on invented data. `?scheme=dark` for the dark look; the other switches are listed in
 * `ChatKitFixture`. It is not imported by the app, so a build leaves it out.
 */
const params = new URLSearchParams(window.location.search);
chooseAppearance(params.get("scheme") === "dark" ? "dark" : "light");
const status = (params.get("status") ?? "attention") as PaneStatusTone;

void localeReady().then(() =>
  createRoot(document.getElementById("root") as HTMLElement).render(
    <ThemeProvider>
      <ChatKitFixture status={status} />
    </ThemeProvider>,
  ),
);
