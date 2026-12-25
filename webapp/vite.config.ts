import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig, searchForWorkspaceRoot } from "vite";
import { VitePWA } from "vite-plugin-pwa";
import pkg from "./package.json" with { type: "json" };
import { localeHint } from "./scripts/localeHint";
import { offlinePage } from "./scripts/offlinePage";

// Build identity for the offline data-cache buster (src/lib/query/persister.ts):
// a new build — including any schema regen, which always ships as a build —
// invalidates the persisted query cache so stale entity shapes never rehydrate.
const sha = (() => {
  try {
    return execSync("git rev-parse --short HEAD", { stdio: ["ignore", "pipe", "ignore"] })
      .toString()
      .trim();
  } catch {
    return Date.now().toString(36);
  }
})();

// Heavy libraries get a chunk of their own: the browser keeps each one across releases (a new build of the app's
// code leaves them untouched), and no single file nears the service worker's precache limit. A group only says
// where a library's modules go: a library that only a lazy screen imports is still fetched with that screen.
// A library two groups both use lands in the earlier group, so the order below matters: the UI kit is listed before
// the editor so the editor chunk stays out of the first load. `scripts/check-bundle.mjs` reports the result.
const packageOf = (id: string): string | null => {
  const at = id.lastIndexOf("node_modules/");
  if (at === -1) return null;
  const parts = id.slice(at + "node_modules/".length).split("/");
  return parts[0]?.startsWith("@") ? `${parts[0]}/${parts[1]}` : (parts[0] ?? null);
};
// The app's own code that the start page loads statically goes to one chunk, `start`. Without it the bundler writes
// every module the entry shares with a lazy chunk (a screen fetched with the signed-in shell, the shell setup, the
// registry) as a small file of its own, so moving code out of the entry into a lazy chunk would add files to the
// first load, and each file costs a request. The libraries stay in their own groups (higher priority); a module only
// a lazy chunk imports is not tagged `$initial` and stays with that chunk.
const startChunk = {
  name: "start",
  tags: ["$initial" as const],
  test: /[\\/]src[\\/]/,
  priority: 5,
};
const vendorChunk = (name: string, match: (pkg: string) => boolean) => ({
  name,
  test: (id: string) => {
    const pkg = packageOf(id.replaceAll("\\", "/"));
    return pkg !== null && match(pkg);
  },
  priority: 10,
});

// A checkout (a git worktree, say) may link `node_modules` to another checkout's install. Vite serves a dependency's
// asset (the Inter font files) from its resolved path, which then lies outside this project and is refused with a
// 403. Allow that one resolved folder, the link's target, on top of the default allowed roots; nothing else is
// opened. With a regular `node_modules` the target is the folder itself, which is already inside the project.
const linkedModulesRoot = (): string[] => {
  try {
    const real = fs.realpathSync(path.resolve(import.meta.dirname, "node_modules"));
    return [real];
  } catch {
    return [];
  }
};

export default defineConfig({
  // Every build carries the style nonce's meta tag, `<meta property="csp-nonce" nonce="__CSP_NONCE__">`, so one build
  // serves both a host with a strict style policy and one without. A host with the policy swaps the placeholder for
  // a fresh value on every response and names it in its `style-src` (nginx.conf; docs/guides/strict-style-policy.md).
  // Unreplaced, the placeholder is inert: `src/lib/cspNonce.ts` reads it as no nonce.
  html: { cspNonce: "__CSP_NONCE__" },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            vendorChunk("vendor-react", (p) =>
              ["react", "react-dom", "scheduler", "use-sync-external-store"].includes(p),
            ),
            vendorChunk(
              "vendor-mantine",
              (p) => p.startsWith("@mantine/") || p.startsWith("@floating-ui/"),
            ),
            vendorChunk(
              "vendor-editor",
              (p) =>
                p.startsWith("@tiptap/") ||
                p.startsWith("prosemirror-") ||
                ["marked", "linkifyjs", "orderedmap", "rope-sequence"].includes(p),
            ),
            vendorChunk("vendor-tanstack", (p) => p.startsWith("@tanstack/")),
            vendorChunk("vendor-forms", (p) =>
              ["react-hook-form", "@hookform/resolvers", "zod"].includes(p),
            ),
            vendorChunk("vendor-icons", (p) => p === "@tabler/icons-react"),
            startChunk,
          ],
        },
      },
    },
  },
  plugins: [
    react(),
    // Starts the person's language fetching while the entry script is still arriving (scripts/localeHint.ts).
    localeHint(),
    // PWA shell: precache static assets so the app cold-starts offline. The SW
    // deliberately caches NO API responses (its one runtime route is page loads) — the persisted
    // TanStack Query cache is the single data cache. The API is cross-origin
    // (VITE_API_BASE_URL), so the SW structurally never intercepts it anyway.
    // See docs/plan/offline-capability/02-pwa-shell.md.
    //
    // Branding lives here only as neutral defaults — override name/short_name/
    // description/theme_color per project (they mirror src/config.ts + theme.ts),
    // and drop project icons into public/ (pwa-192x192.png, pwa-512x512.png).
    VitePWA({
      registerType: "prompt", // update toast, not an unexpected mid-task reload
      manifest: {
        name: "Backbone Admin",
        short_name: "Backbone",
        description: "Schema-driven admin panel",
        lang: "en",
        display: "standalone",
        theme_color: "#34b4b5", // brand[6] in src/theme.ts
        background_color: "#ffffff",
        icons: [
          { src: "pwa-192x192.png", sizes: "192x192", type: "image/png" },
          { src: "pwa-512x512.png", sizes: "512x512", type: "image/png" },
          { src: "pwa-512x512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,ico,png,svg,woff2}"],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024, // large vendor bundle
        // Off on purpose: the plugin adds one by default, and it would answer page loads before the route below.
        navigateFallback: null,
        // Nor may the bare base address (`/admin/`) be answered with the precached page.
        directoryIndex: "",
        // Pages come from the server first: a host may write into the page what the build cannot know (the
        // workspace's brand in its `app-brand` tag), and answering every visit with the precached build page
        // dropped it. The last page the server sent opens offline; a page never visited gets
        // `scripts/offlinePage.ts`'s answer, so deep links still resolve offline without showing the product's brand.
        // API calls are never navigations, and are never cached here.
        runtimeCaching: [
          {
            urlPattern: ({ request, url }) =>
              request.mode === "navigate" && !/\/api\//.test(url.pathname),
            handler: "NetworkFirst",
            options: {
              cacheName: "pages",
              networkTimeoutSeconds: 5,
              cacheableResponse: { statuses: [200] },
              expiration: { maxEntries: 30 },
              plugins: [{ handlerDidError: offlinePage }],
            },
          },
        ],
      },
      devOptions: { enabled: false }, // verify via `pnpm build && pnpm preview`
    }),
  ],
  define: {
    __BUILD_ID__: JSON.stringify(`${pkg.version}-${sha}`),
  },
  resolve: {
    alias: { "@": path.resolve(import.meta.dirname, "./src") },
  },
  // `VITE_API_PROXY=http://localhost:8080 pnpm dev` points the dev server at a running backend, so calls stay
  // same-origin and need no CORS.
  server: {
    port: 5000,
    proxy: process.env.VITE_API_PROXY
      ? { "/api": { target: process.env.VITE_API_PROXY, changeOrigin: true } }
      : undefined,
    fs: { allow: [searchForWorkspaceRoot(process.cwd()), ...linkedModulesRoot()] },
  },
});
