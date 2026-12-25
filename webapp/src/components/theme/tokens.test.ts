/// <reference types="node" />
// Style sheets are read from disk: under Vitest a `.css` import (even `?raw`) comes back empty. The reference above
// gives this one file the Node types the rest of the app's tests do without.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { cssVariablesResolver, theme } from "./theme";

const root = path.resolve(import.meta.dirname, "..", "..");
const stripComments = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, "");
const css = stripComments(readFileSync(path.join(import.meta.dirname, "tokens.css"), "utf8"));

/**
 * A clone's brand files: `src/<product>/brand.css`, loaded after `tokens.css`, holding the product's token values for
 * both looks (docs/reference/appearance.md, "A product's brand file"). The skeleton has none. Every check below runs
 * over the values a screen really gets: the skeleton's tokens with each brand file laid over them.
 */
const brandFiles: Record<string, string> = Object.fromEntries(
  readdirSync(root)
    .map((dir) => path.join(root, dir, "brand.css"))
    .filter((file) => existsSync(file))
    .map((file) => [path.relative(root, file), stripComments(readFileSync(file, "utf8"))]),
);

/** Every style sheet of the app, by path. */
function sheets(dir = root, out: Record<string, string> = {}): Record<string, string> {
  for (const name of readdirSync(dir)) {
    const file = path.join(dir, name);
    if (statSync(file).isDirectory()) {
      if (name !== "generated") sheets(file, out);
    } else if (name.endsWith(".css")) {
      out[path.relative(root, file)] = readFileSync(file, "utf8");
    }
  }
  return out;
}

/** The custom properties declared in every block of `text` that opens with `selector {` (a later one wins). */
function declarations(text: string, selector: string): Map<string, string> {
  const out = new Map<string, string>();
  const opener = `${selector} {`;
  for (let start = text.indexOf(opener); start >= 0; start = text.indexOf(opener, start + 1)) {
    // Only a block that opens a line: `:root {` inside `:root[data-…] {` is not one.
    if (start > 0 && text[start - 1] !== "\n") continue;
    const body = text.slice(start + opener.length, text.indexOf("\n}", start));
    for (const m of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
      out.set(m[1], m[2].replace(/\s+/g, " ").trim());
    }
  }
  return out;
}

const LIGHT = ":root";
const DARK = ':root[data-mantine-color-scheme="dark"]';
/** The skeleton's own tokens, as tokens.css declares them. */
const ownLight = declarations(css, LIGHT);
const ownDark = declarations(css, DARK);
if (ownLight.size === 0 || ownDark.size === 0) throw new Error("tokens.css lost a look's block");

/** The values a screen gets: tokens.css, then each brand file over it (a later file wins, as the cascade does). */
const merged = (own: Map<string, string>, selector: string) => {
  const out = new Map(own);
  for (const text of Object.values(brandFiles)) {
    for (const [name, value] of declarations(text, selector)) out.set(name, value);
  }
  return out;
};
const light = merged(ownLight, LIGHT);
const dark = merged(ownDark, DARK);

/** Every custom property declaration, however many lines its value runs over. */
const stripDeclarations = (text: string) => text.replace(/--[\w-]+\s*:[^;]*;/g, "");

/** Tokens that are not colours, so a look has nothing to change in them. */
const sameInBoth =
  /^--bb-(font|mono|r-|page-|button-|action-|field-|th-(size|weight|tracking|case|height)|header-search-height)/;

describe("the dark look", () => {
  it("gives every colour token of the light look a value of its own, and invents none", () => {
    const colourTokens = [...ownLight.keys()].filter((k) => !sameInBoth.test(k));
    expect(colourTokens.filter((k) => !ownDark.has(k))).toEqual([]);
    expect([...ownDark.keys()].filter((k) => !ownLight.has(k))).toEqual([]);
    expect(colourTokens.length).toBeGreaterThan(80);
    expect(Object.keys(sheets()).length).toBeGreaterThan(30);
  });

  it("gets from a product's brand file a dark value for every colour it changes in the light look", () => {
    for (const [file, text] of Object.entries(brandFiles)) {
      const brandDark = declarations(text, DARK);
      const missing = [...declarations(text, LIGHT).keys()].filter(
        (k) => !sameInBoth.test(k) && !brandDark.has(k),
      );
      expect(missing, file).toEqual([]);
    }
  });

  it("leaves no colour in a style sheet beside the tokens", () => {
    const offenders: string[] = [];
    for (const [file, text] of Object.entries(sheets())) {
      if (file === "components/theme/tokens.css") continue;
      // A brand file is token values: a colour may stand in a declaration of a custom property, nowhere else.
      const scanned = file in brandFiles ? stripDeclarations(text) : text;
      for (const m of stripComments(scanned).matchAll(
        /^(.*(?:#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\().*)$/gm,
      )) {
        // A mask fades an edge out: it reads the shape of its colour, not the colour.
        if (/mask-image|^\s*#000 |^\s*transparent|linear-gradient\(\s*to /.test(m[1])) continue;
        offenders.push(`${file}: ${m[1].trim()}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});

// ── Contrast ────────────────────────────────────────────────────────────────

/** A token's value, following `var(--other)` references to a hex colour. */
function hexOf(tokens: Map<string, string>, name: string): string {
  let value = tokens.get(name) ?? light.get(name) ?? "";
  for (let i = 0; i < 5; i++) {
    const ref = /^var\((--[\w-]+)\)$/.exec(value);
    if (!ref) break;
    value = tokens.get(ref[1]) ?? light.get(ref[1]) ?? "";
  }
  if (!/^#[0-9a-f]{6}$/i.test(value)) throw new Error(`${name} is not a hex colour: ${value}`);
  return value;
}

const luminance = (hex: string): number => {
  const n = Number.parseInt(hex.slice(1), 16);
  const channel = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(n >> 16) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
};

/** The WCAG 2 contrast ratio of two colours. */
function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

describe("contrast, the dark look (WCAG 2: 4.5 for text, 3 for large text, icons and outlines)", () => {
  const BODY = 4.5;
  const LARGE = 3;
  // [foreground, background, least ratio]
  const pairs: [string, string, number][] = [
    // text on the page, the card, the sidebar, a chip and a field
    ...[
      "--bb-bg",
      "--bb-surface",
      "--bb-surface-alt",
      "--bb-sidebar",
      "--bb-chip",
      "--bb-field",
    ].flatMap((bg) =>
      ["--bb-ink", "--bb-ink-2", "--bb-text", "--bb-muted", "--bb-dim"].map(
        (fg): [string, string, number] => [fg, bg, BODY],
      ),
    ),
    // icons and placeholders
    ["--bb-faint", "--bb-surface", LARGE],
    ["--bb-faint", "--bb-field", LARGE],
    // links, focus and selection
    ["--bb-accent", "--bb-surface", BODY],
    ["--bb-accent", "--bb-bg", BODY],
    ["--bb-accent", "--bb-accent-wash", BODY],
    ["--bb-accent-hover", "--bb-surface", BODY],
    // status tones: text on the card and on their own wash
    ["--bb-good", "--bb-surface", BODY],
    ["--bb-good", "--bb-good-wash", BODY],
    ["--bb-warn", "--bb-surface", BODY],
    ["--bb-warn", "--bb-warn-wash", BODY],
    ["--bb-warn", "--bb-warn-wash-2", BODY],
    ["--bb-bad", "--bb-surface", BODY],
    ["--bb-bad", "--bb-bad-wash", BODY],
    ["--bb-bad", "--bb-bad-wash-2", BODY],
    ["--bb-bad-deep", "--bb-bad-wash", BODY],
    ["--bb-purple", "--bb-surface", BODY],
    ["--bb-purple", "--bb-purple-wash", BODY],
    ["--bb-orange", "--bb-surface", BODY],
    ["--bb-orange", "--bb-orange-wash", BODY],
    ["--bb-star", "--bb-surface", LARGE],
    // what is written on a solid fill
    ["--bb-on-primary", "--bb-primary-fill", BODY],
    ["--bb-on-primary", "--bb-primary-fill-hover", BODY],
    ["--bb-on-ink", "--bb-ink", BODY],
    ["--bb-on-ink", "--bb-ink-hover", BODY],
    ["--bb-on-accent", "--bb-accent", BODY],
    ["--bb-on-good", "--bb-good", BODY],
    ["--bb-on-ink", "--bb-accent-fill", BODY],
    ["--bb-on-ink", "--bb-good-fill", BODY],
    ["--bb-on-ink", "--bb-warn-fill", BODY],
    ["--bb-on-ink", "--bb-bad-fill", BODY],
    // the outline of an unchosen radio or checkbox, and a switch's off track
    ["--bb-border-hover", "--bb-surface", LARGE],
    ["--bb-switch-off", "--bb-surface", LARGE],
    ["--bb-switch-thumb", "--bb-switch-off", BODY],
    // a card stands off the page, as far as it does in the light look (1.09)
    ["--bb-surface", "--bb-bg", 1.08],
    // a conversation's bubbles, and a note among them
    ["--bb-on-bubble-out", "--bb-bubble-out", BODY],
    ["--bb-ink", "--bb-bubble-in", BODY],
    ["--bb-note-ink", "--bb-note-fill", BODY],
    // what is written on a soft alert or badge
    ...["accent", "good", "warn", "bad"].map((tone): [string, string, number] => [
      `--bb-${tone}-soft-ink`,
      `--bb-${tone}-soft`,
      BODY,
    ]),
  ];

  it.each(pairs)("%s on %s is at least %s : 1", (fg, bg, least) => {
    expect(contrast(hexOf(dark, fg), hexOf(dark, bg))).toBeGreaterThanOrEqual(least);
  });

  it("keeps white on the dark fills of the light look", () => {
    expect(contrast(hexOf(light, "--bb-on-ink"), hexOf(light, "--bb-ink"))).toBeGreaterThanOrEqual(
      BODY,
    );
    for (const tone of ["accent", "good", "warn", "bad"]) {
      expect(
        contrast(hexOf(light, "--bb-on-ink"), hexOf(light, `--bb-${tone}-fill`)),
      ).toBeGreaterThanOrEqual(BODY);
    }
  });

  it("keeps what is written on the primary fill readable in the light look", () => {
    for (const fill of ["--bb-primary-fill", "--bb-primary-fill-hover"]) {
      expect(contrast(hexOf(light, "--bb-on-primary"), hexOf(light, fill))).toBeGreaterThanOrEqual(
        BODY,
      );
    }
  });

  it("keeps the bubbles, a note and the soft controls readable in the light look", () => {
    const lightPairs: [string, string][] = [
      ["--bb-on-bubble-out", "--bb-bubble-out"],
      ["--bb-ink", "--bb-bubble-in"],
      ["--bb-note-ink", "--bb-note-fill"],
      ...["accent", "good", "warn", "bad"].map((tone): [string, string] => [
        `--bb-${tone}-soft-ink`,
        `--bb-${tone}-soft`,
      ]),
    ];
    for (const [fg, bg] of lightPairs) {
      expect(contrast(hexOf(light, fg), hexOf(light, bg)), `${fg} on ${bg}`).toBeGreaterThanOrEqual(
        BODY,
      );
    }
  });

  it("keeps the purple and orange tones readable on the card and their wash in the light look", () => {
    for (const hue of ["purple", "orange"]) {
      for (const bg of ["--bb-surface", `--bb-${hue}-wash`]) {
        expect(contrast(hexOf(light, `--bb-${hue}`), hexOf(light, bg))).toBeGreaterThanOrEqual(
          BODY,
        );
      }
    }
  });
});

describe("Mantine's colour variables", () => {
  const { dark: mantineDark, light: mantineLight } = cssVariablesResolver({} as never);

  it("take their colours from the design tokens alone, and each of those exists in both looks", () => {
    const values = [...Object.values(mantineDark), ...Object.values(mantineLight)];
    expect(values.length).toBeGreaterThan(100);
    for (const value of values) {
      const ref = /^var\((--[\w-]+)\)$/.exec(value);
      expect(ref, value).not.toBeNull();
      const name = (ref as RegExpExecArray)[1];
      expect(ownLight.has(name) && ownDark.has(name), `${name} is declared in both looks`).toBe(
        true,
      );
    }
  });

  it("draw every tone of the light look from the tokens, so a brand file recolours an alert or a badge", () => {
    // The light look keeps Mantine's page variables (body, text, borders) but no tone of its own palettes.
    for (const name of ["accent", "good", "green", "warn", "yellow", "bad", "red"]) {
      for (const suffix of [
        "filled",
        "filled-hover",
        "text",
        "light",
        "light-hover",
        "light-color",
      ]) {
        expect(mantineLight[`--mantine-color-${name}-${suffix}`], `${name}-${suffix}`).toMatch(
          /^var\(--bb-/,
        );
      }
      for (const suffix of ["outline", "outline-hover"]) {
        expect(mantineLight[`--mantine-color-${name}-${suffix}`]).toMatch(/^var\(--bb-/);
      }
    }
    expect(mantineLight["--mantine-color-yellow-light"]).toBe("var(--bb-warn-soft)");
    expect(mantineLight["--mantine-color-ink-filled"]).toBe("var(--bb-primary-fill)");
    expect(mantineLight).not.toHaveProperty("--mantine-color-body");
  });

  it("make the primary pill the primary fill, and leave Mantine's own white alone", () => {
    expect(mantineDark["--mantine-color-ink-filled"]).toBe("var(--bb-primary-fill)");
    expect(dark.has("--bb-primary-fill") && light.has("--bb-primary-fill")).toBe(true);
    expect(mantineDark).not.toHaveProperty("--mantine-color-white");
    expect(mantineDark["--mantine-color-red-filled"]).toBe("var(--bb-bad-fill)");
    expect(mantineDark["--mantine-color-body"]).toBe("var(--bb-surface)");
  });
});

describe("a button's face", () => {
  const controls = stripComments(
    readFileSync(path.join(import.meta.dirname, "controls.module.css"), "utf8"),
  );
  const rule = /\.button \{([^}]*)\}/.exec(controls)?.[1] ?? "";
  const actions =
    /\.button:is\(\[data-variant="filled"\], \[data-variant="outline"\], :not\(\[data-variant\]\)\) \{([^}]*)\}/.exec(
      controls,
    )?.[1] ?? "";

  it("reads its corners, weight and case from tokens, which every look declares", () => {
    expect(rule).toContain("border-radius: var(--bb-button-radius)");
    expect(rule).toContain("font-weight: var(--bb-button-weight)");
    // The case is an action's: a list's filters, sort and pager keep their words as written.
    expect(rule).not.toContain("text-transform");
    expect(actions).toContain("text-transform: var(--bb-button-case)");
    // A product sets its own values (a clone runs this test too), so only their presence is checked.
    for (const token of ["--bb-button-radius", "--bb-button-weight", "--bb-button-case"]) {
      expect(light.get(token), token).toBeTruthy();
    }
  });

  it("does not pin a weight of its own over the token", () => {
    const defaults = theme.components?.Button?.defaultProps as { fw?: unknown } | undefined;
    expect(defaults?.fw).toBe("var(--bb-button-weight)");
  });
});

describe("a field's face", () => {
  const controls = stripComments(
    readFileSync(path.join(import.meta.dirname, "controls.module.css"), "utf8"),
  );

  it("reads its edge from a token, none by default", () => {
    expect(controls).toContain("border-color: var(--bb-field-edge)");
    expect(light.has("--bb-field-edge") && dark.has("--bb-field-edge")).toBe(true);
  });
});

// Mantine draws every overlay through a portal on the body, outside `.bb-root`: a token declared there, or read
// without ever being declared, computes to nothing inside a menu or a dialog, with no error.
describe("where the tokens are declared", () => {
  it("declares none on .bb-root, which portals escape", () => {
    expect([...declarations(css, ".bb-root").keys()]).toEqual([]);
  });

  it("declares every token the sheet reads without a fallback", () => {
    // A layout token may be declared by the frame that uses it, so any style sheet counts.
    const declared = new Set(
      Object.values(sheets()).flatMap((text) =>
        [...stripComments(text).matchAll(/(--bb-[\w-]+)\s*:/g)].map((m) => m[1]),
      ),
    );
    const read = [...css.matchAll(/var\((--bb-[\w-]+)\s*\)/g)].map((m) => m[1]);
    expect(read.length).toBeGreaterThan(30);
    expect([...new Set(read)].filter((name) => !declared.has(name))).toEqual([]);
  });
});
