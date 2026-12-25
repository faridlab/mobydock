# Serving the admin under a strict style policy

A host that forbids inline styles (a store platform, a hardened deployment) sends a content-security policy whose
`style-src` has no `'unsafe-inline'`. The admin runs under it with a **nonce**: a fresh random value per response,
named in the policy and carried by every `<style>` element the page adds at run time.

```
style-src 'self' 'nonce-<fresh value>'
```

No `style-src-attr` is needed: every `style` the app and Mantine set goes through the DOM's style object
(`el.style.x = …`), which a policy never blocks. Only styles parsed from markup are blocked (`setAttribute("style")`,
`innerHTML` with `style=`), and the app has none.

## 1. What the build does

Every build writes the nonce's placeholder into the page (`html.cspNonce` in `vite.config.ts`):

```html
<meta property="csp-nonce" nonce="__CSP_NONCE__" />
<script type="module" nonce="__CSP_NONCE__" src="/assets/index-….js"></script>
```

At start-up `src/lib/cspNonce.ts` reads the value and hands it to every part that adds a `<style>` element:

| Part                                                                 | How it gets the nonce                                        |
| -------------------------------------------------------------------- | ------------------------------------------------------------ |
| Mantine (its CSS variables, responsive style props, the look switch) | `getStyleNonce` on `MantineProvider` (`ThemeProvider.tsx`)   |
| The scroll lock under modals, drawers, the search palette and sheets | the bundler global `__webpack_nonce__`, set by `cspNonce.ts` |
| The rich text and Markdown editors (TipTap)                          | `injectNonce` on `useEditor`                                 |
| The query devtools (development only)                                | `styleNonce` and `nonce` on its own style element            |

An unreplaced placeholder is no nonce: the same build runs unchanged on a host that sends no policy.

## 2. What the host does

The host rewrites the page **on every response**, replacing `__CSP_NONCE__` with a fresh unguessable value, and
sends the same value in the policy header. The page must never be cached by a proxy with its nonce (`index.html` is
`no-store`).

The skeleton's `nginx.conf` already rewrites the page with `$request_id` (16 random bytes in hex, new per request).
It needs `ngx_http_sub_module`, which the official nginx image has. To turn the policy on, list every origin the app
talks to (the API in `connect-src`, at least) and uncomment the header beside it:

```nginx
location = /index.html {
    sub_filter '__CSP_NONCE__' $request_id;
    sub_filter_once off;
    add_header Cache-Control "no-store";
    add_header Content-Security-Policy "default-src 'self'; script-src 'self'; style-src 'self' 'nonce-$request_id'; img-src 'self' data: blob: https:; font-src 'self'; connect-src 'self' https://api.example.com; worker-src 'self'; manifest-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'" always;
}
```

The SPA fallback (`try_files … /index.html`) and `/` both end in this location, so every address of the app gets a
fresh nonce. nginx does not inherit a server's `add_header` lines into a location that has its own, so repeat there
any other header the server block sends.

Another host (a Node server, a CDN worker) does the same two things: replace the placeholder in the HTML body and
send `'nonce-<value>'` in `style-src`, with one fresh value per response.

**A softer start.** A host that is not yet sure every screen of a product runs under the strict form may add
`style-src-attr 'unsafe-inline'`. It allows `style=` written in markup and nothing else; drop it once the product's
screens have been walked under the strict policy.

**Offline.** The service worker keeps the page with the nonce it was fetched with, so a page opened offline reuses
that nonce. The pair stays consistent (the page and its policy came together), and the page renders.

## 3. Keeping the build clean

`pnpm check:csp` (after `pnpm build`) fails when the built page would not load under the policy: an inline script,
an inline handler, a foreign script, an inline `<style>` block, a `style=` attribute in the page, or a `csp-nonce`
meta tag with no value. Run it in your release step.

In code: never add a `<style>` element of your own without `nonce={CSP_NONCE}` (from `@/lib/cspNonce`), and never
write a style through markup (`setAttribute("style", …)`, `innerHTML` with `style=`); set `el.style` or a class.
