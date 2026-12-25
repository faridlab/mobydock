import { Anchor, Button, Code } from "@mantine/core";
import { IconCloudOff, IconRefresh } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { type FriendlyError, friendlyError } from "@/lib/api/friendlyError";
import { useT } from "@/lib/i18n";
import { markErrorShown } from "./failedReads";
import { Card } from "./page/Card";
import s from "./page/page.module.css";
import { StateArt, type StateArtKind } from "./stateArt";

/** The art a failure wears, by why it failed (`setStateArt`). */
const ART: Record<FriendlyError["kind"], StateArtKind> = {
  offline: "offline",
  denied: "forbidden",
  gone: "gone",
  failed: "error",
};

/**
 * A failed load in plain words, with the way out.
 *
 * A calm, neutral card (the one `Card`, a quiet icon tile, no red): it says what did not load, offers Try again
 * (not for a record that is gone, which says so instead), and keeps the raw message behind "Show details" so
 * support can still read it. Never shows a count or an
 * empty-list sentence — the caller renders this INSTEAD of those, because a list that failed to load is not a
 * list with nothing in it.
 */
export function LoadError({
  error,
  what,
  onRetry,
  style,
}: {
  error: unknown;
  /** What was being loaded, in the screen's words: "expense claims". */
  what: string;
  onRetry?: () => void;
  style?: React.CSSProperties;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  // Said here, so the page-level failed-reads banner does not say it again.
  useEffect(() => markErrorShown(error), [error]);
  const f = friendlyError(error, what);
  return (
    <Card role="alert" data-load-error style={style}>
      <div className={s.empty} data-size="compact">
        <StateArt
          kind={ART[f.kind]}
          place="compact"
          fallback={
            <div aria-hidden className={s.emptyMark}>
              <IconCloudOff size={16} stroke={1.6} />
            </div>
          }
        />
        <p className={s.emptyTitle}>{f.title}</p>
        <p className={s.emptyBody}>{f.body}</p>
        {(onRetry && f.retryable) || f.detail ? (
          <div className={s.emptyActions} style={{ alignItems: "center", gap: 12 }}>
            {onRetry && f.retryable ? (
              <Button
                size="sm"
                radius="xl"
                variant="default"
                leftSection={<IconRefresh size={15} stroke={1.8} />}
                onClick={onRetry}
              >
                {t("common.retry")}
              </Button>
            ) : null}
            {f.detail ? (
              <Anchor
                component="button"
                type="button"
                fz={12.5}
                c="dimmed"
                onClick={() => setOpen((v) => !v)}
              >
                {open ? t("inputs.error.hideDetails") : t("inputs.error.showDetails")}
              </Anchor>
            ) : null}
          </div>
        ) : null}
        {/* Mounted only when asked for, so a screen reader does not read the raw text either. */}
        {f.detail && open ? (
          <Code block mt={8} fz={11} style={{ textAlign: "start", width: "100%" }}>
            {f.detail}
          </Code>
        ) : null}
      </div>
    </Card>
  );
}
