import type { ReactNode } from "react";
import { people as flavourPeople } from "@/lib/api/adapters";
import {
  type PeopleAdapter,
  type PeopleInvitation,
  type PeopleSeats,
  peopleOffers,
} from "@/lib/api/adapters/types";
import { getLocale, type Locale } from "@/lib/i18n/core";

/**
 * What a product tells the people screens: how it names the roles, what its seat meter and limit notice say, and
 * how it reminds an invited person to look at their mail. Everything here is optional: without a call to
 * `setPeople` the screens work, naming a role by its key and keeping every product word out.
 */

/** A piece of text in each language, or one text for all of them. */
export type Localized = string | Partial<Record<Locale, string>>;

export interface PeopleRole {
  /** The role's key as the service names it (`staff`). */
  key: string;
  label: Localized;
  /** One line on what the role can and cannot do; shown beside the role wherever it is chosen. */
  description?: Localized;
}

/**
 * Something a product's service needs from the person taking the workspace over, beside their proof (a permission
 * code, say). Optional to fill in: the service says when it is needed, and its refusal of `extra.<key>` is worded
 * under the field.
 */
export interface AcceptField {
  key: string;
  label: Localized;
  /** One line on when it is needed and where it comes from. */
  description?: Localized;
}

/** What the limit notice is told. */
export interface LimitNoticeContext {
  seats: PeopleSeats | null;
  /** The invitations waiting, which hold seats until they are taken or withdrawn. */
  pending: number;
  close: () => void;
}

/** What a reminder to a person with a waiting invitation is. */
export interface ShareReminder {
  /** Where the reminder opens (a message composer, a mail draft). */
  href: string;
  label: string;
}

export interface PeopleConfig {
  /** The backend's team API; defaults to the one the build's `VITE_API_FLAVOR` has, if any. */
  adapter?: PeopleAdapter;
  /** The app's own team route, when `/settings/members` should redirect there. */
  membersRedirectTo?: `/${string}`;
  /** The roles the product names. A role the service offers that is not listed is shown by its key. */
  roles: PeopleRole[];
  /**
   * Role keys the invite picker leaves out, though the service offers them: a role the product gives by another
   * way (a person added from their own screen, say). Existing members keep the role and the role-change picker
   * still lists it; only a new invitation cannot choose it.
   */
  hiddenInviteRoles?: readonly string[];
  /**
   * Role keys whose holders the owner cannot hand the workspace to (a second owner, say), so the hand-over dialog
   * does not list them. The service refuses them anyway; this only keeps the list honest.
   */
  noHandoverRoles?: readonly string[];
  /** Extra text fields the accept step of a hand-over shows, sent to the service as `extra`. */
  acceptFields?: readonly AcceptField[];
  /** How long a sent invitation cannot be sent again (minutes); the service refuses sooner, this only says so first. */
  resendCooldownMinutes: number;
  /** Replaces the seat meter's line ("3 of 6 seats"); return null for none. */
  seatSlot?: (seats: PeopleSeats) => ReactNode;
  /** Replaces the notice an invitation that does not fit the seats opens (what to do next, a way to upgrade). */
  limitNotice?: (context: LimitNoticeContext) => ReactNode;
  /** A reminder for a waiting invitation; return null for none. It must not carry the invitation's link. */
  shareReminder?: (
    invitation: PeopleInvitation,
    context: { language: Locale },
  ) => ShareReminder | null;
}

const DEFAULTS: PeopleConfig = { roles: [], resendCooldownMinutes: 10 };

let config: PeopleConfig = { ...DEFAULTS };

/** Tell the people screens about the product. Call it once, where the routes are added. */
export function setPeople(next: Partial<PeopleConfig>): void {
  config = { ...config, ...next };
}

/** Back to the defaults (a test's tidy-up). */
export function resetPeople(): void {
  config = { ...DEFAULTS };
}

export const getPeople = (): Readonly<PeopleConfig> => config;

/** The team API this build talks to, or undefined where its backend keeps no team. */
export function peopleAdapter(): PeopleAdapter | undefined {
  return config.adapter ?? flavourPeople;
}

/** A team API that offers the skeleton's accept page: one with both `preview` and `accept`. */
export type AcceptingPeopleAdapter = PeopleAdapter &
  Required<Pick<PeopleAdapter, "preview" | "accept">>;

/** The team API, where it offers the accept page (`preview` and `accept`); undefined otherwise. */
export function acceptingPeopleAdapter(): AcceptingPeopleAdapter | undefined {
  const adapter = peopleAdapter();
  return adapter && peopleOffers(adapter, "accept")
    ? (adapter as AcceptingPeopleAdapter)
    : undefined;
}

/** Whether the people screens are offered at all. */
export const peopleAvailable = (): boolean => peopleAdapter() !== undefined;

/** The roles an invitation may offer: those the caller may give, less the ones the product hides from the picker. */
export function inviteRoles(grantable: readonly string[]): string[] {
  const hidden = config.hiddenInviteRoles ?? [];
  return grantable.filter((key) => !hidden.includes(key));
}

/**
 * Role keys in the order the product names its roles: the ones it lists come first, in its order; any other keeps
 * the order it came in, after them. A product that names no roles leaves the order as it is.
 */
export function orderRoles(keys: readonly string[]): string[] {
  const named = config.roles.map((r) => r.key);
  const rank = (key: string) => {
    const at = named.indexOf(key);
    return at === -1 ? named.length : at;
  };
  // Array.prototype.sort is stable, so keys the product does not name keep the service's order.
  return [...keys].sort((a, b) => rank(a) - rank(b));
}

/** The text for the language in use: its own, else English, else any given. */
export function localized(
  text: Localized | undefined,
  language: Locale = getLocale(),
): string | undefined {
  if (text === undefined) return undefined;
  if (typeof text === "string") return text;
  return text[language] ?? text.en ?? Object.values(text).find((v) => typeof v === "string");
}

/** A role key read as words when the product names none: `finance_lead` becomes "Finance lead". */
function humanize(key: string): string {
  const words = key.replace(/[_-]+/g, " ").trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : key;
}

/** What a role is called. */
export function roleLabel(key: string, language: Locale = getLocale()): string {
  const given = config.roles.find((r) => r.key === key);
  return localized(given?.label, language) ?? humanize(key);
}

/** The role's one-line description, when the product wrote one. */
export function roleDescription(key: string, language: Locale = getLocale()): string | undefined {
  return localized(config.roles.find((r) => r.key === key)?.description, language);
}
