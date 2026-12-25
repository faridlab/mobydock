import "@/components/theme/tokens.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { chooseAppearance } from "@/lib/appearance";
import { App } from "./App";
import { takeKey } from "./api";

// This page has no menu to choose a look, so it follows the device.
chooseAppearance("system");
takeKey();
// A link with a new key, opened in a tab that shows the page already, changes only the part after `#`.
window.addEventListener("hashchange", () => location.reload());

const root = document.getElementById("root");
if (!root) throw new Error('Root element "#root" not found');
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
