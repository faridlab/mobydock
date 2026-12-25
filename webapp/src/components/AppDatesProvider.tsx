import { DatesProvider, type DayOfWeek } from "@mantine/dates";
import { type ReactNode, useMemo } from "react";
import { firstDayOfWeek } from "@/lib/calendar";
import { useLocale } from "@/lib/i18n";

/**
 * Mounts Mantine's dates settings from the interface's language, so every date picker follows it: month and
 * weekday names, and the day the week starts on. Weekend days are drawn like any other (Mantine's default
 * paints them red, which reads as an error). Mount once, inside the `MantineProvider`; a switch of language
 * re-renders the pickers.
 */
export function AppDatesProvider({ children }: { children: ReactNode }) {
  const locale = useLocale();
  const settings = useMemo(
    () => ({ locale, firstDayOfWeek: firstDayOfWeek(locale), weekendDays: [] as DayOfWeek[] }),
    [locale],
  );
  return <DatesProvider settings={settings}>{children}</DatesProvider>;
}
