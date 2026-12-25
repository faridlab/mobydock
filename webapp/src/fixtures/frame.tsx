import "@mantine/core/styles.css";
import "@mantine/notifications/styles.css";
import "@fontsource-variable/inter";
import "@/components/theme/tokens.css";

import { createRoot } from "react-dom/client";
import { ThemeProvider } from "@/components/theme/ThemeProvider";
import { chooseAppearance } from "@/lib/appearance";
import { localeReady, setLocale } from "@/lib/i18n";
import { FrameFixture, type FrameView, seedFixtureWorkspaces } from "./FrameFixture";

/**
 * A development page, not part of the app: `pnpm dev`, then open `/frame.fixture.html`. It shows the parts a product
 * that scopes everything by a workspace wires: the workspace switcher in the person's menu (`?view=switcher`, the
 * default; `?view=single` for a person with one workspace, where it is hidden), and the emailed-code reset
 * (`?view=forgot`, `?view=reset`). `?scheme=dark` for the dark look, `?lang=id` for Indonesian.
 */
const params = new URLSearchParams(window.location.search);
chooseAppearance(params.get("scheme") === "dark" ? "dark" : "light");
if (params.get("lang") === "id") setLocale("id");
const view = (params.get("view") ?? "switcher") as FrameView;

void Promise.all([localeReady(), seedFixtureWorkspaces(view === "single" ? 1 : 3)]).then(() =>
  createRoot(document.getElementById("root") as HTMLElement).render(
    <ThemeProvider>
      <FrameFixture view={view} />
    </ThemeProvider>,
  ),
);
