import { Box, Group, Text, UnstyledButton } from "@mantine/core";
import type { ReactNode } from "react";

/**
 * The design's interactive chrome: pill toggles, filter chips, segmented
 * switches, step strips, and progress bars. All keyboard-operable — the canvas
 * drew them as divs, which is fine for a mockup but not for a real app, so each
 * is a real button or has an explicit role.
 */

// ── Toggle ──────────────────────────────────────────────────────────────────

/**
 * The pill switch used by security rules and form switches. Mantine's <Switch>
 * has a different silhouette (smaller track, visible border), so this draws the
 * canvas shape directly while keeping button semantics and `aria-checked`.
 */
export function Toggle({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  /** Accessible name when the visible label sits outside the control. */
  label?: string;
}) {
  return (
    <UnstyledButton
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      style={{
        width: 36,
        height: 21,
        flex: "none",
        borderRadius: 12,
        position: "relative",
        background: checked ? "var(--bb-ink)" : "var(--bb-switch-off)",
        transition: "background 0.15s",
      }}
    >
      <Box
        style={{
          position: "absolute",
          top: 2.5,
          left: checked ? 17 : 3,
          width: 16,
          height: 16,
          borderRadius: "50%",
          background: checked ? "var(--bb-on-ink)" : "var(--bb-switch-thumb)",
          transition: "left 0.15s, background 0.15s",
        }}
      />
    </UnstyledButton>
  );
}

/** Toggle plus its label and description, as a single clickable row. */
export function ToggleRow({
  checked,
  onChange,
  label,
  desc,
  first = false,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  desc?: string;
  first?: boolean;
}) {
  return (
    <Group
      gap={14}
      wrap="nowrap"
      align="center"
      py={13}
      style={{ borderTop: first ? undefined : "1px solid var(--bb-rule-soft)" }}
    >
      <Toggle checked={checked} onChange={onChange} label={label} />
      <Box style={{ flex: 1, minWidth: 0 }}>
        <Text fz={13.5} fw={500}>
          {label}
        </Text>
        {desc ? (
          <Text fz={12} c="var(--bb-dim)">
            {desc}
          </Text>
        ) : null}
      </Box>
    </Group>
  );
}

// ── Chip ────────────────────────────────────────────────────────────────────

/**
 * A filter / view pill. Active is inverted ink, inactive is a bordered white
 * pill — the design's only selection idiom for horizontal option rows.
 */
export function Chip({
  children,
  active = false,
  onClick,
  count,
  dashed = false,
}: {
  children: ReactNode;
  active?: boolean;
  onClick?: () => void;
  /** Trailing mono count, shown dimmed. */
  count?: number | string;
  /** Dashed border marks a saved (user-created) view. */
  dashed?: boolean;
}) {
  return (
    <UnstyledButton
      onClick={onClick}
      aria-pressed={onClick ? active : undefined}
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 7,
        fontSize: 13,
        padding: "6px 13px",
        borderRadius: 20,
        cursor: onClick ? "pointer" : "default",
        background: active ? "var(--bb-ink)" : "var(--bb-surface)",
        color: active ? "var(--bb-on-ink)" : "var(--bb-text)",
        border: `1px ${dashed ? "dashed" : "solid"} ${
          active ? "var(--bb-ink)" : dashed ? "var(--bb-border-hover)" : "var(--bb-border)"
        }`,
      }}
    >
      {children}
      {count !== undefined ? (
        <Box component="span" ff="var(--bb-mono)" fz={11} style={{ opacity: 0.6 }}>
          {count}
        </Box>
      ) : null}
    </UnstyledButton>
  );
}

// ── Segmented ───────────────────────────────────────────────────────────────

/**
 * The inline segmented control (list view modes, process views, form segments).
 * Mantine's SegmentedControl animates an indicator and owns its own sizing; the
 * canvas uses a flatter, tighter shape, so this renders it directly.
 */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  labelOf,
  size = "md",
}: {
  value: T;
  onChange: (next: T) => void;
  options: readonly T[];
  /** The words shown for an option, when they are not the option itself. */
  labelOf?: (option: T) => string;
  size?: "sm" | "md";
}) {
  const pad = size === "sm" ? "5px 12px" : "6px 13px";
  return (
    <Box
      role="tablist"
      style={{
        display: "inline-flex",
        flex: "none",
        padding: 3,
        background: "var(--bb-field)",
        borderRadius: 999,
        gap: 2,
        // One row always: wrapped, a two-option switch stacks into a box that
        // reads as neither option.
        flexWrap: "nowrap",
      }}
    >
      {options.map((opt) => {
        const active = opt === value;
        return (
          <UnstyledButton
            key={opt}
            role="tab"
            aria-selected={active}
            onClick={() => onChange(opt)}
            style={{
              padding: pad,
              borderRadius: 999,
              fontSize: 12.5,
              fontWeight: active ? 500 : 400,
              whiteSpace: "nowrap",
              background: active ? "var(--bb-surface)" : "transparent",
              color: active ? "var(--bb-ink)" : "var(--bb-text)",
              boxShadow: active ? "var(--bb-shadow-raise)" : undefined,
            }}
          >
            {labelOf ? labelOf(opt) : opt}
          </UnstyledButton>
        );
      })}
    </Box>
  );
}

// ── Step strip ──────────────────────────────────────────────────────────────

export interface Step {
  label: string;
  /** 1-based index shown in the pill. */
  n: number;
}

/**
 * The horizontal numbered step strip, shared by the document lifecycle, the
 * import wizard, and onboarding. `current` is the active index (0-based);
 * anything before it reads as done.
 */
export function StepStrip({
  steps,
  current,
  onPick,
}: {
  steps: string[];
  current: number;
  onPick?: (index: number) => void;
}) {
  return (
    <Group gap={8} wrap="wrap">
      {steps.map((label, i) => {
        const active = i === current;
        const done = i < current;
        const skin = active
          ? { bg: "var(--bb-ink)", fg: "var(--bb-on-ink)", bd: "var(--bb-ink)", weight: 500 }
          : done
            ? {
                bg: "var(--bb-good-wash)",
                fg: "var(--bb-good)",
                bd: "var(--bb-good-wash)",
                weight: 400,
              }
            : {
                bg: "var(--bb-surface)",
                fg: "var(--bb-text)",
                bd: "var(--bb-border)",
                weight: 400,
              };
        return (
          <Group gap={8} wrap="nowrap" key={label}>
            <UnstyledButton
              onClick={onPick ? () => onPick(i) : undefined}
              aria-current={active ? "step" : undefined}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 7,
                padding: "5px 12px",
                borderRadius: 20,
                fontSize: 12.5,
                cursor: onPick ? "pointer" : "default",
                background: skin.bg,
                color: skin.fg,
                border: `1px solid ${skin.bd}`,
                fontWeight: skin.weight,
              }}
            >
              <Box component="span" ff="var(--bb-mono)" fz={10} style={{ opacity: 0.65 }}>
                {i + 1}
              </Box>
              {label}
            </UnstyledButton>
            {i < steps.length - 1 ? (
              <Box style={{ width: 14, height: 1, background: "var(--bb-border-strong)" }} />
            ) : null}
          </Group>
        );
      })}
    </Group>
  );
}

// ── Progress ────────────────────────────────────────────────────────────────

/** A thin track with a filled bar — job progress, report bars, form completion. */
export function Bar({
  value,
  color = "var(--bb-ink)",
  h = 6,
  track = "var(--bb-chip)",
}: {
  /** 0–100, or a CSS width for bars positioned from data. */
  value: number | string;
  color?: string;
  h?: number;
  track?: string;
}) {
  const width = typeof value === "number" ? `${Math.max(0, Math.min(100, value))}%` : value;
  return (
    <Box style={{ flex: 1, height: h, borderRadius: h / 2, background: track, overflow: "hidden" }}>
      <Box style={{ height: h, borderRadius: h / 2, background: color, width }} />
    </Box>
  );
}

/** Small mono dot used as a nav/lane marker. */
export function Dot({ color = "var(--bb-dot)", size = 6 }: { color?: string; size?: number }) {
  return (
    <Box
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        background: color,
        flex: "none",
      }}
    />
  );
}

// ── Option card ─────────────────────────────────────────────────────────────

/** The chosen tile's mark: a filled disc, either plain or carrying a tick. */
function Indicator({ selected, check }: { selected: boolean; check: boolean }) {
  return (
    <Box
      style={{
        width: 17,
        height: 17,
        flex: "none",
        marginTop: 1,
        borderRadius: "50%",
        display: "grid",
        placeItems: "center",
        border: selected ? "none" : "1px solid var(--bb-border-hover)",
        background: selected ? "var(--bb-sel)" : "transparent",
        transition: "background 0.12s, border-color 0.12s",
      }}
    >
      {selected ? (
        check ? (
          <svg width="9" height="9" viewBox="0 0 12 12" aria-hidden="true">
            <path
              d="M2.5 6.2 4.8 8.5 9.5 3.8"
              fill="none"
              style={{ stroke: "var(--bb-on-accent)" }}
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        ) : (
          <Box
            style={{ width: 6, height: 6, borderRadius: "50%", background: "var(--bb-on-accent)" }}
          />
        )
      ) : null}
    </Box>
  );
}

/**
 * A tile that stands for one choice out of a few — a plan, a field type, a
 * delivery method. The design's answer to a radio group wherever each option
 * needs a sentence of its own rather than just a label.
 *
 * Chosen state is the accent edge plus a soft halo of its wash, and the body
 * stays white: tinting the whole tile would make the option that was picked the
 * dimmest thing in the group, and the halo carries the weight instead.
 *
 * `children` render only while the tile is chosen, under a dashed rule — the
 * design's way of letting the picked option say more than the others without
 * making the group tall.
 */
export function OptionCard({
  selected,
  onSelect,
  title,
  desc,
  badge,
  trailing,
  children,
  check = false,
  disabled = false,
}: {
  selected: boolean;
  onSelect: () => void;
  title: ReactNode;
  desc?: ReactNode;
  /** Sits beside the title — "Popular", "Beta". */
  badge?: ReactNode;
  /** Right-aligned block: a price, a count, a caption. */
  trailing?: ReactNode;
  /** Detail revealed only when this tile is the chosen one. */
  children?: ReactNode;
  /** Tick instead of a dot, for a list where the choice reads as confirmed. */
  check?: boolean;
  disabled?: boolean;
}) {
  return (
    <UnstyledButton
      role="radio"
      aria-checked={selected}
      disabled={disabled}
      onClick={onSelect}
      style={{
        display: "block",
        width: "100%",
        textAlign: "left",
        padding: "12px 14px",
        borderRadius: 12,
        background: "var(--bb-surface)",
        border: `1px solid ${selected ? "var(--bb-sel)" : "var(--bb-border)"}`,
        boxShadow: selected ? "0 0 0 3px var(--bb-sel-wash)" : undefined,
        opacity: disabled ? 0.5 : undefined,
        cursor: disabled ? "not-allowed" : "pointer",
        transition: "border-color 0.12s, box-shadow 0.12s",
      }}
    >
      <Group gap={11} wrap="nowrap" align="flex-start">
        <Indicator selected={selected} check={check} />
        <Box style={{ flex: 1, minWidth: 0 }}>
          <Group gap={7} wrap="nowrap" align="center">
            <Text fz={13.5} fw={500}>
              {title}
            </Text>
            {badge}
          </Group>
          {desc ? (
            <Text fz={12} c="var(--bb-dim)" mt={2}>
              {desc}
            </Text>
          ) : null}
        </Box>
        {trailing ? <Box style={{ flex: "none", textAlign: "right" }}>{trailing}</Box> : null}
      </Group>
      {selected && children ? (
        <Box mt={12} pt={12} style={{ borderTop: "1px dashed var(--bb-border-strong)" }}>
          {children}
        </Box>
      ) : null}
    </UnstyledButton>
  );
}

/**
 * The group the tiles sit in. Present so the set announces itself as one choice
 * rather than as a run of unrelated buttons; `row` lays two or three side by
 * side, as a short either/or reads better across than down.
 */
export function OptionGroup({
  children,
  label,
  row = false,
  gap = 8,
}: {
  children: ReactNode;
  /** Accessible name for the choice, when no visible label precedes it. */
  label?: string;
  row?: boolean;
  gap?: number;
}) {
  return (
    <Box
      role="radiogroup"
      aria-label={label}
      style={{
        display: "grid",
        gap,
        gridTemplateColumns: row ? "repeat(auto-fit, minmax(160px, 1fr))" : undefined,
      }}
    >
      {children}
    </Box>
  );
}
