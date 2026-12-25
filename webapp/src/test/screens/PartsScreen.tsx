import { Button } from "@mantine/core";
import { useState } from "react";
import { MinorMoneyInput } from "@/components/form/MinorMoneyInput";
import { Card } from "@/components/page/Card";
import { Lock, Locked } from "@/components/page/Locked";
import { Page } from "@/components/page/Page";
import { StepBar } from "@/components/page/StepBar";
import {
  groupTimeline,
  Timeline,
  type TimelineEntry,
  type TimelineItem,
} from "@/components/page/Timeline";
import { StatusPill } from "@/components/primitives";
import { formatMinor } from "@/lib/minorMoney";

/**
 * A screen that shows the richer timeline, the locked wrapper and the minor-unit money input on the skeleton's
 * own words, for a person looking at the parts and for a test to render. Not a route of the app: it is opened by
 * `fixtures.html` in the dev server (`pnpm dev`, then `/fixtures.html`), which `vite build` does not include.
 *
 * Every word and amount is invented; nothing here belongs to a product.
 */

const history: TimelineEntry[] = [
  { key: "up-2", title: "Delivered", state: "upcoming", at: "About 22 Nov" },
  { key: "up-1", title: "Out for delivery", state: "upcoming", at: "About 21 Nov" },
  {
    key: "now",
    title: "Packed",
    state: "current",
    turn: "self",
    at: "10:42",
    actor: "Alex Morgan",
    note: "Waiting for a courier pickup",
  },
  {
    key: "paid",
    title: "Payment received",
    state: "done",
    at: "20 Nov, 08:55",
    amount: formatMinor(196_000_00, { currency: "USD", locale: "en-US" }),
    badge: <StatusPill status="Paid" />,
  },
  {
    key: "undo",
    title: "Address changed",
    state: "undone",
    at: "19 Nov, 17:20",
    actor: "Sam Lee",
    note: "Taken back by the buyer",
  },
  { key: "placed", title: "Order placed", state: "done", at: "19 Nov, 09:14", actor: "Sam Lee" },
  { key: "gap", title: "Earlier events", state: "gap", note: "Could not be loaded" },
];

const day = (e: TimelineEntry): string | null =>
  e.key === "now" || e.key === "paid"
    ? "20 Nov"
    : e.key === "undo" || e.key === "placed"
      ? "19 Nov"
      : null;

/** The upcoming entries under their own heading, the line for now, then the past by day. */
const grouped: TimelineItem[] = [
  { key: "part-upcoming", divider: "Upcoming" },
  ...history.filter((e) => e.state === "upcoming"),
  { key: "part-now", divider: "Now", now: true },
  ...groupTimeline(
    history.filter((e) => e.state !== "upcoming"),
    day,
  ),
];

export function PartsScreen({ role = "member" }: { role?: "member" | "owner" }) {
  const [fee, setFee] = useState<number | null>(1_500_000);
  const [price, setPrice] = useState<number | null>(1250);
  const [euro, setEuro] = useState<number | null>(123_450);
  const [capped, setCapped] = useState<number | null>(25_000);
  const [rupiah, setRupiah] = useState<number | null>(19_600_050);
  const owner = role === "owner";

  return (
    <Page title="Parts" sub="Timeline, lock and minor-unit money" width="wide">
      <Card
        title="Timeline"
        description="Grouped by day, with a dotted thread, states, actor and amount"
      >
        <Timeline label="Order history" connector="dotted" entries={grouped} />
      </Card>

      <Card title="Timeline, as it was" description="No new prop: the plain thread of dots">
        <Timeline
          label="Plain history"
          entries={[
            { key: "2", title: "Shipped", at: "14 Nov", note: "Carrier pickup", tone: "good" },
            { key: "1", title: "Placed", at: "13 Nov" },
          ]}
        />
      </Card>

      <Card title="Step strip" description="Per-step states, framed in a well; compact below">
        <StepBar
          label="Progress"
          framed
          steps={[
            { key: "a", label: "Paid", state: "done", at: "20 Nov" },
            { key: "b", label: "Packed", state: "current", at: "10:42" },
            { key: "c", label: "Shipped", state: "upcoming" },
            { key: "d", label: "Arrived", state: "upcoming" },
          ]}
        />
        <div style={{ height: 12 }} />
        <StepBar
          label="Progress, failed"
          framed
          compact
          steps={[
            { key: "a", label: "Paid", state: "done" },
            { key: "b", label: "Packed", state: "done" },
            { key: "c", label: "Shipped", state: "failed" },
            { key: "d", label: "Arrived", state: "upcoming" },
          ]}
        />
        <div style={{ height: 12 }} />
        <StepBar
          label="As ever"
          current={1}
          steps={[
            { key: "a", label: "Placed", at: "13 Nov" },
            { key: "b", label: "Paid", at: "13 Nov" },
            { key: "c", label: "Shipped" },
          ]}
        />
      </Card>

      <Card
        title="Lock"
        description={`Seen as ${role}. A control and a section kept in place, locked, with the reason.`}
      >
        <div
          style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 16 }}
        >
          <Locked locked={!owner} reason="Only an owner can refund">
            {(lock) => (
              <Button variant="default" {...lock}>
                Refund
              </Button>
            )}
          </Locked>
          <Locked locked={!owner} reason="Payout details are for owners">
            <MinorMoneyInput
              label="Payout minimum"
              currency="USD"
              locale="en-US"
              value={50_000}
              onChange={() => {}}
            />
            <Button variant="default">Save</Button>
          </Locked>
          <Lock reason="Standalone sentence with the glyph" />
        </div>
      </Card>

      <Card
        title="Minor-unit money"
        description="The value is an integer count of minor units; the field shows what each currency writes"
      >
        <div
          style={{
            display: "grid",
            gap: 16,
            gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
          }}
        >
          <div>
            <MinorMoneyInput
              label="Shipping fee (rupiah, 100 sen to the unit)"
              currency="IDR"
              locale="id-ID"
              value={fee}
              onChange={setFee}
            />
            <code data-testid="fee">{String(fee)}</code>
          </div>
          <div>
            <MinorMoneyInput
              label="Price (dollars)"
              currency="USD"
              locale="en-US"
              value={price}
              onChange={setPrice}
            />
            <code data-testid="price">{String(price)}</code>
          </div>
          <div>
            <MinorMoneyInput
              label="Price (euros, symbol after)"
              currency="EUR"
              locale="de-DE"
              value={euro}
              onChange={setEuro}
            />
            <code data-testid="euro">{String(euro)}</code>
          </div>
          <div>
            <MinorMoneyInput
              label="Discount cap ($5 to $100, flagged)"
              currency="USD"
              locale="en-US"
              min={500}
              max={10_000}
              clampBehavior="none"
              value={capped}
              onChange={setCapped}
            />
            <code data-testid="capped">{String(capped)}</code>
          </div>
          <div>
            <MinorMoneyInput
              label="A rupiah amount with hundredths"
              currency="IDR"
              locale="id-ID"
              value={rupiah}
              onChange={setRupiah}
            />
            <code data-testid="rupiah">{String(rupiah)}</code>
          </div>
        </div>
      </Card>
    </Page>
  );
}
