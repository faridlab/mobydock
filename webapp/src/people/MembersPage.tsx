import { Alert, Button, Group, Tabs } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconUserPlus } from "@tabler/icons-react";
import { useMemo, useState } from "react";
import { useAuth } from "@/auth/AuthProvider";
import { openConfirm } from "@/components/confirm";
import { LoadError } from "@/components/LoadError";
import { Card } from "@/components/page/Card";
import { Page } from "@/components/page/Page";
import { RowSkeleton } from "@/components/page/Skeletons";
import {
  type MemberChangeEffects,
  type PeopleAct,
  type PeopleInvitation,
  type PeopleMember,
  peopleOffers,
} from "@/lib/api/adapters/types";
import { useLocale, useT } from "@/lib/i18n";
import { getPeople, inviteRoles, peopleAdapter, roleDescription, roleLabel } from "./config";
import { HandoverDialog, type HandoverStep } from "./HandoverDialog";
import { HandoverNotice } from "./HandoverNotice";
import {
  useCancelTransfer,
  useChangeRole,
  useIncomingTransfers,
  useInvitations,
  useLeave,
  useMembers,
  useRemoveMember,
  useResend,
  useRevoke,
  useRoleCatalog,
  useTransfers,
} from "./hooks";
import { InvitationsList } from "./InvitationsList";
import { InviteDialog } from "./InviteDialog";
import { MembersList } from "./MembersList";
import { PeopleSheet } from "./PeopleSheet";
import s from "./people.module.css";
import { RolePicker } from "./RolePicker";
import { abilitiesOf, handoverCandidates, ordered, orderedMembers, peopleErrorText } from "./rules";

export type MembersTab = "members" | "invitations";

/**
 * The team: who is on the workspace with their role, when they joined and last signed in; the invitations waiting
 * with their send-again and withdraw; and the invite dialog. Which control shows follows the caller's permissions
 * and the roles the service says they may give. The page is told its state (`tab`, `invite`) and asks to change
 * it, so a router can keep both in the address (`?tab=`, `?invite=1`) and a test needs none.
 */
export function MembersPage({
  tab,
  invite,
  onTabChange,
  onInviteChange,
  now = Date.now(),
}: {
  tab: MembersTab;
  invite: boolean;
  onTabChange: (tab: MembersTab) => void;
  onInviteChange: (open: boolean) => void;
  /** The moment the send-again cool-down is counted from; the clock's, unless a test fixes it. */
  now?: number;
}) {
  const t = useT();
  const language = useLocale();
  const { user, can, logout, adopt } = useAuth();
  const team = peopleAdapter();
  const perms = team?.permissions;
  // A team API may answer only some of the calls: a control whose call is absent is never drawn.
  const offers = (act: PeopleAct) => peopleOffers(team, act);
  const members = useMembers();
  const mayInvitations = perms ? offers("invitations") && can(perms.viewInvitations) : false;
  const invitations = useInvitations(mayInvitations);
  const catalog = useRoleCatalog(Boolean(perms) && offers("roles"));
  const me = members.data?.members.find((m) => m.userId === user?.id);
  const mayStartHandover =
    Boolean(perms) &&
    offers("transfer") &&
    me?.isOwner === true &&
    (perms?.startTransfer === undefined || can(perms.startTransfer));
  const outgoing = useTransfers(
    Boolean(perms) &&
      me?.isOwner === true &&
      typeof team?.transfers === "function" &&
      (perms?.viewTransfers === undefined || can(perms.viewTransfers)),
  );
  const incoming = useIncomingTransfers(
    Boolean(perms) && offers("acceptTransfer") && me !== undefined && !me.isOwner,
  );
  const changeRole = useChangeRole();
  const remove = useRemoveMember();
  const leave = useLeave();
  const resend = useResend();
  const revoke = useRevoke();
  const cancelTransfer = useCancelTransfer();
  const [handover, setHandover] = useState<HandoverStep | null>(null);
  const [editing, setEditing] = useState<PeopleMember | null>(null);
  const [role, setRole] = useState<string | null>(null);
  const [roleProblem, setRoleProblem] = useState<string | null>(null);

  const grantable = members.data?.grantableRoles ?? [];
  const seats = members.data?.seats ?? null;
  const open = useMemo(() => ordered(invitations.data ?? []), [invitations.data]);
  const waiting = (outgoing.data ?? []).find((x) => x.state === "pending");
  const asked = (incoming.data ?? []).find((x) => x.state === "pending");
  const pendingCount = open.filter((i) => i.state === "pending").length;

  if (!perms || !user) return null;
  const mayInvite = offers("invite") && can(perms.invite);
  const ctx = {
    userId: user.id,
    mayChange: offers("changeRole") && can(perms.changeMember),
    mayRemove: offers("remove") && can(perms.removeMember),
    mayLeave: offers("leave"),
    grantableRoles: grantable,
    manageableRoles: members.data?.manageableRoles,
  };

  const seatLine = !seats
    ? null
    : (getPeople().seatSlot?.(seats) ??
      (seats.limit !== null
        ? t("people.seats", { used: seats.used, limit: seats.limit })
        : t("people.seats.unlimited", { used: seats.used })));

  function startChange(member: PeopleMember) {
    setEditing(member);
    setRole(member.role);
    setRoleProblem(null);
  }

  /** Says too when invitations the person had sent stopped working. */
  function withEffects(done: string, effects: MemberChangeEffects) {
    const count = effects.withdrawnInvitations ?? 0;
    return count > 0 ? `${done} ${t("people.withdrawnInvitations", { count })}` : done;
  }

  async function saveRole() {
    if (!editing || !role) return;
    try {
      const effects = await changeRole.mutateAsync({ memberId: editing.id, role });
      notifications.show({
        color: "teal",
        message: withEffects(
          t("people.changeRole.done", { name: editing.name, role: roleLabel(role, language) }),
          effects,
        ),
      });
      setEditing(null);
    } catch (err) {
      setRoleProblem(peopleErrorText(err, t));
    }
  }

  function askRemove(member: PeopleMember) {
    openConfirm({
      title: t("people.remove.title", { name: member.name }),
      children: t("people.remove.body", { name: member.name }),
      labels: { confirm: t("people.remove.confirm"), cancel: t("common.cancel") },
      confirmProps: { color: "red" },
      onConfirm: async () => {
        try {
          const effects = await remove.mutateAsync(member.id);
          notifications.show({
            color: "teal",
            message: withEffects(t("people.remove.done", { name: member.name }), effects),
          });
        } catch (err) {
          notifications.show({ color: "red", message: peopleErrorText(err, t) });
        }
      },
    });
  }

  function askLeave() {
    openConfirm({
      title: t("people.leave.title"),
      children: t("people.leave.body"),
      labels: { confirm: t("people.leave.confirm"), cancel: t("common.cancel") },
      confirmProps: { color: "red" },
      onConfirm: async () => {
        try {
          await leave.mutateAsync();
          notifications.show({ color: "teal", message: t("people.leave.done") });
          await logout();
        } catch (err) {
          notifications.show({ color: "red", message: peopleErrorText(err, t) });
        }
      },
    });
  }

  function askWithdraw(transferId: string) {
    openConfirm({
      title: t("people.handover.withdrawTitle"),
      children: t("people.handover.withdrawBody"),
      labels: { confirm: t("people.handover.withdraw"), cancel: t("common.cancel") },
      onConfirm: async () => {
        try {
          await cancelTransfer.mutateAsync(transferId);
          notifications.show({ color: "teal", message: t("people.handover.withdrawn") });
        } catch (err) {
          notifications.show({ color: "red", message: peopleErrorText(err, t) });
        }
      },
    });
  }

  async function sendAgain(invitation: PeopleInvitation) {
    try {
      await resend.mutateAsync(invitation.id);
      notifications.show({
        color: "teal",
        message: t("people.invitation.resent", { email: invitation.email }),
      });
    } catch (err) {
      notifications.show({ color: "red", message: peopleErrorText(err, t) });
    }
  }

  function askRevoke(invitation: PeopleInvitation) {
    openConfirm({
      title: t("people.invitation.revokeTitle", { email: invitation.email }),
      children: t("people.invitation.revokeBody"),
      labels: { confirm: t("people.invitation.revoke"), cancel: t("common.cancel") },
      confirmProps: { color: "red" },
      onConfirm: async () => {
        try {
          await revoke.mutateAsync(invitation.id);
          notifications.show({ color: "teal", message: t("people.invitation.revoked") });
        } catch (err) {
          notifications.show({ color: "red", message: peopleErrorText(err, t) });
        }
      },
    });
  }

  // Roles named in the product's list, then any other the service offers, so no role is left out of the help.
  const helpRoles = [
    ...new Set([...getPeople().roles.map((r) => r.key), ...(catalog.data ?? []).map((r) => r.key)]),
  ].filter((key) => key !== "owner" || getPeople().roles.some((r) => r.key === "owner"));

  return (
    <Page
      title={t("people.title")}
      sub={t("people.sub")}
      width="wide"
      actions={
        mayInvite || (mayStartHandover && !waiting) ? (
          <Group gap={8} wrap="nowrap">
            {mayStartHandover && !waiting ? (
              <Button
                variant="default"
                data-handover-start
                onClick={() =>
                  setHandover({
                    kind: "start",
                    candidates: handoverCandidates(
                      members.data?.members ?? [],
                      user.id,
                      getPeople().noHandoverRoles,
                    ),
                  })
                }
              >
                {t("people.handover.start")}
              </Button>
            ) : null}
            {mayInvite ? (
              <Button leftSection={<IconUserPlus size={16} />} onClick={() => onInviteChange(true)}>
                {t("people.invite")}
              </Button>
            ) : null}
          </Group>
        ) : undefined
      }
    >
      {waiting ? (
        <HandoverNotice
          transfer={waiting}
          side="owner"
          busy={cancelTransfer.isPending}
          onWithdraw={
            typeof team?.cancelTransfer === "function" &&
            (perms.cancelTransfer === undefined || can(perms.cancelTransfer))
              ? () => askWithdraw(waiting.id)
              : undefined
          }
        />
      ) : null}
      {asked ? (
        <HandoverNotice
          transfer={asked}
          side="recipient"
          onAccept={() => setHandover({ kind: "accept", transfer: asked })}
        />
      ) : null}
      {seatLine ? (
        <div className={s.meter} data-seats>
          <span className={s.meterMain}>{seatLine}</span>
          {seats && seats.pending > 0 ? (
            <span>{t("people.seats.pending", { count: seats.pending })}</span>
          ) : null}
        </div>
      ) : null}

      <Tabs
        value={tab}
        onChange={(v) => onTabChange(v === "invitations" ? "invitations" : "members")}
      >
        <Tabs.List>
          <Tabs.Tab value="members">{t("people.tab.members")}</Tabs.Tab>
          {mayInvitations ? (
            <Tabs.Tab value="invitations">{t("people.tab.invitations")}</Tabs.Tab>
          ) : null}
        </Tabs.List>
      </Tabs>

      {tab === "members" || !mayInvitations ? (
        <Card flush>
          {members.isPending ? (
            <RowSkeleton rows={4} />
          ) : members.isError ? (
            <LoadError
              error={members.error}
              what={t("people.loadFailed")}
              onRetry={members.refetch}
            />
          ) : (
            <MembersList
              members={orderedMembers(members.data.members)}
              userId={user.id}
              abilitiesOf={(m) => abilitiesOf(m, ctx)}
              onChangeRole={startChange}
              onRemove={askRemove}
              onLeave={askLeave}
            />
          )}
        </Card>
      ) : (
        <Card flush>
          {invitations.isPending ? (
            <RowSkeleton rows={3} />
          ) : invitations.isError ? (
            <LoadError
              error={invitations.error}
              what={t("people.loadFailed")}
              onRetry={invitations.refetch}
            />
          ) : (
            <InvitationsList
              invitations={open}
              now={now}
              mayInvite={mayInvite && offers("resend")}
              mayRevoke={offers("revoke") && can(perms.revokeInvitation)}
              busy={resend.isPending || revoke.isPending}
              onResend={sendAgain}
              onRevoke={askRevoke}
            />
          )}
        </Card>
      )}

      {helpRoles.length > 0 ? (
        <Card collapsible title={t("people.roles.title")} description={t("people.roles.sub")}>
          <ul className={s.rolesHelp}>
            {helpRoles.map((key) => (
              <li key={key}>
                <strong>{roleLabel(key, language)}</strong>
                {roleDescription(key, language) ? (
                  <span>{roleDescription(key, language)}</span>
                ) : null}
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      {mayInvite ? (
        <InviteDialog
          opened={invite}
          onClose={() => onInviteChange(false)}
          roles={inviteRoles(grantable)}
          seats={seats}
          pending={pendingCount}
          loading={members.isPending}
        />
      ) : null}

      <HandoverDialog
        step={handover}
        onClose={() => setHandover(null)}
        // Taking over changes what the caller may do, so the session's profile is read again.
        onDone={(done) => (done.kind === "accept" ? adopt() : undefined)}
      />

      <PeopleSheet
        opened={editing !== null}
        onClose={() => setEditing(null)}
        title={editing ? t("people.changeRole.title", { name: editing.name }) : ""}
        footer={
          <>
            <Button variant="subtle" color="gray" onClick={() => setEditing(null)}>
              {t("common.cancel")}
            </Button>
            <Button
              onClick={saveRole}
              loading={changeRole.isPending}
              disabled={!role || role === editing?.role}
            >
              {t("people.changeRole.save")}
            </Button>
          </>
        }
      >
        {roleProblem ? (
          <Alert color="red" role="alert" mb={12}>
            {roleProblem}
          </Alert>
        ) : null}
        <RolePicker
          roles={grantable}
          value={role}
          onChange={setRole}
          label={t("people.invite.role")}
        />
      </PeopleSheet>
    </Page>
  );
}
