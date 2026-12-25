import type { PeopleInvitation, PeopleMember, PeopleSeats } from "@/lib/api/adapters/types";
import { type ApiError, toApiError } from "@/lib/api/client";
import type { Translate } from "@/lib/i18n";

/** What the signed-in person may do to one row of the team. Pure, so the rule is testable without a screen. */
export interface MemberAbilities {
  /** Change the person's role. */
  changeRole: boolean;
  /** Remove them from the team. */
  remove: boolean;
  /** The row is the signed-in person's own, who may leave unless they own the workspace. */
  leave: boolean;
}

export interface AbilityContext {
  /** The signed-in account's id. */
  userId: string;
  mayChange: boolean;
  mayRemove: boolean;
  /** Whether the team API lets a person leave; absent: it does. */
  mayLeave?: boolean;
  /** The role keys the service says the caller may give; a role outside it is above the caller's. */
  grantableRoles: readonly string[];
  /** The role keys whose holders the caller may change or remove, when that is more than it may give. */
  manageableRoles?: readonly string[];
}

const NONE: MemberAbilities = { changeRole: false, remove: false, leave: false };

/**
 * The owner's row has no actions: nobody changes, removes or leaves as the owner. A person's own row offers
 * leaving, not editing themselves. Any other row offers what the caller's permission allows, and only where the
 * person's current role is one the caller may manage (a manager may not touch another manager; a role the workspace
 * no longer gives can still be taken away). The service decides in the end; this only keeps the buttons honest.
 */
export function abilitiesOf(member: PeopleMember, ctx: AbilityContext): MemberAbilities {
  if (member.isOwner) return NONE;
  if (member.userId === ctx.userId)
    return { changeRole: false, remove: false, leave: ctx.mayLeave !== false };
  const manageable = ctx.manageableRoles ?? ctx.grantableRoles;
  const within = member.role !== null && manageable.includes(member.role);
  return {
    changeRole: ctx.mayChange && within && ctx.grantableRoles.length > 0,
    remove: ctx.mayRemove && within,
    leave: false,
  };
}

/** Whole minutes left before a sent invitation may be sent again; 0 when it may be now. */
export function resendWaitMinutes(
  invitation: Pick<PeopleInvitation, "sentAt">,
  now: number,
  cooldownMinutes: number,
): number {
  if (!invitation.sentAt) return 0;
  const sent = Date.parse(invitation.sentAt);
  if (Number.isNaN(sent)) return 0;
  const left = sent + cooldownMinutes * 60_000 - now;
  return left > 0 ? Math.ceil(left / 60_000) : 0;
}

/** No seat is free: the plan has a limit and every seat is taken. */
export const seatsFull = (seats: PeopleSeats | null | undefined): boolean =>
  seats != null && seats.limit !== null && seats.remaining !== null && seats.remaining <= 0;

/** A set of invitations told apart by their state, expired ones last. */
export function ordered(invitations: readonly PeopleInvitation[]): PeopleInvitation[] {
  return [...invitations].sort((a, b) => {
    if (a.state !== b.state) return a.state === "pending" ? -1 : 1;
    return Date.parse(b.sentAt ?? b.expiresAt) - Date.parse(a.sentAt ?? a.expiresAt);
  });
}

/** The codes the team screens word themselves; any other refusal keeps the service's sentence. */
const CODES = [
  "role_not_grantable",
  "owner_immutable",
  "cannot_change_own_role",
  "unknown_role",
  "already_member",
  "invitation_throttled",
  "limit_reached",
  "forbidden",
  "rate_limited",
  "ownership_transfer_owner_only",
  "ownership_transfer_protected_role",
  "ownership_transfer_recipient_invalid",
  "ownership_transfer_open",
  "ownership_transfer_expired",
  "ownership_transfer_closed",
] as const;

/** The refusals about who the person is, worded under the password or code field rather than above the form. */
const PROOF_CODES = [
  "current_password_invalid",
  "two_factor_invalid",
  "two_factor_locked",
  "two_factor_enrollment_required",
] as const;

/**
 * A refusal of a handover step in the screen's words, with whether it belongs under the proof field (a wrong
 * password or code, a locked account) or above the form (anything else).
 */
export function handoverErrorText(
  error: unknown,
  t: Translate,
): { message: string; field: boolean } {
  const e: ApiError = toApiError(error);
  const code = e.code as (typeof PROOF_CODES)[number] | undefined;
  if (code && (PROOF_CODES as readonly string[]).includes(code))
    return {
      message: t(`people.error.${code}` as never),
      field: code !== "two_factor_enrollment_required",
    };
  return { message: peopleErrorText(error, t), field: false };
}

/**
 * The members the owner may hand the workspace to: active, not the owner, not the caller, and not holding a role the
 * product keeps out (`noHandoverRoles`, such as a second owner).
 */
export function handoverCandidates(
  members: readonly PeopleMember[],
  userId: string,
  excludedRoles: readonly string[] = [],
): PeopleMember[] {
  return members.filter(
    (m) =>
      m.status === "active" &&
      !m.isOwner &&
      m.userId !== userId &&
      !(m.role !== null && excludedRoles.includes(m.role)),
  );
}

/** A refusal in the screen's own words: by the service's stable code, else the sentence it sent. */
export function peopleErrorText(error: unknown, t: Translate): string {
  const e: ApiError = toApiError(error);
  const code = e.code as (typeof CODES)[number] | undefined;
  if (code && (CODES as readonly string[]).includes(code))
    return t(`people.error.${code}` as never);
  if (e.status === 429) return t("people.error.rate_limited");
  if (e.status === 403) return t("people.error.forbidden");
  return e.message;
}

/** The refusal's stable code, when it has one. */
export const codeOf = (error: unknown): string | undefined => toApiError(error).code;

/** The team as the screen lists it: the owner first, then everyone else in the order the service gave. */
export function orderedMembers(members: readonly PeopleMember[]): PeopleMember[] {
  return [...members].sort((a, b) => Number(b.isOwner) - Number(a.isOwner));
}
