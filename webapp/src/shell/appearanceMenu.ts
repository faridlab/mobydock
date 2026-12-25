import { IconDeviceDesktop, IconMoon, IconSun } from "@tabler/icons-react";
import { APPEARANCES, type Appearance, chooseAppearance, getAppearance } from "@/lib/appearance";
import type { Translate } from "@/lib/i18n/core";
import type { ShellMenuItem } from "./menus";

const ICONS = { system: IconDeviceDesktop, light: IconSun, dark: IconMoon } as const;

/**
 * The person's Appearance entry: a submenu of System, Light and Dark, the one in use ticked. Choosing one repaints
 * the whole interface at once and is kept in this browser (`chooseAppearance`).
 */
export function appearanceEntry(t: Translate): ShellMenuItem {
  const now: Appearance = getAppearance();
  return {
    key: "bb-appearance",
    label: t("shell.user.appearance"),
    icon: IconSun,
    children: APPEARANCES.map((appearance) => ({
      key: `bb-appearance-${appearance}`,
      label: t(`shell.user.appearance.${appearance}`),
      icon: ICONS[appearance],
      checked: appearance === now,
      action: () => chooseAppearance(appearance),
    })),
  };
}
