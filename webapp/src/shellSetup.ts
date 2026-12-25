/**
 * What a product tells the signed-in shell, in one place: the registrations only the shell reads (an app's
 * overview, the menus under the store name and the person, the search's resources, the counts beside menu items, the
 * phone tab bar, the inbox's words and sources). A fresh clone has none to give.
 *
 * It is a chunk of its own, fetched with the resource registry (`loadResources`, `src/crud/loadResources.ts`) and
 * never imported statically, so the pages before sign-in do not carry what these registrations import. It runs once
 * when the chunk is evaluated, before the shell's first screen. Anything a page before sign-in reads, or the route
 * guard reads before it awaits `loadResources`, is registered in `main.tsx` instead; a page before sign-in that needs
 * a registration from here awaits `loadShellSetup()`.
 *
 * `src/__tests__/firstLoad.graph.test.ts` fails with the import chain if the start page imports this file.
 */
export {};
