import { MantineProvider } from "@mantine/core";
import type { ReactNode } from "react";
import { CSP_NONCE } from "@/lib/cspNonce";
import { useResolvedScheme } from "@/lib/useResolvedScheme";
import { cssVariablesResolver, theme } from "./theme";

/**
 * Mantine with the product theme, in the look the person chose (`@/lib/appearance`): light, dark, or the
 * device's own. Mount once, at the root.
 *
 * The scheme is forced rather than left to Mantine's own "auto", because the choice is kept and followed in one
 * place (`@/lib/appearance`) that also writes it onto `<html>` before the first render.
 */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const scheme = useResolvedScheme();
  const nonce = CSP_NONCE;
  return (
    <MantineProvider
      theme={theme}
      cssVariablesResolver={cssVariablesResolver}
      forceColorScheme={scheme}
      getStyleNonce={nonce ? () => nonce : undefined}
    >
      {children}
    </MantineProvider>
  );
}
