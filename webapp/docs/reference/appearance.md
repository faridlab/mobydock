# Appearance: light, dark, or the device's own

The interface has a light look and a dark look. A person picks one of three from the **Appearance** entry of their
menu (the avatar at the foot of the rail): **System**, **Light** or **Dark**. Choosing one repaints the whole
interface at once and is kept in this browser.

| Pick   | The interface is                                                                    |
| ------ | ----------------------------------------------------------------------------------- |
| System | whatever the device is set to, and it changes with the device while the app is open |
| Light  | light                                                                               |
| Dark   | dark                                                                                |

A browser that has not chosen is on Light (`DEFAULT_APPEARANCE`): the dark look is offered, never imposed on someone who did not ask for it. The choice lives in `localStorage` under `bb.appearance`
(`system`, `light` or `dark`), so it is the look the next visit opens in; it is not kept on the account, and a
person who signs in on another device starts from Light there. A value that is not one of the three is ignored.

## 1. For a product

The entry is on by default, so every webapp from the skeleton has it, and a product has nothing to do. A product
with a light-only design turns it off in `main.tsx`:

```ts
import { setAppearanceChoice } from "@/shell/menus";
setAppearanceChoice(false);
```

The entry then goes, and the interface stays **light** whatever a browser holds or the device is set to.

The menu's words are in the messages (`shell.user.appearance`, `shell.user.appearance.system`, `.light`,
`.dark`), in English and Indonesian ([i18n](i18n.md)).

### A product's own look: primary fill, button face, extra hues

The look is tokens. Besides the palette, three groups let a product wear its design without touching `theme.ts`
or a style sheet; each defaults to the skeleton's look:

| Tokens                                                            | What they paint                                                                                                                                    | Default                       |
| ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- |
| `--bb-primary-fill`, `--bb-primary-fill-hover`, `--bb-on-primary` | the primary action: the main button, a ticked box, a switch that is on, the current page, and what is written on it                                | the ink, white on it          |
| `--bb-button-radius`, `--bb-button-weight`, `--bb-button-case`    | every button's corners and the weight of its words; the case of a filled or outlined action's words (a list's filters, sort and pager keep theirs) | `999px`, `500`, `none` (pill) |
| `--bb-purple*`, `--bb-orange*`                                    | the `purple` and `orange` status tones (`setStatusTones`, [shared-parts](shared-parts.md))                                                         | a violet and a burnt orange   |
| `--bb-field`, `--bb-field-edge`                                   | a field: its fill and its edge                                                                                                                     | a soft grey well with no edge |

A product whose main button is its brand red, a rounded rectangle in capitals:

```css
:root {
  --bb-primary-fill: #c41a21;
  --bb-primary-fill-hover: #9e1218;
  --bb-on-primary: #ffffff;
  --bb-button-radius: 10px;
  --bb-button-weight: 700;
  --bb-button-case: uppercase;
}
```

The primary fill is what Mantine's primary palette (`ink`) fills with in both looks (`cssVariablesResolver` in
`theme.ts`); its other shades stay the ink's. `tokens.test.ts` keeps `--bb-on-primary` at 4.5:1 or more on the fill
and its hover. Links, focus and selection keep the accent and `--bb-sel*`, apart from the primary fill.

### A product's brand file

A clone never edits `tokens.css`: that file is the skeleton's, and every edit to it is a conflict waiting in the next
`git merge skeleton/main`. A product's look lives in **one file of its own, `src/<product>/brand.css`**, beside its
other product code (`src/vins/`, `src/console/`), imported in `main.tsx` right after the tokens:

```ts
import "@/components/theme/tokens.css";
import "@/<product>/brand.css"; // the product's token values, both looks
```

It holds `--bb-*` values only, under the same two selectors `tokens.css` uses, so the later file wins at equal
specificity and nothing needs `!important`:

```css
:root {
  --bb-bg: #f4f3ef;
  --bb-warn: #a8430f;
  --bb-warn-fill: #a8430f;
  --bb-warn-wash: #fdf1ea;
  --bb-r-card: 24px;
  --bb-card-shadow: 0 1px 3px rgba(0, 0, 0, 0.06);
  --bb-card-edge: transparent;
}

:root[data-mantine-color-scheme="dark"] {
  --bb-bg: #121110;
  --bb-warn: #f6a476;
  --bb-warn-fill: #f08a52;
  --bb-warn-wash: #3a2418;
  --bb-card-shadow: 0 1px 3px rgba(0, 0, 0, 0.4);
  --bb-card-edge: transparent;
}
```

Set only what differs from the skeleton; every token not named keeps its value. `tokens.test.ts` finds every
`src/*/brand.css` by itself and checks the values a screen really gets, the tokens with the brand files laid over
them:

- every contrast pair (text on the page, card, chip and field; each tone on the card and its wash; what is written
  on each fill, on a bubble and on a soft alert) holds in both looks;
- a colour the brand file sets for the light look has a dark value in it too;
- colours stand only in custom property declarations: a brand file is values, not rules. A rule a product needs
  beyond tokens belongs in the skeleton (as an extension point) or in the product's own components.

What a brand file can change, beyond the palette and the groups above:

| Tokens                                                                                     | What they paint                                                                                                                                                          | Default                                     |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------- |
| `--bb-<tone>-fill`, `-fill-hover`, `--bb-<tone>`, `-soft`, `-soft-hover`, `-soft-ink`, `-tint` (`accent`, `good`, `warn`, `bad`) | Mantine's tone variables in **both** looks: a filled badge or button, a soft (`variant="light"`) alert or badge (`soft` its ground, `soft-ink` its words), an outline control and its hover tint | the palettes the skeleton's theme had       |
| `--bb-r-xs`, `-sm`, `-ctl`, `-md`, `-card`, `-panel`, `-sheet`                              | Mantine's radius scale (`xs`, `sm`, `md` = ctl, `lg` = md, `xl` = card), dialogs and cards (`card`), menus and popovers (`md`), the shell's rows and search box (`sm`), its floating card and side panel (`panel`), a phone's bottom sheet (`sheet`) | 6, 8, 10, 12, 16, 14, 16 px                 |
| `--bb-current`, `--bb-current-wash`, `--bb-current-ink`                                     | where a record stands now: the step bar's current step (ring and halo), the timeline's current entry and its "now" line (`-ink`, its words) | unset: an ink ring on a chip; the accent    |
| `--bb-card-shadow`, `--bb-card-edge`                                                        | a card's face: Mantine's `Paper` and `Card`, the page `Card`, a record's detail cards                                                                                   | unset: a hairline, no shadow                |
| `--bb-bubble-out`, `--bb-on-bubble-out`, `--bb-on-bubble-out-dim`, `--bb-bubble-in`, `--bb-bubble-in-edge`, `--bb-thread-ground` | a conversation: one's own bubble with its words and time, the other side's bubble and hairline, the ground of the thread                                             | the ink pill; the card with a hairline      |
| `--bb-r-bubble`                                                                             | a bubble's corners (the one nearest its sender stays cut to 4px)                                                                                                        | 16px                                        |
| `--bb-note-fill`, `--bb-note-edge`, `--bb-note-ink`, `--bb-note-label`                         | a note kept among the messages for the team: ground, edge, words, label                                                                                                 | the warn wash and edge, the ink, the warn   |

A clone that still carries palettes of its own in `theme.ts` from before the brand file existed: Mantine no longer
reads a tone's shades for its light variables, so move those values to the brand file (`--bb-warn-soft-ink` is the
old shade 9, `-soft` shade 1, `-soft-hover` shade 2) and restore `theme.ts`.

Drawings are not tokens. A product's own art for empty lists, failed loads, the not-found page and the other
whole-area states is given with `setStateArt` ([shared-parts](shared-parts.md#art-for-whole-area-states)).

## 2. How the look is applied

`src/lib/appearance.ts` holds the choice (plain TypeScript, no React). Its answer is the **scheme**, always
`light` or `dark`: the person's pick, or for System the device's `prefers-color-scheme`, read again whenever the
device changes it. The scheme is written onto `<html data-mantine-color-scheme>` and `color-scheme` the moment
`main.tsx` loads, before the first render, so the first paint is already in the right look. A pick made in
another tab of the same browser arrives as a `storage` event.

| Call                                                                  | For                                                                        |
| --------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `chooseAppearance(a)`                                                 | a person's pick: switch now and keep it                                    |
| `chosenAppearance()` / `getAppearance()`                              | the saved pick or null / the look in use (`light` when nothing was chosen) |
| `resolvedScheme()`                                                    | `light` or `dark`, as painted now                                          |
| `subscribeAppearance(fn)`                                             | be told when it may have changed                                           |
| `useResolvedScheme()` / `useAppearance()` (`@/lib/useResolvedScheme`) | the same two, for a component                                              |
| `resetAppearance()`                                                   | a test seam: back to the default (Light) with nothing kept                 |

`ThemeProvider` (`src/components/theme/ThemeProvider.tsx`) mounts Mantine with that scheme forced, and with
`cssVariablesResolver`, so Mantine's own variables follow the tokens (below).

The page has no inline script (the build must load under `script-src 'self'`, `pnpm check:csp`), so the look is
applied when the entry script runs. A person on Dark can see the page's white for a moment before it does, on a
cold load.

## 3. The dark palette

Colour is **tokens only**. `src/components/theme/tokens.css` declares every colour once for light on `:root` and
once for dark on `:root[data-mantine-color-scheme="dark"]`; a component reads `var(--bb-…)` and has nothing of its
own to do for either look. A colour written into a style sheet or an inline style would stay light in the dark
look, so don't: `tokens.test.ts` fails on a raw colour in any style sheet, and on a token the dark look does not
re-declare.

The dark look keeps the design's character:

- **Near-black, not black.** The page is `#121212`, a card `#1c1c1c` (one step lighter), a sidebar between; rules
  and borders are a step lighter again, never a bright line.
- **The pill inverts.** `--bb-ink` is both the ink of text and the fill of a near-black pill; in dark it is a
  near-white `#ededed`, and what is written on it is `--bb-on-ink` (white in light, `#141414` in dark). Use
  `--bb-on-ink` for text or a tick on an ink fill, never `#fff`.
- **Indigo only for links, focus and selection**, lifted to `#93a6f2`. Text on an accent fill is `--bb-on-accent`.
- **Status tones stay recognisable**: amber (`--bb-warn`), red (`--bb-bad`) and green (`--bb-good`), each lifted
  and each with its own dark wash and edge. A solid fill of a tone (a danger button) is `--bb-<tone>-fill`, lifted
  to where dark text reads on it.
- **Veils and shadows are tokens too** (`--bb-veil*`, `--bb-shadow-*`): a drop is invisible on a dark ground, so
  dark shadows are much darker and menus and dialogs get a hairline of light.

Contrast is kept by `tokens.test.ts` (WCAG 2): body text steps on the page, card, sidebar, chip and field at 4.5:1
or more; icons, outlines of unchosen radios and a switch's off track at 3:1 or more; accent and each tone on the
card and on its own wash at 4.5:1; and what is written on each solid fill at 4.5:1. Change a dark value and the
test says if a pair falls short.

### Mantine's own colours

Mantine paints its components from variables of its own, and in its dark scheme fills them from a stock palette
that is not this design's. `cssVariablesResolver` (in `theme.ts`) points the dark ones at tokens: the body and
text, borders, the default button, placeholders, links, and for `ink`, `accent`, `good`, `warn` and `bad` (and the
`green`, `yellow` and `red` that alias them) the filled, light and outline forms. In the light look it points the
same tone variables at the same tokens (the page's own body, text and borders stay Mantine's), so a brand file
recolours an alert or a badge in both looks; the light defaults of those tokens are the values the theme's palettes
gave, so the skeleton's look did not move.

What a solid control writes on its fill is `--bb-on-ink`, white in light and near-black in dark: the theme's
`variantColorResolver` gives it to solid buttons, icon buttons and badges of those tones, and `tokens.css` to the
tick of a checkbox or radio, the number of the page in use, a switch's knob and the like. Mantine's own
`--mantine-color-white` is left alone, because Mantine also uses it for plain text in its dark scheme.

## 4. Adding a colour

1. Add the token to the `:root` block **and** to the dark block of `tokens.css`, and a contrast pair to
   `tokens.test.ts` if text or an outline uses it.
2. Read it with `var(--bb-…)`. For a colour that must read in TypeScript (a chart), read the variable too;
   the `tokens` object in `theme.ts` holds the light values only.
3. Look at it in both looks.
