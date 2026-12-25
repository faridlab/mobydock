import { Box, Group, Paper, type PaperProps, Text, Title, UnstyledButton } from "@mantine/core";
import { IconCheck, IconInbox, IconMinus } from "@tabler/icons-react";
import type { ComponentType, CSSProperties, ReactNode } from "react";
import { createContext, useContext, useState } from "react";
import { useT } from "@/lib/i18n";
import empty from "./page/page.module.css";
import { StateArt, type StateArtKind } from "./stateArt";
import { TONE_VARS, type Tone, toneOf } from "./theme/tone";

/**
 * The small vocabulary of shapes the whole design is built from.
 *
 * Every screen composes these rather than restating padding, borders, and the
 * eyebrow treatment. Each one wraps a Mantine component so theming, focus
 * rings, and polymorphic props keep working.
 */

// ── Eyebrow ─────────────────────────────────────────────────────────────────

/**
 * The small label that captions a block: quiet and in sentence case (capitals shout, and read as a template).
 * Never a heading, so it stays out of the a11y outline.
 * It is set in the text face: the mono face is kept for ids, document numbers
 * and times, where its fixed width means something, and a nav full of mono
 * capitals read as a wireframe.
 */
export function Eyebrow({ children, mb }: { children: ReactNode; mb?: number | string }) {
  return (
    <Text component="div" fz={12} fw={500} c="var(--bb-dim)" mb={mb}>
      {children}
    </Text>
  );
}

// ── Mark ────────────────────────────────────────────────────────────────────

/**
 * The rounded square that stands in for an app or a record: an app's two-letter
 * mono code, or a person's initials. `variant="ink"` is the inverted mark.
 */
export function Mark({
  children,
  size = 30,
  variant = "chip",
  mono = true,
  src,
}: {
  children: ReactNode;
  size?: number;
  variant?: "chip" | "ink" | "sunken";
  mono?: boolean;
  /** Logo image. Replaces the letters and the tile behind them while it loads
   *  successfully; the letters come back if it fails. */
  src?: string;
}) {
  const [broken, setBroken] = useState(false);
  const showingImage = Boolean(src) && !broken;
  const skin =
    variant === "ink"
      ? { background: "var(--bb-ink)", color: "var(--bb-on-ink)" }
      : variant === "sunken"
        ? { background: "var(--bb-surface-sunken)", color: "var(--bb-text)" }
        : { background: "var(--bb-chip)", color: "var(--bb-text)" };
  return (
    <Box
      style={{
        width: size,
        height: size,
        flex: "none",
        // The design scales the corner with the tile so the shape stays constant.
        borderRadius: Math.round(size * 0.3),
        display: "grid",
        placeItems: "center",
        fontFamily: mono ? "var(--bb-mono)" : "var(--bb-font)",
        fontSize: Math.max(10, Math.round(size * 0.37)),
        fontWeight: mono ? 400 : 600,
        position: "relative",
        overflow: "hidden",
        ...skin,
        // A logo supplies its own shape and is usually transparent, so the tile
        // must not paint behind it — otherwise the mark reads as a logo stamped
        // on a square. Swapped for the letters rather than layered over them
        // for the same reason: through a transparent PNG, a monogram
        // underneath would show.
        ...(showingImage ? { background: "transparent" } : null),
      }}
    >
      {showingImage ? (
        <Box
          component="img"
          src={src}
          alt=""
          // The letters are the fallback, so a missing or broken file leaves a
          // mark rather than an empty corner.
          onError={() => setBroken(true)}
          style={{
            position: "absolute",
            inset: 0,
            width: "100%",
            height: "100%",
            objectFit: "contain",
          }}
        />
      ) : (
        children
      )}
    </Box>
  );
}

/**
 * Deterministic hue for a person's disc, so one name always gets one colour
 * across every screen that shows them. Cheap string hash — this only has to be
 * stable and well spread, not cryptographic.
 */
function hueOf(seed: string): number {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) % 360;
  return h;
}

/**
 * Round avatar for a person: their photo when there is one, otherwise a tinted
 * disc carrying their monogram.
 *
 * The photo is layered *over* the monogram rather than swapped in, so a URL
 * that 404s or a viewer that blocks images degrades to the initials with no
 * error handling and no flash of empty circle.
 *
 * Saturation is kept low on purpose: the surface is a warm paper neutral, and a
 * fully saturated disc would be the loudest thing on any screen it appears on.
 */
export function Avatar({
  children,
  size = 30,
  ink = false,
  src,
  seed,
}: {
  children: ReactNode;
  size?: number;
  ink?: boolean;
  /** Photo URL. Falls back to the monogram beneath it if it does not load. */
  src?: string;
  /** Hashed for the disc's hue. Defaults to the monogram, but a full name
   *  spreads the colours far better than two initials do. */
  seed?: string;
}) {
  const hue = hueOf(seed ?? (typeof children === "string" ? children : ""));
  return (
    <Box
      style={{
        position: "relative",
        overflow: "hidden",
        width: size,
        height: size,
        flex: "none",
        borderRadius: "50%",
        display: "grid",
        placeItems: "center",
        fontSize: Math.max(10, Math.round(size * 0.37)),
        fontWeight: 600,
        background: ink
          ? "var(--bb-ink)"
          : `linear-gradient(140deg, hsl(${hue} 30% 63%), hsl(${hue} 34% 47%))`,
        color: "#fff",
      }}
    >
      {children}
      {src ? (
        <Box
          component="img"
          src={src}
          alt=""
          style={{
            position: "absolute",
            inset: 0,
            width: "100%",
            height: "100%",
            objectFit: "cover",
          }}
        />
      ) : null}
    </Box>
  );
}

// ── Status pill ─────────────────────────────────────────────────────────────

/**
 * A status rendered in its mapped tone. Pass `tone` to override the mapping —
 * used where the label isn't a record status (an HTTP code, a job outcome).
 */
/** A row's status is worth a pill: the row plan writes a dash where the
 *  record has none, and a pill reading "—" says nothing. */
export const hasStatus = (status: string | null | undefined): status is string =>
  Boolean(status) && status !== "—";

/**
 * The one face a state has, on a list row, a record and a board card alike: a
 * soft wash in its tone, a dot, and the state in words.
 */
export function StatusPill({
  status,
  tone,
  label,
  mono = false,
}: {
  /** The state: the word shown, and the value its tone is read from. */
  status: string;
  tone?: Tone;
  /** The word to show when it is not the stored value ("Menunggu pembayaran" for `pending_payment`). */
  label?: string;
  mono?: boolean;
}) {
  const t = TONE_VARS[tone ?? toneOf(status)];
  return (
    <Box
      component="span"
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 6,
        height: 22,
        paddingInline: "8px 10px",
        borderRadius: 999,
        background: t.bg,
        color: t.fg,
        fontSize: 12,
        fontWeight: 500,
        lineHeight: 1,
        fontFamily: mono ? "var(--bb-mono)" : undefined,
        // A state is read whole: "Waiting for approval" cut to "Waiting for ap…"
        // says nothing. The cell grows to hold it instead.
        whiteSpace: "nowrap",
      }}
    >
      <span
        aria-hidden
        style={{ width: 6, height: 6, borderRadius: "50%", flex: "none", background: t.fg }}
      />
      {label ?? status}
    </Box>
  );
}

/**
 * A yes or a no on a list row: the word, with a check for yes and a dash for no, so a column of flags can be
 * scanned without reading every word. Not the dot of a status pill, since a flag is not a state, and neither is
 * coloured, since not every flag is good news when set.
 */
export function YesNo({ value }: { value: boolean }) {
  const t = useT();
  // A flag is not a state: a check for yes and a dash for no, never the dot the status pills use.
  return (
    <Box
      component="span"
      data-yes-no={value ? "yes" : "no"}
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 6,
        color: value ? "var(--bb-ink-2)" : "var(--bb-dim)",
      }}
    >
      {value ? (
        <IconCheck size={14} stroke={2} aria-hidden style={{ flex: "none" }} />
      ) : (
        <IconMinus
          size={14}
          stroke={2}
          aria-hidden
          style={{ flex: "none", color: "var(--bb-faint)" }}
        />
      )}
      {value ? t("common.yes") : t("common.no")}
    </Box>
  );
}

/** Neutral grey tag — record ids, "Updated 2 days ago", scope labels. */
export function MetaTag({ children, mono = false }: { children: ReactNode; mono?: boolean }) {
  return (
    <Box
      style={{
        fontSize: mono ? 11 : 12,
        fontFamily: mono ? "var(--bb-mono)" : undefined,
        padding: "4px 9px",
        borderRadius: 7,
        background: "var(--bb-surface-sunken)",
        color: "var(--bb-text)",
      }}
    >
      {children}
    </Box>
  );
}

/**
 * Marks a screen that still runs on local fixtures rather than the API.
 *
 * The surface is being wired resource by resource, so at any moment some screens
 * read real records and some do not. Without a mark they are indistinguishable,
 * and a demo of fixture data reads as working software. Deliberately quiet — it
 * is a note to whoever is building, not a warning to whoever is looking.
 *
 * Remove the badge from an entry once its screen is wired; when none remain,
 * delete this component.
 */
export function DraftBadge() {
  const t = useT();
  return (
    <Box
      component="span"
      title={t("inputs.draft.hint")}
      style={{
        flex: "none",
        fontFamily: "var(--bb-mono)",
        fontSize: 8.5,
        lineHeight: 1,
        letterSpacing: "0.06em",
        textTransform: "uppercase",
        padding: "2.5px 4.5px",
        borderRadius: 4,
        border: "1px solid var(--bb-border)",
        color: "var(--bb-faint)",
      }}
    >
      {t("inputs.draft.badge")}
    </Box>
  );
}

// ── Cards ───────────────────────────────────────────────────────────────────

/**
 * The sunken strip a card or a dialog parks its actions on.
 *
 * One declaration rather than four: the dialogs, the command palette, and the
 * cards below all draw this same band, and a strip whose tint and hairline were
 * restated at each site would drift the moment one of them was nudged.
 *
 * It carries its own bottom corners because it always runs flush to the edges
 * of a rounded surface. Clipping the parent instead would be the usual fix, but
 * a modal's content pane needs its overflow for scrolling.
 */
export const footerBand: CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: 10,
  padding: "11px 16px",
  background: "var(--bb-surface-sunken)",
  borderTop: "1px solid var(--bb-rule)",
  borderRadius: "0 0 var(--bb-r-card) var(--bb-r-card)",
};

/**
 * Inside one sheet (the record inspector) a Panel is a section of that sheet:
 * no card of its own, a rule above it, the sheet's own padding. Sections
 * written as Panels (the context pane's, a resource's own) read as one
 * document there without being written twice.
 */
export const PanelSheet = createContext(false);

/**
 * The standard white bordered surface. `tone="alt"` is the warm sunken variant
 * the design uses for explanatory side panels; `flush` drops the padding so a
 * table can run edge to edge.
 */
export function Panel({
  children,
  tone = "surface",
  p = 20,
  flush = false,
  fill = false,
  footer,
  ...rest
}: {
  children: ReactNode;
  tone?: "surface" | "alt";
  p?: number | string;
  flush?: boolean;
  /**
   * Take the full height of the container. For a footered card in a grid this
   * is what puts the foot ON the foot: the row stretches every card to match
   * the tallest, and without it the band sits directly under short content
   * with the leftover space below it, so a shelf of cards has its switches at
   * four different heights.
   *
   * A percentage height against an auto-height parent resolves to auto, so
   * this is inert anywhere the container has no height of its own.
   */
  fill?: boolean;
  /** Actions band across the card's foot. Two children read as left/right. */
  footer?: ReactNode;
} & Omit<PaperProps, "children" | "p">) {
  const sheet = useContext(PanelSheet);
  const skin = {
    background: tone === "alt" ? "var(--bb-surface-alt)" : "var(--bb-surface)",
    borderColor: "var(--bb-border)",
  };
  // The footered card is a separate branch on purpose. Giving every Panel the
  // wrapper below would move its padding off the Paper and onto an inner box,
  // and the cards already on screen would reflow for a feature none of them
  // asked for.
  if (footer) {
    return (
      <Paper
        radius="xl"
        withBorder
        p={0}
        style={{
          ...skin,
          overflow: "hidden",
          ...(fill ? { display: "flex", flexDirection: "column", height: "100%" } : null),
        }}
        {...rest}
      >
        <Box p={flush ? 0 : p} style={fill ? { flex: 1 } : undefined}>
          {children}
        </Box>
        <Box style={footerBand}>{footer}</Box>
      </Paper>
    );
  }
  if (sheet) {
    return (
      <Box
        px={20}
        py={16}
        style={{ borderTop: "1px solid var(--bb-rule)", overflow: flush ? "hidden" : undefined }}
      >
        {children}
      </Box>
    );
  }
  return (
    <Paper
      radius="xl"
      withBorder
      p={flush ? 0 : p}
      style={{
        ...skin,
        overflow: flush ? "hidden" : undefined,
        ...(fill ? { height: "100%" } : null),
      }}
      {...rest}
    >
      {children}
    </Paper>
  );
}

/** Panel header: a title, an optional subtitle, and optional trailing content. */
export function PanelHeader({
  title,
  sub,
  action,
}: {
  title: ReactNode;
  sub?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <Group justify="space-between" align={sub ? "flex-start" : "center"} wrap="nowrap" gap="md">
      <Box style={{ minWidth: 0 }}>
        <Title order={3} fz={16} fw={600}>
          {title}
        </Title>
        {sub ? (
          <Text fz={13} c="var(--bb-dim)" mt={2}>
            {sub}
          </Text>
        ) : null}
      </Box>
      {action ? <Box style={{ flex: "none" }}>{action}</Box> : null}
    </Group>
  );
}

/** KPI tile: mono eyebrow, a large number, and a caption. */
export function StatCard({
  label,
  value,
  meta,
  valueColor,
}: {
  label: string;
  value: string;
  meta?: string;
  valueColor?: string;
}) {
  return (
    <Panel p={16} radius="lg">
      <Eyebrow>{label}</Eyebrow>
      <Text fz={24} fw={600} mt={8} c={valueColor} style={{ letterSpacing: "-0.02em" }}>
        {value}
      </Text>
      {meta ? (
        <Text fz={12} c="var(--bb-dim)" mt={2}>
          {meta}
        </Text>
      ) : null}
    </Panel>
  );
}

// ── Rows ────────────────────────────────────────────────────────────────────

/**
 * A row in one of the design's many hairline-separated lists. The rule sits on
 * top so a list reads as separated rather than boxed, matching the canvas.
 */
export function ListRow({
  children,
  onClick,
  first = false,
  py = 13,
  bottomRule = false,
}: {
  children: ReactNode;
  onClick?: () => void;
  /** Suppresses the top rule on the first row of a list. */
  first?: boolean;
  py?: number;
  /** Use a bottom rule instead — the design mixes both depending on the block. */
  bottomRule?: boolean;
}) {
  const rule = "1px solid var(--bb-rule-soft)";
  const style: React.CSSProperties = {
    paddingTop: py,
    paddingBottom: py,
    borderTop: bottomRule || first ? undefined : rule,
    borderBottom: bottomRule ? rule : undefined,
    cursor: onClick ? "pointer" : undefined,
  };
  if (!onClick) return <Box style={style}>{children}</Box>;
  return (
    <UnstyledButton
      component="div"
      onClick={onClick}
      style={{ ...style, display: "block", width: "100%", textAlign: "left" }}
    >
      {children}
    </UnstyledButton>
  );
}

/** The "Open" / "View all →" inline affordance. */
export function InlineLink({
  children,
  onClick,
  c,
  fz = 13,
}: {
  children: ReactNode;
  onClick?: () => void;
  c?: string;
  /** Links inside a heading or a tray sit larger than an inline one. */
  fz?: number;
}) {
  return (
    <Text
      component="span"
      className="bb-link"
      fz={fz}
      c={c}
      style={{ flex: "none", whiteSpace: "nowrap" }}
      onClick={(e) => {
        e.stopPropagation();
        onClick?.();
      }}
    >
      {children}
    </Text>
  );
}

// ── Empty state ─────────────────────────────────────────────────────────────

/**
 * What a place holds when it holds nothing: a small icon tile, a title naming what goes here, one sentence on
 * how it gets there, and at most one primary action.
 *
 * It sizes to the place it sits in, never to a wide table: a centred column of at most 420px, and 320px when
 * `compact` (a card, a drawer, a side pane). `action` is the one action; `actions` is kept for older callers
 * that pass a group. `hatch` is kept for older callers and ignored.
 */
export function EmptyState({
  title,
  body,
  action,
  actions,
  icon: Icon = IconInbox,
  art = "empty",
  compact = false,
  py,
}: {
  title: string;
  body?: string;
  /** The one thing to do about it: a filled button, or a link. */
  action?: ReactNode;
  actions?: ReactNode;
  icon?: ComponentType<{ size?: number | string; stroke?: number }>;
  /** Which product drawing stands over it when the product gave one (`setStateArt`): `empty` (the default), or
   *  `noResults` for a search or filter that found nothing. Without one, `icon` is drawn. */
  art?: StateArtKind;
  /** The small form, for a card, a drawer or a side pane. */
  compact?: boolean;
  hatch?: { w?: number; h?: number };
  py?: number;
}) {
  const doing = action ?? actions;
  return (
    <div
      className={empty.empty}
      data-size={compact ? "compact" : "default"}
      style={py === undefined ? undefined : { paddingBlock: py }}
    >
      <StateArt
        kind={art}
        place={compact ? "compact" : "area"}
        fallback={
          <div aria-hidden className={empty.emptyMark}>
            <Icon size={compact ? 16 : 18} stroke={1.6} />
          </div>
        }
      />
      <p className={empty.emptyTitle}>{title}</p>
      {body ? <p className={empty.emptyBody}>{body}</p> : null}
      {doing ? <div className={empty.emptyActions}>{doing}</div> : null}
    </div>
  );
}

// ── Layout helpers ──────────────────────────────────────────────────────────

/**
 * The design's recurring "content + 272px rail" split. The rail drops below the
 * content when the column it sits in is narrow (a record panel beside the screen
 * narrows it as much as a small window does) rather than squeezing, and can be
 * omitted entirely.
 */
export function RailLayout({ children, rail }: { children: ReactNode; rail?: ReactNode }) {
  if (!rail) return <>{children}</>;
  return (
    // The host is the measured column; `.bb-rail` inside it answers to its width (tokens.css).
    <Box className="bb-rail-host">
      <Box className="bb-rail">
        <Box style={{ minWidth: 0 }}>{children}</Box>
        <Box style={{ minWidth: 0 }}>{rail}</Box>
      </Box>
    </Box>
  );
}

/** Auto-fitting card grid — the design's standard responsive tile behaviour. */
export function AutoGrid({
  children,
  min = 150,
  gap = 10,
}: {
  children: ReactNode;
  min?: number;
  gap?: number;
}) {
  return (
    <Box
      style={{
        display: "grid",
        gap,
        gridTemplateColumns: `repeat(auto-fit, minmax(${min}px, 1fr))`,
      }}
    >
      {children}
    </Box>
  );
}
