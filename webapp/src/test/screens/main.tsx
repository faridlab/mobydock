import "@mantine/core/styles.css";
import "@mantine/notifications/styles.css";
import "@fontsource-variable/inter";
import "@/components/theme/tokens.css";

import { createRoot } from "react-dom/client";
import { ThemeProvider } from "@/components/theme/ThemeProvider";
import { chooseAppearance } from "@/lib/appearance";
import { localeReady, setLocale } from "@/lib/i18n";
import { PartsScreen } from "./PartsScreen";

// The dev-only entry of `fixtures.html`: ?look=dark|light, ?lang=id|en, ?role=owner|member, ?w=<px> to fit a
// narrow screen (a headless window cannot be made narrower than about 500px).
const query = new URLSearchParams(window.location.search);
chooseAppearance(query.get("look") === "dark" ? "dark" : "light");
if (query.get("lang") === "id") setLocale("id");

const root = document.getElementById("root");
if (!root) throw new Error('Root element "#root" not found');

const width = Number(query.get("w"));
if (width > 0) root.style.width = `${width}px`;

void localeReady().then(() =>
  createRoot(root).render(
    <ThemeProvider>
      <PartsScreen role={query.get("role") === "owner" ? "owner" : "member"} />
    </ThemeProvider>,
  ),
);
