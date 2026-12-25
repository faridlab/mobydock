import "@mantine/core/styles.css";
import "@mantine/notifications/styles.css";
import "@fontsource-variable/inter";
import "@/components/theme/tokens.css";

import { createRoot } from "react-dom/client";
import { ThemeProvider } from "@/components/theme/ThemeProvider";
import { chooseAppearance } from "@/lib/appearance";
import { localeReady } from "@/lib/i18n";
import { LookFixture } from "./LookFixture";

/**
 * A development page, not part of the app: `pnpm dev`, then open `/look.fixture.html`. It shows what a product's
 * brand file and art reach: every tone of alert, badge and button, the card faces, a menu and a popover, empty and
 * failed areas. `?scheme=dark` for the dark look, `?modal=1` and `?sheet=1` open a dialog or a phone sheet, `?art=1`
 * draws sample art for every whole-area state. To see a brand file, import it here after the tokens.
 */
const params = new URLSearchParams(window.location.search);
chooseAppearance(params.get("scheme") === "dark" ? "dark" : "light");

const art = params.get("art") === "1" ? import("./lookArt").then((m) => m.applySampleArt()) : null;

void Promise.all([localeReady(), art]).then(() =>
  createRoot(document.getElementById("root") as HTMLElement).render(
    <ThemeProvider>
      <LookFixture modal={params.get("modal") === "1"} sheet={params.get("sheet") === "1"} />
    </ThemeProvider>,
  ),
);
