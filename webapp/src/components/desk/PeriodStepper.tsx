import { ActionIcon, Group, Text } from "@mantine/core";
import { useT } from "@/lib/i18n";

/**
 * Previous · the period · next. The one way a desk screen moves through time,
 * so the arrows sit in the same place and read the same on every screen.
 */
export function PeriodStepper({
  label,
  onPrev,
  onNext,
  prevDisabled = false,
  nextDisabled = false,
  unit,
}: {
  /** Omit where the period is already the heading — the arrows alone then. */
  label?: string;
  onPrev: () => void;
  onNext: () => void;
  prevDisabled?: boolean;
  nextDisabled?: boolean;
  /** What one step is, for the arrows' names: "month", "day". */
  unit?: string;
}) {
  const t = useT();
  const step = unit ?? t("inputs.period.month");
  return (
    <Group gap={label ? 8 : 4} wrap="nowrap">
      <ActionIcon
        variant="default"
        size={28}
        onClick={onPrev}
        disabled={prevDisabled}
        aria-label={t("inputs.period.previous", { unit: step })}
      >
        ‹
      </ActionIcon>
      {label ? (
        <Text fz={14} fw={600} miw={120} ta="center" style={{ letterSpacing: "-0.01em" }}>
          {label}
        </Text>
      ) : null}
      <ActionIcon
        variant="default"
        size={28}
        onClick={onNext}
        disabled={nextDisabled}
        aria-label={t("inputs.period.next", { unit: step })}
      >
        ›
      </ActionIcon>
    </Group>
  );
}
