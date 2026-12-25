import { Button } from "@mantine/core";
import { EmptyState, StatusPill } from "@/components/primitives";
import type { PeopleInvitation } from "@/lib/api/adapters/types";
import { formatDate, formatRelative } from "@/lib/format";
import { useLocale, useT } from "@/lib/i18n";
import { getPeople, roleLabel } from "./config";
import s from "./people.module.css";
import { resendWaitMinutes } from "./rules";

function InvitationRow({
  invitation,
  now,
  mayInvite,
  mayRevoke,
  busy,
  onResend,
  onRevoke,
}: {
  invitation: PeopleInvitation;
  now: number;
  mayInvite: boolean;
  mayRevoke: boolean;
  busy: boolean;
  onResend: () => void;
  onRevoke: () => void;
}) {
  const t = useT();
  const language = useLocale();
  const wait = resendWaitMinutes(invitation, now, getPeople().resendCooldownMinutes);
  const reminder = getPeople().shareReminder?.(invitation, { language }) ?? null;
  const pending = invitation.state === "pending";
  return (
    <li className={`${s.row} ${s.invitationRow}`} data-invitation={invitation.id}>
      <div className={s.who}>
        <div className={s.name}>
          <span>{invitation.email}</span>
          <StatusPill
            status={invitation.state}
            tone={pending ? "info" : "warn"}
            label={pending ? t("people.invitation.pending") : t("people.invitation.expired")}
          />
        </div>
        {invitation.invitedBy?.name ? (
          <div className={s.email}>
            {t("people.invitation.by", { name: invitation.invitedBy.name })}
          </div>
        ) : null}
      </div>
      <div className={s.roleCell}>
        <span className={s.role}>{roleLabel(invitation.role, language)}</span>
      </div>
      <div className={`${s.meta} ${s.metaCell}`}>
        {invitation.sentAt ? (
          <div>{t("people.invitation.sent", { when: formatRelative(invitation.sentAt) })}</div>
        ) : null}
        <div>
          {pending
            ? t("people.invitation.validUntil", { date: formatDate(invitation.expiresAt) })
            : t("people.invitation.expiredOn", { date: formatDate(invitation.expiresAt) })}
        </div>
      </div>
      <div className={`${s.actions} ${s.invitationActions}`}>
        {reminder && pending ? (
          <Button
            component="a"
            href={reminder.href}
            target="_blank"
            rel="noopener noreferrer"
            variant="default"
            size="xs"
          >
            {reminder.label}
          </Button>
        ) : null}
        {mayInvite ? (
          <Button
            variant="default"
            size="xs"
            disabled={wait > 0 || busy}
            onClick={onResend}
            title={wait > 0 ? t("people.invitation.resendWait", { minutes: wait }) : undefined}
          >
            {wait > 0
              ? t("people.invitation.resendWait", { minutes: wait })
              : t("people.invitation.resend")}
          </Button>
        ) : null}
        {mayRevoke ? (
          <Button variant="subtle" color="red" size="xs" disabled={busy} onClick={onRevoke}>
            {t("people.invitation.revoke")}
          </Button>
        ) : null}
      </div>
    </li>
  );
}

export function InvitationsList({
  invitations,
  now,
  mayInvite,
  mayRevoke,
  busy,
  onResend,
  onRevoke,
}: {
  invitations: readonly PeopleInvitation[];
  now: number;
  mayInvite: boolean;
  mayRevoke: boolean;
  busy: boolean;
  onResend: (invitation: PeopleInvitation) => void;
  onRevoke: (invitation: PeopleInvitation) => void;
}) {
  const t = useT();
  if (invitations.length === 0) {
    return (
      <EmptyState
        compact
        title={t("people.invitations.empty")}
        body={t("people.invitations.emptyBody")}
      />
    );
  }
  return (
    <ul className={s.list} aria-label={t("people.tab.invitations")}>
      {invitations.map((invitation) => (
        <InvitationRow
          key={invitation.id}
          invitation={invitation}
          now={now}
          mayInvite={mayInvite}
          mayRevoke={mayRevoke}
          busy={busy}
          onResend={() => onResend(invitation)}
          onRevoke={() => onRevoke(invitation)}
        />
      ))}
    </ul>
  );
}
