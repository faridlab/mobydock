import { onlineManager } from "@tanstack/react-query";
import { ApiError } from "@/lib/api/client";
import { t } from "@/lib/i18n/core";

/**
 * Thrown by `assertOnline()` when a write is attempted offline. Extends
 * `ApiError` (status 0) so it flows through the existing error plumbing
 * unchanged: `toApiError` passes it through, `getErrorMessage` reads its
 * message, and the "don't retry 4xx" logic ignores it (mutations retry: 0).
 *
 * The offline posture is READ-ONLY by design (see
 * docs/plan/offline-capability/00-overview.md): no outbox, no optimistic
 * queueing — a blocked write fails fast and loudly instead of syncing later.
 */
export class OfflineError extends ApiError {
  constructor() {
    super(0, t("errors.offline"));
    this.name = "OfflineError";
  }
}

/**
 * Guard for mutation paths. TanStack's `onlineManager` is the single source of
 * online-state truth (it already drives query pause/resume and the
 * `useIsOnline` hook).
 */
export function assertOnline(): void {
  if (!onlineManager.isOnline()) throw new OfflineError();
}
