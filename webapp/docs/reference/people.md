# The team: members, invitations and the accept page

A workspace has people on it. Three screens carry that, the same in every webapp cloned from this skeleton:

| Screen                                                                             | Path                                | Who                               |
| ---------------------------------------------------------------------------------- | ----------------------------------- | --------------------------------- |
| Members: the team with role, joined and last sign-in; change a role, remove, leave | `/settings/members`                 | a caller who may read members     |
| Invitations (a tab of the same page): waiting and expired, send again, withdraw    | `/settings/members?tab=invitations` | a caller who may read invitations |
| Invite dialog: an email and one role                                               | `/settings/members?invite=1`        | a caller who may invite           |
| Accept an invitation (public, signed in or out)                                    | `/accept-invite?token=…`            | the person invited                |

They exist where the build has a team API: the flavour's own (`people` on the flavour), or one the
product gives on any flavour with `setPeople({ adapter })`. Without one the routes are not found and no menu entry
should be offered.

## The seam: `PeopleAdapter`

`src/lib/api/adapters/types.ts` defines what a backend answers (`members`, and optionally `roles`, `changeRole`,
`remove`, `leave`, `invitations`, `invite`, `resend`, `revoke`, `preview`, `accept`) in camelCase shapes, plus the
`permissions` each control is gated on in the spelling the backend's profile carries.

Only `members` is required. A team API that answers a subset (a service with a team list and a role change, say)
gives just those, and the screens hide the rest; `peopleOffers(adapter, act)` says which acts are offered:

| Absent call                  | What the screens leave out                                                   |
| ---------------------------- | ---------------------------------------------------------------------------- |
| `invite`                     | the "Invite people" button and dialog                                        |
| `invitations`                | the Invitations tab (never read)                                             |
| `resend` / `revoke`          | "Send again" / "Withdraw" on a waiting invitation                            |
| `changeRole` / `remove`      | "Change role" / "Remove from the team" on a member's row; `withdrawnInvitations` in the answer adds to the notice how many open invitations of theirs stopped working |
| `leave`                      | "Leave this workspace" on the caller's own row                               |
| `roles`                      | the read of the role catalogue (the product's `setPeople({ roles })` names them) |
| `preview` or `accept`        | the accept page (`/accept-invite` is not found): the product accepts its own way |
| `startTransfer`              | the owner's "Hand over ownership" button and its dialog                      |
| `transfers` / `cancelTransfer` | the owner's "waiting for ..." notice / its "Withdraw request" button       |
| `incomingTransfers` and `acceptTransfer` | the notice and dialog where the member asked takes the workspace over |

```ts
import { setPeople } from "@/people";

setPeople({
  adapter: {
    name: "my-service",
    permissions: { viewMembers: "team:read", changeMember: "team:update", removeMember: "team:delete",
                   viewInvitations: "invitation:read", invite: "invitation:create", revokeInvitation: "invitation:delete" },
    members: async (http) => mapTeam(await http.get("v1/scopes/x/team").json()),
    changeRole: async (http, memberId, role) => mapMember(await http.put(`v1/scopes/x/team/${memberId}`, { json: { role } }).json()),
  },
});
```

A refusal reaches a screen as
an `ApiError` whose `code` is the service's stable name for it (`already_member`, `limit_reached`, ...).

## Handing the workspace over

The owner asks one active member to take the workspace over (`startTransfer(http, memberId, proof)`); nothing changes
hands until that member accepts (`acceptTransfer(http, id, proof)`), and the owner may withdraw first
(`cancelTransfer`). `proof` is `{ password }`, or `{ code }` / `{ recoveryCode }` for an account with two-factor on:
the dialog asks for the password and offers the authenticator code behind a switch (`ProofField`, reusable for any
step that must prove it is the person again). A wrong password or code is worded under the field; any other
refusal (`ownership_transfer_*`) above the form. Accepting reads the session's profile again (`adopt()`), because
what the caller may do has changed. `peopleOffers(adapter, "transfer")` and `"acceptTransfer"` say which side is
offered. The optional permissions `viewTransfers`, `startTransfer` and `cancelTransfer` gate the owner's controls;
`setPeople({ noHandoverRoles })` keeps roles such as a second owner out of the list the owner chooses from.

A service with rules of its own about a handover (a contract, a closing workspace, a limit on workspaces per person)
enforces them in the endpoints, and the dialog words its refusal above the form. When accepting needs something more
from the person (a permission code, say), name it with `setPeople({ acceptFields: [{ key, label, description }] })`:
the accept step shows a text field for each, sends what was typed as `extra` (by key), and words a refusal of
`extra.<key>` under that field. Where a service does not check its rules in the endpoints, hand the screens an adapter
without `startTransfer` and `acceptTransfer`; they then show no button and no accept dialog.

## The extension point: `setPeople()`

```ts
import { setPeople } from "@/people";

setPeople({
  roles: [
    { key: "staff", label: { en: "Store staff", id: "Staf toko" }, description: { en: "Orders and products.", id: "Pesanan dan produk." } },
  ],
  hiddenInviteRoles: ["courier"],                                     // roles the invite picker leaves out
  noHandoverRoles: ["second_owner"],                                  // roles the owner cannot hand the workspace to
  acceptFields: [{ key: "permission", label: "Permission code" }],     // asked for when taking a workspace over
  resendCooldownMinutes: 10,
  seatSlot: (seats) => `${seats.used} of ${seats.limit} seats`,       // replaces the seat meter's line
  limitNotice: ({ seats, pending, close }) => <MyNotice … />,          // replaces the notice a full team opens
  shareReminder: (invitation) => ({ href: "https://…", label: "Remind" }), // a reminder beside a waiting invitation
});
```

`hiddenInviteRoles` is for a role the product hands out another way: a new invitation cannot choose it, while members who
hold it keep it and the role-change picker still lists it.

The invite and role-change pickers list roles in the order `roles` names them, whatever order the service sends them
as grantable; a role the product does not name comes after those, in the service's order.

Every option is optional. Without roles the screens show each role by its key read as words. The reminder must never
carry the invitation's link: the link goes to the invited address only. Call `setPeople` once, where the routes are
added. `resetPeople()` is for tests.

## Rules the screens keep

- **Who may do what to a row** (`rules.ts`, `abilitiesOf`): the owner's row has no actions; a person's own row offers
  leaving, never editing themselves; any other row offers change and remove when the caller holds the permission and
  the person's current role is one the service says the caller may manage (`manageableRoles`; without it, `grantableRoles`).
- **Seats**: the meter shows used of limit, and a waiting invitation holds a seat. With no seat left the invite
  dialog opens the limit notice in place of the form, and a 402 from the service does the same.
- **Errors**: 422 `already_member` marks the email field; 429 is worded above the form; `role_not_grantable`,
  `owner_immutable`, `cannot_change_own_role` and the rest have their own sentences (`people.error.*`).
- **Resend**: shut during the cool-down with the minutes left; the service enforces it too.
- **Memory only**: the team's addresses are never written to the offline cache (`meta: { persist: false }`).

## A backend that keeps no team

A build with a team adapter can still run against a backend installed without a team (a single-store install),
where the team API answers 404. The answer is one shared fact (`people/availability.ts`): `teamKept()` reads it now
(false until the backend has answered, so a menu entry never flashes in) and `ensureTeamKept()` waits for it. The
team screen's route waits for it, so a bookmark or deep link (`?tab=`, `?invite=1`, a cold load) goes to the home
page when the backend keeps no team. Only a 404 means "no team": a network or server error is never kept as an
answer and never reads as "no team", and the screen shows its own error. A product's menu uses `teamKept()` for
its team entries so the menu and the route agree.

A product that already knows its backend keeps no team (a flag its host writes into the served page, say) says so
once at startup with `setBackendFeatures` (`lib/features.ts`): `setBackendFeatures((feature) => (singleStore ? false : undefined))`.
Where the reader answers `false` for `team`, the probe sends nothing and the answer is "no team" at once. Any other
answer (`true`, `undefined`) leaves the probe as above. The same reader can serve a product's own optional features.

## The accept page

It reads the link's token once, takes it out of the address bar and the history entry (`history.replaceState`), and
asks browsers to send no Referer from the page (`<meta name="referrer" content="no-referrer">` while it is open). The
token stays in memory for the two calls it makes and is never drawn. Three paths, told by the preview: signed in as the
invited account (one button), an account that exists (its password), no account (a name and a password). A link that
is unknown, expired, used, without a seat or answered too often has its own words. The page begins the session with
`useAuth().adopt(token)`; an acceptance by a signed-in caller carries no token and reads the profile again, for the
new role's grants.

The route is public and not redirected for a signed-in visitor. The store that serves the build must send
`script-src 'self'` as for every page: this page has no inline script.
