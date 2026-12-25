import "@/components/theme/tokens.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { chooseAppearance } from "@/lib/appearance";
import { takeKey } from "./api";
import { takeCode } from "./panel/arrival";
import { Root } from "./Root";

// This page has no menu to choose a look, so it follows the device.
chooseAppearance("system");
takeKey();
takeCode();
// A link with a new key or code, opened in a tab that shows the page already, changes only the part after `#`.
window.addEventListener("hashchange", () => {
  if (/^#(key|setup|link)=/.test(location.hash)) location.reload();
});

const root = document.getElementById("root");
if (!root) throw new Error('Root element "#root" not found');
createRoot(root).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
