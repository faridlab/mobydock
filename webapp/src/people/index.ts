/**
 * The team screens' public surface: what a product calls to dress them (`setPeople`) and the words it reads back.
 * See docs/reference/people.md.
 */
export {
  ensureTeamKept,
  fetchTeamKept,
  TEAM_KEPT_KEY,
  teamKept,
  teamKeptQuery,
} from "./availability";
export {
  type AcceptField,
  type AcceptingPeopleAdapter,
  acceptingPeopleAdapter,
  getPeople,
  inviteRoles,
  type LimitNoticeContext,
  type Localized,
  type PeopleConfig,
  type PeopleRole,
  peopleAdapter,
  peopleAvailable,
  resetPeople,
  roleDescription,
  roleLabel,
  type ShareReminder,
  setPeople,
} from "./config";
