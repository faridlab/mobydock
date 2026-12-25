import { Button } from "@mantine/core";
import type { ReactNode } from "react";
import { useT } from "@/lib/i18n";

/**
 * The desk's call-to-action vocabulary. Every button on a desk screen is one
 * of these, so the same intent always looks the same wherever it appears:
 *
 * - `PrimaryCta` — the ONE filled action of a region (a band, a drawer foot).
 *   A region never carries two; the second-best thing to do is a quiet button.
 * - `CreateCta` — the filled "New …" in a card head, beside what it adds to.
 * - `LinkCta` — a door to another screen, read as "Where →". Quiet, and never
 *   nested inside another button.
 * - `RowCta` — an action on one row: "Edit", "Month".
 * - `ApproveCta` / `SendBackCta` — a verdict, always as the pair, Send back
 *   first so the destructive-looking one is never under the pointer by habit.
 * - `RemoveCta` — deleting a record, on the far left of a drawer foot, away
 *   from Save.
 *
 * Buttons keep the 10px control radius; a pill is a filter, not an action.
 */

type Props = {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  loading?: boolean;
  title?: string;
  /** An icon before the label. */
  leftSection?: ReactNode;
};

export function PrimaryCta({ children, ...p }: Props) {
  return (
    <Button size="xs" fz="sm" {...p}>
      {children}
    </Button>
  );
}

export function CreateCta({ children, ...p }: Props) {
  return (
    <Button size="compact-sm" {...p}>
      {children}
    </Button>
  );
}

export function LinkCta({ children, ...p }: Props) {
  return (
    <Button size="compact-sm" variant="default" fw={500} {...p}>
      {children} →
    </Button>
  );
}

export function RowCta({ children, ...p }: Props) {
  return (
    <Button size="compact-sm" variant="default" fw={500} {...p}>
      {children}
    </Button>
  );
}

/** The verdict pair's sizes: inline on a row, full in a drawer foot, or the
 *  decision desk's verdict bar, where the verdict is the screen's one act. */
type VerdictSize = "row" | "foot" | "desk";
const verdictSize = (v: VerdictSize) =>
  v === "desk"
    ? { size: "sm", fz: "sm" }
    : v === "foot"
      ? { size: "xs", fz: "sm" }
      : { size: "compact-sm" };

export function ApproveCta({
  children,
  size = "foot",
  ...p
}: Partial<Props> & { size?: VerdictSize }) {
  const t = useT();
  return (
    <Button color="good" {...verdictSize(size)} {...p}>
      {children ?? t("inputs.desk.approve")}
    </Button>
  );
}

/** The outlined red of a verdict against, or a removal: the tone is the warning. */
const BAD = {
  "--button-color": "var(--bb-bad)",
  "--button-bd": "1px solid var(--bb-bad-edge)",
  "--button-hover": "var(--bb-bad-wash)",
  "--button-hover-color": "var(--bb-bad)",
} as React.CSSProperties;

export function SendBackCta({
  children,
  size = "foot",
  ...p
}: Partial<Props> & { size?: VerdictSize }) {
  const t = useT();
  return (
    // Button draws from these variables, so the hover follows the tone too.
    <Button variant="default" {...verdictSize(size)} fw={500} style={BAD} {...p}>
      {children ?? t("inputs.desk.sendBack")}
    </Button>
  );
}

/** Remove a record — kept on the far side of a drawer foot from Save. */
export function RemoveCta({ children, ...p }: Props) {
  return (
    <Button variant="default" size="xs" fz="sm" fw={500} style={BAD} {...p}>
      {children}
    </Button>
  );
}
