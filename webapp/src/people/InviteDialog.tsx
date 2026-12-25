import { Alert, Button, TextInput } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { type FormEvent, useEffect, useState } from "react";
import { FormSkeleton } from "@/components/page/Skeletons";
import type { PeopleSeats } from "@/lib/api/adapters/types";
import { toApiError } from "@/lib/api/client";
import { useT } from "@/lib/i18n";
import { useInvite } from "./hooks";
import { LimitNotice } from "./LimitNotice";
import { PeopleSheet } from "./PeopleSheet";
import { RolePicker } from "./RolePicker";
import { codeOf, peopleErrorText, seatsFull } from "./rules";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * The invite dialog: an email and one role the caller may give. When no seat is free, or the service answers that
 * none is (402), it opens the limit notice instead; a person already on the team marks the email field; a send
 * that was throttled or refused is worded above the form.
 */
export function InviteDialog({
  opened,
  onClose,
  roles,
  seats,
  pending,
  loading = false,
}: {
  opened: boolean;
  onClose: () => void;
  roles: readonly string[];
  seats: PeopleSeats | null;
  pending: number;
  /** The team has not been read yet, so what the caller may give is not known. */
  loading?: boolean;
}) {
  const t = useT();
  const invite = useInvite();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [limitHit, setLimitHit] = useState(false);

  // A fresh dialog starts blank, on the one role when only one is offered. Only the opening resets it: roles
  // refreshing under a half-written form must not.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `opened` is the only trigger
  useEffect(() => {
    if (!opened) return;
    setEmail("");
    setEmailError(null);
    setProblem(null);
    setLimitHit(false);
    setRole(roles.length === 1 ? (roles[0] ?? null) : null);
  }, [opened]);

  const noSeat = limitHit || seatsFull(seats);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setProblem(null);
    const address = email.trim();
    if (!EMAIL.test(address)) {
      setEmailError(t("people.invite.emailInvalid"));
      return;
    }
    if (!role) return;
    setEmailError(null);
    try {
      await invite.mutateAsync({ email: address, role });
      notifications.show({ color: "teal", message: t("people.invite.sent", { email: address }) });
      onClose();
    } catch (err) {
      const code = codeOf(err);
      const api = toApiError(err);
      if (api.status === 402 || code === "limit_reached") setLimitHit(true);
      else if (code === "already_member") setEmailError(peopleErrorText(err, t));
      else if (api.status === 422 && api.fieldErrors?.email) setEmailError(api.fieldErrors.email);
      else setProblem(peopleErrorText(err, t));
    }
  }

  const close = () => onClose();

  return (
    <PeopleSheet
      opened={opened}
      onClose={close}
      title={!loading && noSeat ? t("people.limit.title") : t("people.invite.title")}
      footer={
        loading || noSeat ? undefined : (
          <>
            <Button variant="subtle" color="gray" onClick={close}>
              {t("common.cancel")}
            </Button>
            <Button
              type="submit"
              form="people-invite-form"
              loading={invite.isPending}
              disabled={!role || email.trim() === ""}
            >
              {t("people.invite.send")}
            </Button>
          </>
        )
      }
    >
      {loading ? (
        <FormSkeleton fields={2} />
      ) : noSeat ? (
        <LimitNotice seats={seats} pending={pending} close={close} />
      ) : roles.length === 0 ? (
        <Alert color="gray">{t("people.invite.noRoles")}</Alert>
      ) : (
        <form id="people-invite-form" onSubmit={submit} noValidate>
          <div style={{ display: "grid", gap: 16 }}>
            {problem ? (
              <Alert color="red" role="alert">
                {problem}
              </Alert>
            ) : null}
            <TextInput
              type="email"
              label={t("people.invite.email")}
              description={t("people.invite.emailHint")}
              value={email}
              onChange={(e) => {
                setEmail(e.currentTarget.value);
                setEmailError(null);
              }}
              error={emailError}
              autoComplete="off"
              data-autofocus
            />
            <RolePicker
              roles={roles}
              value={role}
              onChange={setRole}
              label={t("people.invite.role")}
            />
          </div>
        </form>
      )}
    </PeopleSheet>
  );
}
