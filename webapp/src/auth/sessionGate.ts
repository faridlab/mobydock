/**
 * Who may hold a session in this app at all, decided by the product once at startup (`setSessionGate`).
 *
 * A service often signs in more kinds of account than the app is for: a shop's buyers sign in to the same
 * service as its staff, and the staff admin is no place for them. With a gate set, the signed-in person's
 * profile (their roles and grants, as the session read them) is put to it after every sign-in and every
 * restored session: an account it refuses is signed out at once, and the sign-in page says so
 * (`auth.login.noAccess`). UX only: the service still refuses such an account its data.
 *
 * ```ts
 * setSessionGate(({ roles }) => roles.some((role) => role !== "customer"));
 * ```
 */
export interface GatedProfile {
  roles: readonly string[];
  /** The grants the session holds, or absent when the service sends none. */
  permissions?: ReadonlySet<string>;
}

let gate: ((profile: GatedProfile) => boolean) | null = null;

/** Name who may hold a session here, or `null` to let every signed-in account in (the default). */
export function setSessionGate(next: ((profile: GatedProfile) => boolean) | null): void {
  gate = next;
}

/** Whether the gate lets this profile hold a session; true with no gate. */
export function sessionAllows(profile: GatedProfile): boolean {
  return gate ? gate(profile) : true;
}

/** The stable name of the refusal a gated session ends with. */
export const SESSION_REFUSED = "session_refused";
