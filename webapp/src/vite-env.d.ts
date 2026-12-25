/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

/** Build identity injected by vite.config.ts `define` — the offline data-cache
 *  buster (src/lib/query/persister.ts). Absent under vitest (guarded there). */
declare const __BUILD_ID__: string;
