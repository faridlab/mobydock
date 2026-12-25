import { Button, Group, Select, Text, UnstyledButton } from "@mantine/core";
import { IconChevronLeft, IconChevronRight } from "@tabler/icons-react";
import { type ReactNode, useCallback, useMemo, useState } from "react";
import { CompactPager } from "@/components/datatable/CompactPager";
import { useT } from "@/lib/i18n";
import {
  compactRangeLabel,
  driverFor,
  type PageResponse,
  type PagerDriver,
  type PagerState,
  rangeLabel,
} from "./paging";

/**
 * The pager seam, bound to React state and to a band that draws it.
 *
 * `paging.ts` stays React-free so the walk can be tested without mounting
 * anything; this is the thin part that holds the state and reports it.
 */
export function usePager(opts?: { pageSize?: number; cursors?: boolean }) {
  // Cursors default ON: the generated client carries after=/before= and the
  // cursor envelope, so a walk costs the same at any depth. Pass cursors:false
  // to force an offset read where a jump is genuinely needed.
  const driver: PagerDriver = useMemo(
    () => driverFor({ cursors: opts?.cursors ?? true }),
    [opts?.cursors],
  );
  const [state, setState] = useState<PagerState>(() => driver.initial(opts?.pageSize ?? 50));

  /** Feed the driver what came back. Call it once per successful load. */
  const absorb = useCallback((r: PageResponse) => setState((s) => driver.absorb(s, r)), [driver]);

  return {
    driver,
    state,
    /** What to send with the list read. */
    request: driver.request(state),
    absorb,
    next: () => setState((s) => driver.next(s)),
    prev: () => setState((s) => driver.prev(s)),
    first: () => setState((s) => driver.first(s)),
    /** Go to a page by its 0-based number. Only an offset walk can jump; a cursor walk ignores it. */
    goTo: (index: number) =>
      setState((s) => (driver.kind === "offset" ? { ...s, index: Math.max(0, index) } : s)),
    setPageSize: (n: number) => setState((s) => driver.setPageSize(s, n)),
    canNext: driver.canNext(state),
    canPrev: driver.canPrev(state),
    label: rangeLabel(state),
    /** Reset to the start. Any change to a filter, a sort or a search must call
     *  this: a cursor is only meaningful for the query that issued it. */
    reset: () => setState((s) => driver.first(s)),
  };
}

export type Pager = ReturnType<typeof usePager>;

const SIZES = ["25", "50", "100", "200"];

/**
 * The band that replaces the numbered one.
 *
 * Back and Next, never a page number — see the note on `DataTableProps.pager`.
 * The row range is stated in rows because that is the thing a person is
 * actually looking at, and the total is omitted rather than guessed when the
 * server did not count one.
 */
export function RecordPager({
  pager,
  busy,
  noun,
  withSize = true,
  compact = false,
}: {
  pager: Pager;
  busy?: boolean;
  /** What the rows are, so the footer reads "Showing 1–50 of 9,034 requests". */
  noun?: string;
  /** The rows-per-page choice here; off where the list's display settings hold it. */
  withSize?: boolean;
  /**
   * A narrow list: one row that never wraps ("Previous · 1–25 of 80 · Next"), with no rows-per-page choice and
   * no "First". `DataTable` hands this to a `pager` given as a function of its layout.
   */
  compact?: boolean;
}) {
  const t = useT();
  if (compact) {
    return (
      <CompactPager
        range={compactRangeLabel(pager.state)}
        canPrev={pager.canPrev}
        canNext={pager.canNext}
        onPrev={pager.prev}
        onNext={pager.next}
        busy={busy}
      />
    );
  }
  // "Showing 1–50 of 9,034 requests"; an empty page says "No requests".
  const range = noun ? rangeLabel(pager.state, { noun }) : pager.label;
  return (
    <>
      <Group gap="xs">
        {withSize ? (
          <>
            <Text size="sm" c="dimmed">
              {t("list.display.pageSize")}
            </Text>
            <Select
              size="xs"
              w={84}
              value={String(pager.state.pageSize)}
              data={SIZES}
              onChange={(v) => pager.setPageSize(Number(v) || 50)}
              allowDeselect={false}
              aria-label={t("list.display.pageSize")}
            />
          </>
        ) : null}
        <Text size="sm" c="dimmed">
          {range}
        </Text>
      </Group>
      <Group gap={6}>
        {pager.state.index > 1 ? (
          <Button size="xs" h={30} variant="default" onClick={pager.first} disabled={busy}>
            {t("list.pager.first")}
          </Button>
        ) : null}
        <Button
          size="xs"
          h={30}
          variant="default"
          onClick={pager.prev}
          disabled={!pager.canPrev || busy}
        >
          {t("common.previous")}
        </Button>
        <Button
          size="xs"
          h={30}
          variant="default"
          onClick={pager.next}
          disabled={!pager.canNext || busy}
        >
          {t("common.next")}
        </Button>
      </Group>
    </>
  );
}

/** The page sizes a list offers. */
export const PAGE_SIZES = SIZES;

/**
 * The page numbers a numbered footer shows, 1-based, with `null` for a gap: the first and last page always, and the
 * pages around the current one. Seven or fewer pages show every number.
 */
export function pageNumbers(current: number, count: number): (number | null)[] {
  if (count <= 7) return Array.from({ length: count }, (_, i) => i + 1);
  const shown = new Set([1, count, current - 1, current, current + 1]);
  if (current <= 3) for (const n of [2, 3, 4]) shown.add(n);
  if (current >= count - 2) for (const n of [count - 3, count - 2, count - 1]) shown.add(n);
  const sorted = [...shown].filter((n) => n >= 1 && n <= count).sort((a, b) => a - b);
  const out: (number | null)[] = [];
  for (const n of sorted) {
    const prev = out[out.length - 1];
    if (typeof prev === "number" && n - prev > 1) out.push(null);
    out.push(n);
  }
  return out;
}

/**
 * The numbered footer (`ListLook.pagination: "numbered"`): "Showing 1–10 of 24 categories" on the left, and on the
 * right previous, the page numbers (the current one filled) and next. It needs an offset walk and a counted total;
 * without a total it shows previous and next only. A narrow list keeps the compact one-row pager.
 */
export function NumberedPager({
  pager,
  busy,
  noun,
  compact = false,
}: {
  pager: Pager;
  busy?: boolean;
  noun?: string;
  compact?: boolean;
}) {
  const t = useT();
  if (compact) return <RecordPager pager={pager} busy={busy} compact />;
  const total = pager.state.last?.total;
  const count = total == null ? 0 : Math.max(1, Math.ceil(total / pager.state.pageSize));
  const current = pager.state.index + 1;
  const range = noun ? rangeLabel(pager.state, { noun }) : pager.label;
  const step = (label: string, icon: ReactNode, onClick: () => void, disabled: boolean) => (
    <UnstyledButton
      className="bb-page-btn"
      aria-label={label}
      onClick={onClick}
      disabled={disabled || busy}
      data-disabled={disabled || busy || undefined}
    >
      {icon}
    </UnstyledButton>
  );
  return (
    <>
      <Text size="sm" c="dimmed">
        {range}
      </Text>
      <Group gap={6} data-numbered-pager>
        {step(t("common.previous"), <IconChevronLeft size={16} />, pager.prev, !pager.canPrev)}
        {pager.driver.kind === "offset" && count > 1
          ? pageNumbers(current, count).map((n, i) =>
              n === null ? (
                // biome-ignore lint/suspicious/noArrayIndexKey: a gap has no identity of its own
                <Text key={`gap-${i}`} size="sm" c="dimmed" px={2}>
                  …
                </Text>
              ) : (
                <UnstyledButton
                  key={n}
                  className="bb-page-btn"
                  data-current={n === current || undefined}
                  aria-current={n === current ? "page" : undefined}
                  aria-label={t("list.pager.page", { page: n })}
                  disabled={busy}
                  onClick={() => pager.goTo(n - 1)}
                >
                  {n}
                </UnstyledButton>
              ),
            )
          : null}
        {step(t("common.next"), <IconChevronRight size={16} />, pager.next, !pager.canNext)}
      </Group>
    </>
  );
}
