import "@/components/theme/tokens.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { chooseAppearance } from "@/lib/appearance";
import { StatusPage } from "./StatusPage";

// This page has no menu to choose a look, so it follows the device.
chooseAppearance("system");

const root = document.getElementById("root");
if (!root) throw new Error('Root element "#root" not found');
createRoot(root).render(
  <StrictMode>
    <StatusPage />
  </StrictMode>,
);
