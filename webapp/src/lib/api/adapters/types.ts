import type { KyInstance } from "ky";

/**
 * The seam between the engine and a backend's wire.
 *
 * The generated clients are identical for every backend: they build Backbone-shaped
 * requests (`/api/v1/<module>/<collection>`, `field[op]=value`, `page` and `limit`) and
 * read Backbone-shaped envelopes (`{ success, data, meta }`). Everything that differs
 * between backends lives here instead, so a clone picks a flavour with
 * `VITE_API_FLAVOR` and no generated file ever changes.
 *
 * Two parts, because a backend differs in two places:
 *  - `WireAdapter` rewrites the requests the generated clients make and the responses
 *    they read, at the one transport function they share (`generatedHttp`).
 *  - `SessionAdapter` is how a person signs in, who they are, and how a session lasts.
 */

export interface WireRequest {
  url: string;
  init: RequestInit;
}

export interface WireAdapter {
  readonly name: string;
  /** Whether cookies travel with requests. A cookie session needs `include`; a bearer
   *  token does not, and a cross-origin API that does not allow credentials refuses it. */
  readonly credentials: RequestCredentials;
  /** Rewrite one request a generated client made, into the form this backend takes. */
  request(req: WireRequest): WireRequest;
  /** Rewrite a successful response, so the generated client reads it as it reads a Backbone one. */
  response(res: Response, req: WireRequest): Promise<Response>;
}

/** Who is signed in, as every backend's profile reduces to. */
export interface SessionProfile {
  id: string;
  name: string;
  email: string;
  roles: string[];
  /**
   * The permissions the caller holds, in the spelling the generated contracts use (`entity:action`), or
   * ABSENT when the service does not send one. The two are different answers: absent means "this service
   * does not say" and a caller with a role stays permitted (an older service); an empty list means "this
   * caller holds nothing" and everything gated is hidden. An adapter must never turn a missing list into `[]`.
   */
  permissions?: string[];
  /**
   * What the person may do, as the service names its acts (`reply_review`, `refund_order`), for a service that
   * answers a list of allowed actions rather than `entity:action` permissions. Each is turned into permissions by the
   * product's mapping (`setActionPermissions` in `@/auth/actionPermissions`) and joins `permissions`. Absent: the
   * service does not say.
   */
  actions?: string[];
  /** The modules (contexts) the store runs. Absent: the service does not say, and nothing is filtered by it. */
  contexts?: string[];
  /**
   * What the service says about the workspace along with the session, by name, so a product need not ask for each
   * at its start (read off the grants: `useCallerGrants`). Absent: the service sends none, and each is asked for.
   */
  facts?: Record<string, unknown>;
  /** Whether the caller owns the store. Absent: the service does not say. */
  isOwner?: boolean;
  /**
   * False when the service answers the account but gives it no role in this workspace (it was removed from
   * the team): the shell then says so, rather than answering "nothing to see here" on every screen. Absent:
   * the service does not say, or the caller is a member.
   */
  member?: false;
  scopes?: string[];
  defaultScope?: string;
  /**
   * The language the person saved on their account: a language tag, or null when they have not chosen
   * (the product's own language applies). Absent when the backend keeps no language on the account.
   */
  locale?: string | null;
}

/**
 * Carrying a signed-in account to another workspace's admin, which a browser treats as another site: the
 * current admin asks for a one-time code for that workspace, and the other admin trades it for its own token.
 */
export interface SessionHandover {
  /** A one-time code for the same account on the workspace `target` names (its id). */
  create(http: KyInstance, target: string): Promise<string>;
  /** The access token a code from another admin is worth here. */
  redeem(http: KyInstance, code: string): Promise<string>;
}

/**
 * A sign-in still waiting for its second step: the password was right and the account asks for a code as well
 * (`two-factor`, answered by `SessionAdapter.completeSignIn`), or the account must switch two-factor on before it
 * may sign in at all (`enrolment`, answered by `SessionAdapter.enrolAtSignIn`). No credential is issued until the
 * challenge is answered. The handle is kept in memory only, for as long as the step is on screen.
 */
export interface SignInChallenge {
  readonly kind: "two-factor" | "enrolment";
  /** The service's handle for this sign-in, sent back with the code. */
  readonly challenge: string;
  /** When the step ends, as an ISO date-time; absent when the service does not say. */
  readonly expiresAt?: string;
}

/** What answers a sign-in's second step: a code from the authenticator app, or one of the recovery codes. */
export type SignInAnswer = { code: string } | { recoveryCode: string };

/** True when a sign-in answered a challenge rather than a token. */
export function isSignInChallenge(value: unknown): value is SignInChallenge {
  return (
    typeof value === "object" &&
    value !== null &&
    ((value as { kind?: unknown }).kind === "two-factor" ||
      (value as { kind?: unknown }).kind === "enrolment") &&
    typeof (value as { challenge?: unknown }).challenge === "string"
  );
}

/**
 * A sign-in that issued its token, with what the service said beside it: `twoFactorDueAt` (an ISO date-time) while a
 * required switch-on is in its grace, after which the account will not sign in without it.
 */
export interface SignedIn {
  readonly kind: "signed-in";
  readonly token: string;
  readonly twoFactorDueAt?: string;
}

/** True when a sign-in answered a token with notes beside it rather than a bare token. */
export function isSignedIn(value: unknown): value is SignedIn {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as { kind?: unknown }).kind === "signed-in" &&
    typeof (value as { token?: unknown }).token === "string"
  );
}

/**
 * Switching two-factor on during a sign-in an `enrolment` challenge holds: the secret first, then a code from the app
 * confirms it and signs the person in, answering the recovery codes once.
 */
export interface SignInEnrolment {
  start(http: KyInstance, challenge: SignInChallenge): Promise<TwoFactorSetup>;
  confirm(
    http: KyInstance,
    challenge: SignInChallenge,
    code: string,
  ): Promise<{ token: string; recoveryCodes: string[] }>;
}

/** Whether an account has two-factor sign-in on. Never the secret or a code. */
export interface TwoFactorStatus {
  enabled: boolean;
  /** When it was switched on; null while off. */
  confirmedAt: string | null;
  /** Recovery codes not used yet; 0 while off. */
  recoveryCodesLeft: number;
}

/** A new authenticator secret, shown once while two-factor is being switched on. */
export interface TwoFactorSetup {
  /** The key typed into an app by hand. */
  secret: string;
  /** The `otpauth://` address an app reads from the QR code. */
  otpauthUrl: string;
  /** The QR code as SVG markup, when the service draws one. */
  qrSvg?: string;
}

/**
 * The stable codes a backend refuses a second step or a screen with, so the pages can word each one. A backend
 * whose codes differ names its own here.
 */
export interface TwoFactorCodes {
  /** A wrong, used or unknown code. */
  invalid: string;
  /** Too many wrong codes: codes are not checked for a while. */
  locked: string;
  /** The sign-in's step ended (too old, used, or ended by wrong codes): sign in with the password again. */
  expired: string;
  /** The caller's role needs two-factor on before anything else opens. */
  enrollmentRequired: string;
}

/** The codes a backend uses when it names none of its own. */
export const DEFAULT_TWO_FACTOR_CODES: TwoFactorCodes = {
  invalid: "two_factor_invalid",
  locked: "two_factor_locked",
  expired: "two_factor_challenge_expired",
  enrollmentRequired: "two_factor_enrollment_required",
};

/** A backend's two-factor codes: its own where it names them, else the defaults. */
export function twoFactorCodesOf(adapter?: Pick<TwoFactorAdapter, "codes">): TwoFactorCodes {
  return { ...DEFAULT_TWO_FACTOR_CODES, ...adapter?.codes };
}

/** The codes the sign-in steps of a session adapter refuse with: its own sign-in codes, then its `twoFactor` ones. */
export function signInCodesOf(
  adapter: Pick<SessionAdapter, "twoFactorCodes" | "twoFactor">,
): TwoFactorCodes {
  return { ...DEFAULT_TWO_FACTOR_CODES, ...adapter.twoFactorCodes, ...adapter.twoFactor?.codes };
}

/**
 * The signed-in account's own two-factor sign-in (TOTP), where the backend offers it. Every call is one request;
 * nothing it returns is cached, since the secret and the recovery codes are shown once and then forgotten.
 */
export interface TwoFactorAdapter {
  readonly codes?: Partial<TwoFactorCodes>;
  /**
   * True where the backend asks for no password before switching on, switching off or renewing the recovery codes
   * (the signed-in session and a code from the app are its proof): the account page then asks for none, and the
   * methods below are called with an empty password.
   */
  readonly passwordFree?: boolean;
  status(http: KyInstance): Promise<TwoFactorStatus>;
  /** Starts switching on, after the current password: a new secret that a code from the app then confirms. */
  enable(http: KyInstance, password: string): Promise<TwoFactorSetup>;
  /** Confirms the new secret with a code from the app; answers the recovery codes, shown once. */
  confirm(http: KyInstance, code: string): Promise<string[]>;
  /** Switches it off, with the current password and a code from the app or a recovery code. */
  disable(http: KyInstance, input: { password: string } & SignInAnswer): Promise<void>;
  /** New recovery codes in place of the old ones, with the current password and a code from the app. */
  regenerateRecoveryCodes(
    http: KyInstance,
    input: { password: string; code: string },
  ): Promise<string[]>;
}

/** The number the account signs in with, and whether this account may set one. */
export interface SignInPhone {
  readonly phone: string | null;
  readonly canChange: boolean;
}

/** The person's own sign-in phone number. */
export interface SignInPhoneAdapter {
  /** Null where the service keeps none (an older one). */
  read(http: KyInstance): Promise<SignInPhone | null>;
  /** `phone` null removes it. The current password always; `answer` when two-factor sign-in is on. */
  change(
    http: KyInstance,
    input: { phone: string | null; password: string; answer?: SignInAnswer },
  ): Promise<SignInPhone>;
}

export interface SessionAdapter {
  readonly name: string;
  /**
   * How a session outlives the page. `cookie`: the service keeps a refresh token in an
   * httpOnly cookie and the access token is minted again from it on reload. `token`: the
   * access token itself is kept (localStorage) and, when the service answers 401, traded for a
   * new one (`exchange`), which a service allows for a while after the token expired. `none`:
   * there is no refresh, so the access token is kept and a 401 ends the session.
   */
  readonly refresh: "cookie" | "token" | "none";
  /** With `refresh: "cookie"`: where the cookie refresh is posted, relative to the API base. Absent: `api/v1/auth/refresh`. */
  refreshPath?(): string;
  /** With `refresh: "token"`: a new access token for the current one (`http` already sends it as the bearer). */
  exchange?(http: KyInstance, token: string): Promise<string>;
  /**
   * True where the backend also signs in with a phone number and the password (for the accounts it allows): the
   * sign-in page then asks for "email or phone number" and passes what was typed to `login`, which tells the two apart.
   */
  readonly phoneSignIn?: boolean;
  /**
   * Signs in with email and password: the access token, or, for an account with two-factor on where the backend
   * asks a second step, a challenge that `completeSignIn` answers. A backend with no second step returns the token.
   * With `phoneSignIn`, `email` may be a phone number (anything that is not an email address).
   */
  login(
    http: KyInstance,
    email: string,
    password: string,
    remember: boolean,
  ): Promise<string | SignInChallenge | SignedIn>;
  /**
   * Present where `login` may answer a challenge: answers it with a code from the app or a recovery code and
   * returns the access token. Rejects with the codes in `twoFactor.codes` (wrong code, locked, step ended).
   */
  completeSignIn?(
    http: KyInstance,
    challenge: SignInChallenge,
    answer: SignInAnswer,
    remember: boolean,
  ): Promise<string>;
  /** Present where `login` may answer an `enrolment` challenge: switching two-factor on to finish the sign-in. */
  readonly enrolAtSignIn?: SignInEnrolment;
  /** The codes the sign-in steps refuse with, where the backend names its own and has no `twoFactor` adapter. */
  readonly twoFactorCodes?: Partial<TwoFactorCodes>;
  /** Present where the person can switch two-factor sign-in on and off for their own account. */
  readonly twoFactor?: TwoFactorAdapter;
  /** Present where the person can change the phone number they sign in with. */
  readonly signInPhone?: SignInPhoneAdapter;
  profile(http: KyInstance): Promise<SessionProfile>;
  /** Present where the backend keeps the person's language on the account; without it the choice stays in the browser. */
  saveLocale?(http: KyInstance, locale: string): Promise<void>;
  /**
   * Present where the backend emails a password-reset link: asks for one to `email`. A service answers the same
   * whether or not the address has an account, so a success says only that the request was taken.
   */
  forgotPassword?(http: KyInstance, email: string): Promise<void>;
  /**
   * How the reset reaches the person: `link` (the default), a mailed link that opens `/reset-password?token=…&email=…`;
   * `code`, a short code in the mail that the person types on the reset page with their address and new password.
   * The pages follow it unless the product chooses with `setPasswordResetMode`. With `code`, `resetPassword` gets
   * the typed code as `token`.
   */
  readonly passwordReset?: "link" | "code";
  /** With `forgotPassword`: seconds the service holds a second link for the same address back; the page keeps "Resend" shut that long. Without it, `forgotResendSeconds()` applies. */
  readonly forgotPasswordResendSeconds?: number;
  /**
   * Present where the backend sets a new password from a reset link's token (`/reset-password?token=…&email=…`).
   * Rejects with the service's own words when the link no longer works or the password is refused.
   */
  resetPassword?(
    http: KyInstance,
    body: { token: string; email: string; password: string; passwordConfirmation: string },
  ): Promise<void>;
  logout(http: KyInstance): Promise<void>;
  /** Present where the backend can hand a sign-in over; without it, another admin asks to sign in again. */
  readonly handover?: SessionHandover;
}

/** A request the adapter cannot express on this backend. Thrown rather than approximated:
 *  a dropped filter would return unfiltered rows, which reads as a correct answer. */
export class UnsupportedOperation extends Error {
  readonly status = 501;
  readonly code = "unsupported_operation";
  constructor(message: string) {
    super(message);
    this.name = "UnsupportedOperation";
  }
}

/* ----------------------------------------------------------------------------------------------------------
 * People: the workspace's members, the invitations it sent, and the public page an invited person accepts on.
 * ------------------------------------------------------------------------------------------------------- */

/** One person on the workspace's team. */
export interface PeopleMember {
  /** The membership's id, which the change and remove calls take (not the account's). */
  id: string;
  userId: string;
  name: string;
  email: string;
  /** The one role the person holds here, by key; null when they hold none. */
  role: string | null;
  isOwner: boolean;
  status: string;
  joinedAt: string | null;
  /** Absent when the backend does not report sign-ins, null when the person has never signed in. */
  lastLoginAt?: string | null;
  invitedBy: { id: string; name: string } | null;
  /** Whether the person has two-factor sign-in on; null when the backend does not say. */
  twoFactor: boolean | null;
}

/** The workspace's seats: what the plan allows and what is taken (members and pending invitations). */
export interface PeopleSeats {
  /** The most the plan allows; null when it is not limited. */
  limit: number | null;
  used: number;
  members: number;
  pending: number;
  /** Seats still free; null when not limited. */
  remaining: number | null;
}

export interface PeopleMembersPage {
  members: PeopleMember[];
  /** Absent when the service does not count seats. */
  seats: PeopleSeats | null;
  /** The role keys the caller may give to someone else. */
  grantableRoles: string[];
  /** The role keys whose holders the caller may change or remove: also those no longer given to anyone. Absent: the
   *  same as `grantableRoles`. */
  manageableRoles?: string[];
  total: number;
}

/** One role the workspace offers, with whether the caller may give it. */
export interface PeopleRoleInfo {
  key: string;
  grantable: boolean;
}

export type InvitationState = "pending" | "expired";

export interface PeopleInvitation {
  id: string;
  email: string;
  role: string;
  state: InvitationState;
  invitedBy: { id: string; name: string } | null;
  sentAt: string | null;
  expiresAt: string;
}

/** What the accept page shows before the person decides, read with the link's token alone. */
export interface InvitationPreview {
  store: { name: string; slug?: string };
  role: string;
  /** The address the invitation was sent to; the accepting account must be this one. */
  email: string;
  inviterName: string | null;
  expiresAt: string;
  /** Whether that address already has an account. */
  accountExists: boolean;
  /** True when the request came from a signed-in session of that very account. */
  signedInMatches: boolean;
}

/**
 * What accepting sends. The cases are told by which fields are present:
 *  - signed in as the invited account: nothing (`{}`);
 *  - an existing account, not signed in: `password`;
 *  - no account yet: `name`, `password` and `passwordConfirmation`.
 */
export interface AcceptInput {
  name?: string;
  password?: string;
  passwordConfirmation?: string;
  deviceName?: string;
}

export interface AcceptResult {
  user: { id: string; name: string; email: string };
  /** A bearer token for the session the acceptance started; absent when the caller was already signed in. */
  token?: string;
  store?: { id: string; slug: string; name?: string };
  /** True when the acceptance made the account. */
  created: boolean;
}

/**
 * Proof that it is the signed-in person again, sent beside a sensitive act (handing the workspace over): the
 * account's password, or a code from its authenticator app (or one recovery code) when two-factor is on.
 */
export interface PeopleProof {
  password?: string;
  code?: string;
  recoveryCode?: string;
}

export type OwnershipTransferState = "pending" | "accepted" | "cancelled" | "expired";

/** One person in a request to hand the workspace over. */
export interface OwnershipParty {
  id: string;
  name: string;
  email: string;
}

/**
 * A request from the owner to hand the workspace to another member. Nothing changes hands until that member
 * accepts; the owner may withdraw it first, and it lapses at `expiresAt`.
 */
export interface OwnershipTransfer {
  id: string;
  state: OwnershipTransferState;
  from: OwnershipParty;
  to: OwnershipParty;
  expiresAt: string;
}

/** The permissions the people screens gate each control on, in the spelling the backend's profile carries. */
export interface PeoplePermissions {
  viewMembers: string;
  changeMember: string;
  removeMember: string;
  viewInvitations: string;
  invite: string;
  revokeInvitation: string;
  /** Reading the workspace's handover requests (the owner's banner). Absent: not gated. */
  viewTransfers?: string;
  /** Starting a handover. Absent: not gated, the service decides. */
  startTransfer?: string;
  /** Withdrawing a handover request. Absent: not gated. */
  cancelTransfer?: string;
}

/** What else a change to a member took away. */
export interface MemberChangeEffects {
  /** How many open invitations they had sent stopped working with it. Absent: the service does not say. */
  withdrawnInvitations?: number;
}

/**
 * The seam to a backend that keeps a team: who is on it, who was invited, and how an invitation is accepted.
 * A flavour that keeps no team leaves it out, and the people screens are not offered.
 */
export interface PeopleAdapter {
  readonly name: string;
  readonly permissions: PeoplePermissions;
  /** The team. The one call every team API answers; each call below is optional, and a screen hides what is absent. */
  members(
    http: KyInstance,
    query?: { status?: "active" | "suspended"; search?: string; page?: number },
  ): Promise<PeopleMembersPage>;
  /** The roles the workspace offers. Absent: the product's own list (`setPeople({ roles })`) names them. */
  roles?(http: KyInstance): Promise<PeopleRoleInfo[]>;
  /** Absent: no role is changed from the team screen. */
  changeRole?(
    http: KyInstance,
    memberId: string,
    role: string,
  ): Promise<PeopleMember & MemberChangeEffects>;
  /** Absent: nobody is removed from the team screen. */
  remove?(http: KyInstance, memberId: string): Promise<MemberChangeEffects>;
  /** The caller leaves the team. Absent: the caller's own row offers no way to leave. */
  leave?(http: KyInstance): Promise<void>;
  /** Absent: no invitations tab. */
  invitations?(http: KyInstance, state?: InvitationState): Promise<PeopleInvitation[]>;
  /** Absent: no invite button or dialog. */
  invite?(http: KyInstance, input: { email: string; role: string }): Promise<PeopleInvitation>;
  /** Absent: a waiting invitation is not sent again from here. */
  resend?(http: KyInstance, invitationId: string): Promise<PeopleInvitation>;
  /** Absent: a waiting invitation is not withdrawn from here. */
  revoke?(http: KyInstance, invitationId: string): Promise<void>;
  /**
   * Public: what the link names. Sent with the caller's token when there is one, so it can say whose it is. With
   * `accept`, the skeleton's accept page is offered; without either, the product accepts invitations its own way.
   */
  preview?(http: KyInstance, token: string): Promise<InvitationPreview>;
  /** Public: accept the invitation (see `AcceptInput`). */
  accept?(http: KyInstance, token: string, input: AcceptInput): Promise<AcceptResult>;
  /** The workspace's open handover requests (the owner's view). Absent: no handover banner for the owner. */
  transfers?(http: KyInstance): Promise<OwnershipTransfer[]>;
  /** The open handover requests addressed to the caller. Absent: a member is never offered one to accept. */
  incomingTransfers?(http: KyInstance): Promise<OwnershipTransfer[]>;
  /** The owner asks a member (by membership id) to take the workspace over. Absent: no hand-over button. */
  startTransfer?(
    http: KyInstance,
    memberId: string,
    proof: PeopleProof,
  ): Promise<OwnershipTransfer>;
  /**
   * The member asked takes the workspace over. `extra` carries what the product asked for beside the proof
   * (`setPeople({ acceptFields })`), by field key; it is left out when nothing was typed.
   */
  acceptTransfer?(
    http: KyInstance,
    transferId: string,
    proof: PeopleProof,
    extra?: Readonly<Record<string, string>>,
  ): Promise<OwnershipTransfer>;
  /** The owner withdraws an open request. */
  cancelTransfer?(http: KyInstance, transferId: string): Promise<OwnershipTransfer>;
}

/** The calls of a team API that the screens offer a control for, each true where the adapter has it. */
export type PeopleAct =
  | "roles"
  | "changeRole"
  | "remove"
  | "leave"
  | "invitations"
  | "invite"
  | "resend"
  | "revoke"
  | "accept"
  | "transfer"
  | "acceptTransfer";

/** Whether a team API offers an act; `accept` needs both `preview` and `accept`. */
export function peopleOffers(adapter: PeopleAdapter | undefined, act: PeopleAct): boolean {
  if (!adapter) return false;
  if (act === "accept") return Boolean(adapter.preview && adapter.accept);
  // Handing over needs the call that starts it; taking over, the two that list the requests and accept one.
  if (act === "transfer") return typeof adapter.startTransfer === "function";
  if (act === "acceptTransfer") return Boolean(adapter.incomingTransfers && adapter.acceptTransfer);
  return typeof adapter[act] === "function";
}

/* ----------------------------------------------------------------------------------------------------------
 * Files linked to a record: a record's photos kept as rows of their own, each naming the record it belongs to.
 * ------------------------------------------------------------------------------------------------------- */

/**
 * Whose files these are: the table and the id of the record they belong to, and the place among that record's
 * files they are kept in (a product keeps its gallery and its catalogue picture apart). Before the record is
 * saved, `id` is a key the form holds for it (a code), which the backend moves to the new record when it saves.
 */
export interface RecordFileOwner {
  table: string;
  id: string;
  directory: string;
  /** What kind of file an upload is, for a backend that records it (salt's `type`); `image` when left out. */
  kind?: "image" | "video";
}

/** One stored file, as a form shows it. `order` is its place among its owner's files, 0 first. */
export interface RecordFile {
  id: string;
  url: string;
  name?: string;
  order?: number | null;
}

/**
 * How a backend keeps files linked to a record. Each call is one request and saves at once: a file is uploaded
 * when it is picked, removed when it is removed, and the order is kept when it is changed, so a form never sends
 * files with its own save. A backend that keeps no such files offers no adapter, and the inputs say uploads are
 * not available.
 */
export interface RecordFilesAdapter {
  /** The owner's files, in their order. */
  list(http: KyInstance, owner: RecordFileOwner): Promise<RecordFile[]>;
  /** Stores one file for the owner at `order`, a place no other of its files holds. */
  upload(http: KyInstance, owner: RecordFileOwner, file: File, order: number): Promise<RecordFile>;
  /** Removes one file for good: the stored file goes too. */
  remove(http: KyInstance, file: RecordFile, owner: RecordFileOwner): Promise<void>;
  /** Puts every one of the owner's files in the order given. Absent where the backend cannot reorder. */
  reorder?(http: KyInstance, owner: RecordFileOwner, ids: readonly string[]): Promise<void>;
}
