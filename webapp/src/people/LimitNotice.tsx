import { Button } from "@mantine/core";
import { Callout } from "@/components/page/Callout";
import type { PeopleSeats } from "@/lib/api/adapters/types";
import { useT } from "@/lib/i18n";
import { getPeople } from "./config";

/**
 * What an invitation that does not fit the seats opens in place of the form. The product may replace it
 * (`setPeople({ limitNotice })`) with its own words and a way to get more seats; the default only says that none
 * is left and that a waiting invitation holds one.
 */
export function LimitNotice({
  seats,
  pending,
  close,
}: {
  seats: PeopleSeats | null;
  pending: number;
  close: () => void;
}) {
  const t = useT();
  const custom = getPeople().limitNotice;
  if (custom) return <>{custom({ seats, pending, close })}</>;
  return (
    <>
      <Callout tone="warn">
        {seats?.limit != null ? t("people.limit.body", { limit: seats.limit }) : null}
        {pending > 0 ? <> {t("people.limit.pending")}</> : null}
      </Callout>
      <Button variant="default" onClick={close} mt={12}>
        {t("people.limit.close")}
      </Button>
    </>
  );
}
