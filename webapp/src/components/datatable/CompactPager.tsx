import { Button, Text } from "@mantine/core";
import { useT } from "@/lib/i18n";

/**
 * A list footer for a narrow list: "Previous · 1–25 of 80 · Next" on one line that never wraps. The wide
 * footer (rows per page, the total, the page buttons) takes two rows on a phone; this keeps the two moves a
 * thumb needs and the range between them.
 */
export function CompactPager({
  range,
  canPrev,
  canNext,
  onPrev,
  onNext,
  busy,
}: {
  range: string;
  canPrev: boolean;
  canNext: boolean;
  onPrev: () => void;
  onNext: () => void;
  busy?: boolean;
}) {
  const t = useT();
  return (
    <div className="bb-compact-pager" data-compact-pager>
      <Button
        variant="default"
        h={40}
        px={14}
        onClick={onPrev}
        disabled={!canPrev || busy}
        style={{ flex: "none" }}
      >
        {t("common.previous")}
      </Button>
      <Text size="sm" c="dimmed" ta="center" truncate style={{ flex: 1, minWidth: 0 }}>
        {range}
      </Text>
      <Button
        variant="default"
        h={40}
        px={14}
        onClick={onNext}
        disabled={!canNext || busy}
        style={{ flex: "none" }}
      >
        {t("common.next")}
      </Button>
    </div>
  );
}
