import { ActionIcon, Button, Menu } from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";
import { IconDots } from "@tabler/icons-react";
import { type ReactNode, useId, useState } from "react";
import { useT } from "@/lib/i18n";
import { useReportFloatingBar } from "@/shell/floatingBars";
import { useHideTabBar } from "@/shell/tabBar";
import { useWidth } from "../save/useWidth";
import s from "./page.module.css";

export interface BarAction {
  label: string;
  onClick?: () => void;
  /** `submit` for a bar that saves a form it is not inside of: pair it with `form`. */
  type?: "button" | "submit";
  form?: string;
  loading?: boolean;
  disabled?: boolean;
  /**
   * Looks held back and says so to assistive technology, yet still takes a press: for a button that, pressed,
   * shows why it cannot act yet. Its `onClick` is then that explanation.
   */
  held?: boolean;
}

/** The attributes of a held button: Mantine draws `data-disabled` as disabled but lets the click through. */
const heldProps = (action: BarAction) =>
  action.held ? { "data-disabled": true, "aria-disabled": true } : {};

export interface BarMoreItem {
  label: string;
  onClick: () => void;
  disabled?: boolean;
}

/** The widest a window can be and still count as a phone. */
export const PHONE_QUERY = "(max-width: 639px)";

/**
 * The width of its own room (not the window's) under which a bar on a wide screen stacks its summary above its
 * buttons, and lets the buttons wrap, so a page squeezed by a side panel never gets a one-word summary column or
 * a button past the bar's edge.
 */
export const BAR_STACKS_BELOW = 560;

/**
 * The bar a page's main action lives in. On a phone it is pinned to the foot of the screen, above the home
 * indicator, with the primary action as a full-width pill 48px tall, an optional secondary beside it and an
 * optional "⋯" menu for the rest. On a wide screen it is not pinned: it sits inline at the foot of the page,
 * right-aligned, at the buttons' normal size.
 *
 * `summary` is a short line for the left of the wide bar (a total, "3 changes"); a phone has no room for it.
 * A shell with a bottom tab bar sets the CSS variable `--bb-bottom-inset` to that bar's height, and this one
 * rests on it. The page keeps a 16px side gutter, which the pinned bar spans edge to edge.
 *
 * `alternate` is a second committing action for a bar that offers two ways to save; it stands next to the
 * primary, after `secondary`.
 *
 * `pinned` keeps the bar in view at every width, for a bar that comes and goes with what it is about (the save
 * bar): on a wide screen it floats at the foot of the content column as a rounded strip, and on a phone the
 * summary stays, on its own line above the buttons.
 *
 * Off a phone the layout follows the bar's own width: under `BAR_STACKS_BELOW` (a page with a record panel
 * beside it, a narrow window) the summary takes its own line above the buttons, which wrap rather than overflow.
 * It is exposed as `data-narrow`.
 */
export function StickyActionBar({
  primary,
  secondary,
  alternate,
  more,
  summary,
  pinned = false,
  ...rest
}: {
  primary: BarAction;
  secondary?: BarAction;
  /** A second way to commit, a neutral pill just before the primary ("Save as draft" beside "Save and show"). */
  alternate?: BarAction;
  more?: BarMoreItem[];
  summary?: ReactNode;
  pinned?: boolean;
} & Omit<React.HTMLAttributes<HTMLDivElement>, "children">) {
  const t = useT();
  // Read at once, not after the first paint, so a phone never flashes the wide bar.
  const phone = useMediaQuery(PHONE_QUERY, false, { getInitialValueInEffect: false });
  const mode = phone ? "sticky" : pinned ? "float" : "inline";
  const size = phone ? "lg" : "sm";
  // The bar's own width, measured before the first paint; unmeasured (zero) reads as wide.
  const [element, setElement] = useState<HTMLDivElement | null>(null);
  const width = useWidth(phone ? null : element);
  const narrow = !phone && width > 0 && width < BAR_STACKS_BELOW;
  // A bar over the foot of the screen says how tall it is, so what else sits there rises above it.
  const barId = useId();
  useReportFloatingBar(barId, element, mode !== "inline");
  // A pinned bar rests at the foot of a phone, where the tab bar comes back each time a field is left and would push
  // the bar up under a press that began on it. The tab bar steps aside for as long as the bar shows.
  useHideTabBar(barId, Boolean(phone) && pinned);

  return (
    <div
      {...rest}
      ref={setElement}
      className={s.bar}
      data-mode={mode}
      data-pinned={pinned || undefined}
      data-narrow={narrow || undefined}
    >
      {summary ? <div className={s.barSummary}>{summary}</div> : null}
      {more?.length ? (
        <Menu position="top-end" withinPortal>
          <Menu.Target>
            <ActionIcon
              variant="default"
              size={phone ? 48 : 36}
              radius="xl"
              className={s.more}
              aria-label={t("shared.actionBar.more")}
            >
              <IconDots size={18} />
            </ActionIcon>
          </Menu.Target>
          <Menu.Dropdown>
            {more.map((item) => (
              <Menu.Item key={item.label} onClick={item.onClick} disabled={item.disabled}>
                {item.label}
              </Menu.Item>
            ))}
          </Menu.Dropdown>
        </Menu>
      ) : null}
      {secondary ? (
        <Button
          variant="default"
          size={size}
          className={s.secondary}
          type={secondary.type ?? "button"}
          form={secondary.form}
          loading={secondary.loading}
          disabled={secondary.disabled}
          {...heldProps(secondary)}
          onClick={secondary.onClick}
        >
          {secondary.label}
        </Button>
      ) : null}
      {alternate ? (
        <Button
          variant="default"
          size={size}
          className={s.secondary}
          data-alternate
          type={alternate.type ?? "button"}
          form={alternate.form}
          loading={alternate.loading}
          disabled={alternate.disabled}
          {...heldProps(alternate)}
          onClick={alternate.onClick}
        >
          {alternate.label}
        </Button>
      ) : null}
      <Button
        size={size}
        className={s.primary}
        type={primary.type ?? "button"}
        form={primary.form}
        loading={primary.loading}
        disabled={primary.disabled}
        {...heldProps(primary)}
        onClick={primary.onClick}
      >
        {primary.label}
      </Button>
    </div>
  );
}
