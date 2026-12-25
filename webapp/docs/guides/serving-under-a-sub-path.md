# Serving the admin under a sub-path

**Goal:** serve one build at `https://host/admin/` (a store app that hosts its own admin) instead of at the root.

## Build

```bash
pnpm exec vite build --base=/admin/
pnpm check:csp
```

`--base` is Vite's own switch. Three things follow it, with nothing else to configure:

| What           | How it follows the base                                                                                                                                                                           |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The router     | `buildRouter` reads `import.meta.env.BASE_URL` through `routerBasepath` (`/admin/` becomes `/admin`; a relative base such as `./` is the root), so every route and every link carries the prefix. |
| The built page | Vite writes asset URLs under the base (`/admin/assets/...`).                                                                                                                                      |
| The PWA        | The manifest's `start_url` and `scope` default to the base, and the service worker's fallback is the relative `index.html` it precached, so deep links resolve offline under the prefix.          |

## The host must

- serve `index.html` for any path under `/admin/` that is not a file (an SPA fallback), and the built
  files at their `/admin/assets/...` URLs;
- send a `Content-Security-Policy` of `script-src 'self'` if it wants one: the build has no inline script
  (`pnpm check:csp` checks that);
- leave `/api/...` to the API: the admin calls it on the page's own origin when `VITE_API_BASE_URL` is empty.

## Check

`src/__tests__/router-base.test.tsx` pins the base-path rules. After a build, open `dist/manifest.webmanifest`
and confirm `start_url` and `scope` are the base.
