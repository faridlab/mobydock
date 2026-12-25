import {
  Anchor,
  Badge,
  Button,
  Checkbox,
  Combobox,
  type CSSVariablesResolver,
  createTheme,
  defaultVariantColorsResolver,
  Input,
  InputWrapper,
  Kbd,
  type MantineColorsTuple,
  Menu,
  Modal,
  mergeThemeOverrides,
  NumberInput,
  Popover,
  Radio,
  SegmentedControl,
  Switch,
} from "@mantine/core";
import { weekdayLabel } from "@/lib/calendar";
import { t } from "@/lib/i18n/core";
import { numberMarks } from "@/lib/numberMarks";
import { takeBrandPalette } from "./brandPalette";
import c from "./controls.module.css";

/**
 * Both themes the app mounts, in one module.
 *
 * `theme` is the Mantine baseline the outer provider applies — it dresses the
 * pieces that render outside the shell (notifications, modals, the offline
 * banner). `theme` is the product look layered over it, applied by the
 * route tree to everything inside.
 *
 * They sit together because the second is defined in terms of the first: split
 * across two files, the layering was a cross-module import that read like a
 * dependency rather than what it is.
 */

// The brand palette is the product's to set (`setBrandPalette`); the skeleton's default is a fresh teal.
const brand: MantineColorsTuple = takeBrandPalette();

// Warm accent for status / secondary CTAs (contrast against teal).
const amber: MantineColorsTuple = [
  "#fff8e1",
  "#ffefcb",
  "#ffdd9a",
  "#ffca64",
  "#ffba38",
  "#ffb01b",
  "#ffab09",
  "#e39500",
  "#ca8400",
  "#af7100",
];

const closeName = () => ({ "aria-label": t("common.close") });

export const baseTheme = createTheme({
  primaryColor: "brand",
  colors: { brand, amber },
  defaultRadius: "md",
  // The product face, so a notification or dialog raised outside the shell
  // reads as the same app. (This named Plus Jakarta Sans, which no page loads,
  // so those surfaces fell back to the system font.)
  fontFamily: 'var(--bb-font, "Inter Variable", system-ui, sans-serif)',
  headings: {
    fontFamily: 'var(--bb-font, "Inter Variable", system-ui, sans-serif)',
    fontWeight: "600",
  },
  cursorType: "pointer",
  components: {
    // Consistent defaults across the whole admin
    Button: { defaultProps: { fw: 600 } },
    Paper: { defaultProps: { withBorder: true, shadow: "xs" } },
    Card: { defaultProps: { withBorder: true, shadow: "xs" } },
    Table: { defaultProps: { highlightOnHover: true, verticalSpacing: "sm" } },
    // A calendar's weekday headings in the interface's language ("Sen Sel Rab"), for every date picker.
    WeekdaysRow: { defaultProps: { weekdayFormat: weekdayLabel } },

    // The buttons Mantine draws as a bare icon are named here, once: a dialog's or drawer's cross and the arrows
    // of a pager and a calendar (a toast's cross is in `engineOverride`). A function, so the words follow the
    // language; a caller's own name wins.
    ModalCloseButton: { defaultProps: closeName },
    DrawerCloseButton: { defaultProps: closeName },
    PaginationPrevious: { defaultProps: () => ({ "aria-label": t("common.previous") }) },
    PaginationNext: { defaultProps: () => ({ "aria-label": t("common.next") }) },
    CalendarHeader: {
      defaultProps: () => ({ previousLabel: t("common.previous"), nextLabel: t("common.next") }),
    },

    // ── Dialogs ─────────────────────────────────────────────────────────────
    // A modal is the one surface in the design that genuinely floats, so it is
    // the one that carries a shadow — everything drawn in the page stays flat.
    // Header and body are parted by a hairline rather than by whitespace, which
    // is what gives a dialog its banded look; `Sheet` adds the matching footer
    // band below the content.
    //
    // This lives on the BASE theme, not the product override, even though the
    // look it describes is the product's: the product theme inherits it through
    // `mergeThemeOverrides`, so declaring it here dresses a dialog under either
    // provider, while declaring it in the override would leave any dialog built
    // outside the route tree with Mantine's stock look.
    //
    // It is not what makes the confirm dialogs match the app, though — that is
    // where `ModalsProvider` is mounted. It sits inside the product theme in
    // routes.tsx, because the manager builds a dialog wherever it is mounted
    // and everything else about one (typeface, type scale, button colour and
    // weight) comes from the theme in scope there, not from this block.
    //
    // The radius is the card token rather than "xl" because the two themes scale
    // their radii differently — "xl" would be 32px here and 16px there, so a
    // dialog built under either would round differently. A token is declared on
    // :root, so it reads the same under both, and a product with rounder or
    // squarer cards gets dialogs to match.
    //
    // Deliberately NOT set: `overflow` on `content`. Mantine gives it
    // `overflow-y: auto` and a max-height, and clipping it to round a footer's
    // corners would leave a tall dialog with content it cannot scroll to.
    Modal: Modal.extend({
      defaultProps: {
        centered: true,
        radius: "var(--bb-r-card)",
        padding: 18,
        // Matches the command palette's overlay, which was the only dialog
        // anyone had tuned. No blur: the design has no frosted surfaces, and
        // one here would read as borrowed from another product.
        overlayProps: { backgroundOpacity: 0.32, blur: 0 },
        // The surface's own entrance is a 6px rise over 0.14s (`bb-rise`);
        // a dialog arriving on the same curve reads as the same system. The
        // whole object must be restated — passing only a duration would drop
        // Mantine's default transition along with it.
        transitionProps: { transition: "fade-down", duration: 140 },
      },
      styles: {
        content: {
          border: "1px solid var(--bb-border)",
          boxShadow: "var(--bb-shadow-float)",
        },
        header: {
          background: "var(--bb-surface)",
          borderBottom: "1px solid var(--bb-rule)",
          minHeight: 0,
          paddingBlock: 13,
        },
        title: { fontSize: 15, fontWeight: 600, color: "var(--bb-ink)" },
        // Mantine drops the body's top padding under a header, which leaves the first line on the
        // header's rule. Tied to the modal's own padding, so a dialog that sets `padding={0}` and
        // lays out its own bands is not affected.
        body: { paddingTop: "var(--mb-padding)" },
        close: { borderRadius: "var(--bb-r-sm)", color: "var(--bb-dim)" },
      },
    }),

    // Mantine draws a keycap — bold, with a 3px bottom edge. The design's
    // keyboard hints are quiet captions sitting beside a button's label, so
    // this flattens it to a hairline chip in the mono face the eyebrows use.
    Kbd: Kbd.extend({
      styles: {
        root: {
          fontFamily: "var(--bb-mono)",
          fontSize: 10,
          fontWeight: 400,
          lineHeight: 1.6,
          padding: "1px 5px",
          borderRadius: "var(--bb-r-sm)",
          borderWidth: 1,
          borderColor: "var(--bb-border)",
          background: "var(--bb-surface)",
          color: "var(--bb-dim)",
        },
      },
    }),
  },
});

/**
 * The product theme.
 *
 * The design's primary is a near-black ink rather than a saturated brand hue, so
 * `ink` is registered as a real Mantine palette and set as `primaryColor` — that
 * way stock <Button>, <Checkbox>, <Switch> etc. come out matching the canvas
 * without a per-component override. Semantic tones (good/warn/bad/accent) are
 * registered too so <Badge color="good"> works.
 *
 * Layered over the base theme above so anything not restated here still applies.
 */

const ink: MantineColorsTuple = [
  "#f6f6f5",
  "#e7e5e0",
  "#cdc9c0",
  "#a3a19a",
  "#8d8b83",
  "#57554f",
  "#1b1b19", // primary — the design's button/active ink
  "#141412",
  "#0d0d0c",
  "#050505",
];

const accent: MantineColorsTuple = [
  "#eef1fa",
  "#dde3f5",
  "#c0cbeb",
  "#a1b1e0",
  "#8598d5",
  "#6a80c6",
  "#3f56a8", // the design's link colour
  "#354a92",
  "#2c3d7f",
  "#22306a",
];

const good: MantineColorsTuple = [
  "#e9f2ec",
  "#d3e6da",
  "#a9cdb9",
  "#7fb497",
  "#5b9e7b",
  "#428b66",
  "#2f7d54",
  "#276646",
  "#1f5238",
  "#163d2a",
];

const warn: MantineColorsTuple = [
  "#fefaf1",
  "#fdf4e1",
  "#f2dfb4",
  "#e8c47e",
  "#dba54a",
  "#c27d16",
  "#9a5b0b",
  "#7f4a09",
  "#653b08",
  "#4a2b06",
];

const bad: MantineColorsTuple = [
  "#fef5f4",
  "#fdeceb",
  "#f7d4cf",
  "#f3c6c0",
  "#ec8f86",
  "#d92d20",
  "#b42318",
  "#912018",
  "#7a1a14",
  "#5c140f",
];

/** Raw token values that also need to be readable from TS (charts, inline SVG). Light look only: for a colour
 *  that follows the person's choice of look, read the CSS variable (`var(--bb-ink)`) instead. */
export const tokens = {
  bg: "#f4f4f2",
  surface: "#ffffff",
  surfaceAlt: "#faf9f7",
  surfaceSunken: "#f4f3f0",
  chip: "#f1efe9",
  border: "#e7e5e0",
  borderStrong: "#dedbd4",
  rule: "#eeece7",
  ruleSoft: "#f1efe9",
  ruleFaint: "#f4f2ee",
  ink: "#1b1b19",
  text: "#57554f",
  muted: "#75736c",
  dim: "#8d8b83",
  faint: "#a3a19a",
  accent: "#3f56a8",
  accentWash: "#eef1fa",
  good: "#2f7d54",
  goodWash: "#e9f2ec",
  warn: "#9a5b0b",
  warnWash: "#fdf4e1",
  bad: "#b42318",
  badWash: "#fdeceb",
  mono: "'Geist Mono', ui-monospace, SFMono-Regular, Menlo, monospace",
} as const;

/** The tones that have a solid fill of their own, and so a writing colour of their own (`--bb-on-ink`). */
const solidNames = new Set(["ink", "accent", "good", "green", "warn", "yellow", "bad", "red"]);

const engineOverride = createTheme({
  primaryColor: "ink",
  // A solid button, icon button or badge in one of the design's tones writes in `--bb-on-ink`: white on the dark
  // fills of the light look, near-black on the light fills of the dark look. Every other colour keeps Mantine's.
  variantColorResolver: (input) => {
    const resolved = defaultVariantColorsResolver(input);
    const name = (input.color ?? "ink").split(".")[0];
    if (input.variant !== "filled" || !solidNames.has(name) || input.color?.includes(".")) {
      return resolved;
    }
    // The primary (`ink`) is the product's primary fill, which carries its own writing colour.
    return { ...resolved, color: name === "ink" ? "var(--bb-on-primary)" : "var(--bb-on-ink)" };
  },
  primaryShade: 6,
  // Mantine's stock red, yellow and green are the design's own bad, warn and
  // good: a `color="red"` anywhere (a danger button, an alert, a toast) comes
  // out in the same tone as a refused state, not a brighter red of its own.
  colors: { ink, accent, good, warn, bad, red: bad, yellow: warn, green: good },
  defaultRadius: "md",
  fontFamily: 'var(--bb-font, "Inter Variable", system-ui, sans-serif)',
  fontFamilyMonospace: "var(--bb-mono, ui-monospace, Menlo, monospace)",
  fontSizes: { xs: "11px", sm: "12.5px", md: "13.5px", lg: "15px", xl: "17px" },
  lineHeights: { xs: "1.4", sm: "1.45", md: "1.55", lg: "1.6", xl: "1.6" },
  // The radius scale reads the design's radius tokens, so a product with rounder or squarer corners sets tokens
  // only: a control (md), a menu or popover (lg) and a card (xl) follow its brand file.
  radius: {
    xs: "var(--bb-r-xs)",
    sm: "var(--bb-r-sm)",
    md: "var(--bb-r-ctl)",
    lg: "var(--bb-r-md)",
    xl: "var(--bb-r-card)",
  },
  headings: {
    fontFamily: 'var(--bb-font, "Inter Variable", system-ui, sans-serif)',
    fontWeight: "600",
    sizes: {
      h1: { fontSize: "29px", lineHeight: "1.15", fontWeight: "500" },
      h2: { fontSize: "21px", lineHeight: "1.2", fontWeight: "500" },
      h3: { fontSize: "16px", lineHeight: "1.3" },
      h4: { fontSize: "15px", lineHeight: "1.35" },
      h5: { fontSize: "13.5px", lineHeight: "1.4" },
      h6: { fontSize: "12.5px", lineHeight: "1.4" },
    },
  },
  components: {
    // The design draws flat bordered cards, never elevated ones — override the
    // app theme's shadowed defaults rather than passing shadow="none" everywhere.
    // The card face is a product's to change: `--bb-card-edge` and `--bb-card-shadow` (tokens.css, "Card face").
    Paper: { defaultProps: { withBorder: true, shadow: undefined, radius: "xl" } },
    Card: { defaultProps: { withBorder: true, shadow: undefined, radius: "xl" } },
    // A badge on a control sits above that control and nothing else. Mantine
    // lifts it to a global layer by default, which put a bell's unread dot over
    // the record inspector floating beside it.
    Indicator: { defaultProps: { zIndex: 1 } },
    Textarea: { defaultProps: { radius: "md" } },
    Select: { defaultProps: { radius: "md" } },
    NativeSelect: { defaultProps: { radius: "md" } },
    // The stepper arrows are for a mouse: on a touch screen a number is typed, and the arrows only split the
    // field with a hairline (controls.module.css takes them, and the room they held, away there).
    // Every number groups its thousands the locale's way ("200.000" in Indonesian), so a price or a stock count
    // reads at a glance; a field whose digits are no amount (a coordinate) sets its own marks.
    NumberInput: NumberInput.extend({
      defaultProps: { radius: "md", ...numberMarks() },
      classNames: { root: c.numberRoot, controls: c.numberControls },
    }),
    PasswordInput: { defaultProps: { radius: "md" } },
    Badge: Badge.extend({ defaultProps: { radius: "xl", fw: 500 }, classNames: { root: c.badge } }),
    // Calm and tactile faces for Mantine's own controls (controls.module.css): pressable pills, soft field wells,
    // quiet labels, rounded floating sheets.
    // The weight is the product's (`--bb-button-weight`), like the corners and the case in controls.module.css.
    Button: Button.extend({
      defaultProps: { fw: "var(--bb-button-weight)", radius: "xl" },
      classNames: { root: c.button },
    }),
    Input: Input.extend({ classNames: { input: c.input } }),
    InputWrapper: InputWrapper.extend({
      classNames: {
        label: c.label,
        description: c.description,
        required: c.required,
        error: c.error,
      },
    }),
    Menu: Menu.extend({
      defaultProps: { radius: "lg", shadow: undefined },
      classNames: { dropdown: c.dropdown, item: c.item, label: c.menuLabel },
    }),
    Combobox: Combobox.extend({ classNames: { dropdown: c.dropdown, option: c.item } }),
    Popover: Popover.extend({ defaultProps: { radius: "lg" } }),
    SegmentedControl: SegmentedControl.extend({
      defaultProps: { radius: "xl" },
      classNames: { root: c.segmented, indicator: c.segmentedIndicator, label: c.segmentedLabel },
    }),
    Notification: {
      // A function, so the cross is named in the language in use.
      defaultProps: () => ({ radius: 14, withBorder: false, closeButtonProps: closeName() }),
      classNames: { root: c.notification, title: c.notificationTitle },
    },
    // What answers a click on a checkbox, a radio or a switch is the control and its own text, not the empty space
    // beside them (controls.module.css).
    Checkbox: Checkbox.extend({
      defaultProps: { radius: "var(--bb-r-xs)" },
      classNames: { label: c.checkboxLabel },
    }),
    Radio: Radio.extend({ classNames: { label: c.radioLabel } }),
    Switch: Switch.extend({ classNames: { root: c.switchRoot } }),
    Tooltip: { defaultProps: { radius: "md" } },
    // A link reads as one: the indigo kept for links, focus and selection, underlined on hover, the face
    // `TextLink` has. The ink primary stays on buttons and the rows of the menu, which are not Anchors.
    Anchor: Anchor.extend({ defaultProps: { underline: "hover" }, classNames: { root: c.anchor } }),
  },
});

export const theme = mergeThemeOverrides(baseTheme, engineOverride);

/**
 * Mantine's own colour variables, taken from the design tokens.
 *
 * Mantine paints its components from variables of its own (`--mantine-color-body`, `-text`, `-default-border`, a
 * tone's `-filled` and `-light`). In the dark scheme it fills them from its stock dark palette: a bluish grey that is
 * not this design's. Pointing each at a token makes every Mantine component (a modal, a menu, a date picker, a table)
 * draw in the same dark as the screens drawn from tokens, and nothing here is a colour of its own.
 *
 * In the light scheme the page's own variables (body, text, borders) keep Mantine's values, but the tones do not:
 * the palettes above are only where those values started. Each tone's fill, words, soft ground and outline read the
 * same tokens in both looks, so a product's brand file alone recolours a filled badge, a soft alert or an outline
 * button, light and dark. The light-look defaults of those tokens are exactly what the palettes gave.
 *
 * What a solid control writes on its fill (a button's label, a checkbox's tick) is `--bb-on-ink` for these tones
 * (`variantColorResolver` below, and `tokens.css` for the controls that draw a tick), white in the light look and
 * near-black in the dark look, whose fills are light. `--mantine-color-white` itself is left alone: Mantine also
 * uses it as the colour of plain text in its dark scheme.
 */
interface ToneTokens {
  /** The Mantine colour names that share these tokens. */
  names: string;
  /** The token prefix: `--bb-<tone>-fill`, `-soft`, … */
  tone: string;
}

/** The tones with a solid fill, a soft ground and an outline of their own. */
const tones: ToneTokens[] = [
  { names: "accent", tone: "accent" },
  { names: "good,green", tone: "good" },
  { names: "warn,yellow", tone: "warn" },
  { names: "bad,red", tone: "bad" },
];

/** A tone's variables, in either look. */
function toneVariables(out: Record<string, string>): void {
  for (const { names, tone } of tones) {
    for (const name of names.split(",")) {
      const v = (suffix: string) => `--mantine-color-${name}-${suffix}`;
      out[v("filled")] = `var(--bb-${tone}-fill)`;
      out[v("filled-hover")] = `var(--bb-${tone}-fill-hover)`;
      out[v("text")] = `var(--bb-${tone})`;
      out[v("light")] = `var(--bb-${tone}-soft)`;
      out[v("light-hover")] = `var(--bb-${tone}-soft-hover)`;
      out[v("light-color")] = `var(--bb-${tone}-soft-ink)`;
      out[v("outline")] = `var(--bb-${tone})`;
      out[v("outline-hover")] = `var(--bb-${tone}-tint)`;
    }
  }
}

/**
 * The primary fill, in both looks: Mantine's primary palette (`ink`) is drawn from `--bb-primary-fill`, so the main
 * button, a ticked box, a switch that is on and the current page take a product's brand colour from its tokens
 * alone. The ink's soft ground stays Mantine's neutral grey in the light look.
 */
const primaryFill: Record<string, string> = {
  "--mantine-color-ink-filled": "var(--bb-primary-fill)",
  "--mantine-color-ink-filled-hover": "var(--bb-primary-fill-hover)",
  "--mantine-color-ink-outline": "var(--bb-primary-fill)",
};

export const cssVariablesResolver: CSSVariablesResolver = () => {
  const light: Record<string, string> = { ...primaryFill };
  toneVariables(light);
  const dark: Record<string, string> = {
    "--mantine-color-body": "var(--bb-surface)",
    "--mantine-color-text": "var(--bb-ink)",
    "--mantine-color-bright": "var(--bb-ink)",
    "--mantine-color-dimmed": "var(--bb-muted)",
    "--mantine-color-placeholder": "var(--bb-dim)",
    "--mantine-color-anchor": "var(--bb-accent)",
    "--mantine-color-error": "var(--bb-bad)",
    "--mantine-color-default": "var(--bb-surface)",
    "--mantine-color-default-hover": "var(--bb-field-hover)",
    "--mantine-color-default-color": "var(--bb-ink)",
    "--mantine-color-default-border": "var(--bb-border-strong)",
    "--mantine-color-disabled": "var(--bb-field)",
    "--mantine-color-disabled-color": "var(--bb-faint)",
    "--mantine-color-disabled-border": "var(--bb-border)",
    // The ink in the dark look: the primary fill, and a veil over the ground for its soft and outline variants.
    "--mantine-color-ink-filled": "var(--bb-primary-fill)",
    "--mantine-color-ink-filled-hover": "var(--bb-primary-fill-hover)",
    "--mantine-color-ink-text": "var(--bb-ink)",
    "--mantine-color-ink-light": "var(--bb-veil-2)",
    "--mantine-color-ink-light-hover": "var(--bb-veil-3)",
    "--mantine-color-ink-light-color": "var(--bb-ink)",
    "--mantine-color-ink-outline": "var(--bb-ink)",
    "--mantine-color-ink-outline-hover": "var(--bb-veil-2)",
  };
  toneVariables(dark);
  return { variables: {}, light, dark };
};
