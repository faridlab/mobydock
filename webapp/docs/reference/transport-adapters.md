# Transport adapters

The generated clients are the same for every backend. They build Backbone-shaped requests
(`/api/v1/<module>/<collection>`, `field[op]=value`, `page` and `limit`) and read Backbone-shaped
envelopes (`{ success, data, meta }`). Everything that differs between backends lives in an
**adapter** (`src/lib/api/adapters/`), chosen at build time with `VITE_API_FLAVOR`:

| Flavour    | Backend                                                | Default |
| ---------- | ------------------------------------------------------ | ------- |
| `backbone` | the Backbone framework (axum modules)                  | yes     |
| `salt`     | salt-laravel (Laravel, Passport, laravel-search-query) | no      |

An adapter has two parts, because a backend differs in two places.

## `WireAdapter`: requests and responses

It sits at `generatedHttp`, the one function every generated client calls, so no generated file
changes between backends.

- `request({ url, init })` rewrites what a generated client asked for.
- `response(res, req)` rewrites a successful answer into the envelope the client reads. Failures
  never reach it: ky throws on them and `normalizeError` (`src/lib/api/client.ts`) reads RFC 9457
  Problem Details, `{ message }`, `{ error }` and `violations` alike.
- `credentials` is `include` for a cookie session and `same-origin` for a bearer token.

## `SessionAdapter`: signing in and staying signed in

`login`, `profile` and `logout`, plus `refresh`: `cookie` (the service keeps an httpOnly refresh
cookie; the access token is in memory and minted again on reload), `token` (the access token is kept in
`localStorage`, and on a 401 the session's `exchange` trades it, sent as the bearer, for a new one: a service
that allows this for a while after expiry keeps a person signed in across a short token lifetime), or `none`
(one long-lived token, kept in `localStorage`, and a 401 ends the session).

### The profile's grants: absent is not empty

`profile()` returns a `SessionProfile`: `id`, `name`, `email`, `roles`, and the grants the UI gates on.

| Field         | Type                 | Meaning                                                                                 |
| ------------- | -------------------- | --------------------------------------------------------------------------------------- |
| `permissions` | `string[]` or absent | What the caller holds, as `entity:action` (`product:read`, `product:purge`). See below. |
| `contexts`    | `string[]` or absent | The modules the store runs. The menu and the route guard drop a module not in the list. |
| `facts`       | object or absent     | What the service says about the workspace with the session, by name; read off the grants, so a screen need not ask. |
| `isOwner`     | `boolean` or absent  | Whether the caller owns the store, for screens that differ for the owner.               |

**Absent and empty are different answers, and an adapter must not turn one into the other.**

- `permissions` **absent** (the service does not send a list: an older service, or one that has none yet).
  A caller with a role is permitted everything, because a service that sends no grants does not redact
  either; a caller with no role is permitted nothing.
- `permissions` **present**, empty or not: the list is the whole answer. An empty list means the caller may
  do nothing that is gated, whatever roles they hold; a role that grants nothing hides everything. A listed
  caller holds exactly those permissions (and what a wildcard such as `product:*` or `*:read` covers).

`useAuth().can(permission)` and the engine's `callerHolds(permission)` both ask `holdsPermission`
(`src/auth/rbac.ts`), so they cannot disagree.

`contexts` **absent** filters nothing. When present, a menu item is dropped if its module is not listed: a
resource's module is the generated module it came from (compared case-insensitively), and a screen of the product's own names its module with `MenuItem.module`.
A resource route of an unrun module is a not-found, as if the resource did not exist. `useAuth().runs(module)`
answers the same question for a screen's own code (true when the session names no contexts or the module is
unnamed). `isOwner` is on `useAuth().user.isOwner`.

By default a resource gates on `<entity>:read` (the entity in snake_case, the spelling the generated
`permissions.ts` uses): its menu item and its route need it. A resource config's own `permissions` export
replaces that.

Optionally `saveLocale(locale)` where the backend keeps the person's language on the account: the profile then carries
`locale` too, and the Language menu saves a pick there ([i18n](i18n.md)).

Optionally `handover` (`create(target)`, `redeem(code)`): a one-time code that carries the signed-in
account to another workspace's admin on another host ([shell §7](shell.md)). A backend without it
leaves the person to sign in there.

**Two-factor sign-in.** `login` may answer a `SignInChallenge` (`{ kind: "two-factor", challenge, expiresAt? }`)
instead of a token, for an account that asks a code as well; then `completeSignIn(challenge, { code } |
{ recoveryCode })` returns the token, and the sign-in page shows its code step (six digits with
`one-time-code`, or a recovery code behind a switch). Optionally `twoFactor` (`status`, `enable(password)`,
`confirm(code)`, `disable`, `regenerateRecoveryCodes`) lets the person switch it on and off: `TwoFactorSection`
(`src/features/auth/TwoFactorSection.tsx`) draws it on an account page and draws nothing without it. Its
`codes` name the refusals the pages word (wrong code, locked, step ended, enrolment required); the defaults are
`two_factor_invalid`, `two_factor_locked`, `two_factor_challenge_expired` and `two_factor_enrollment_required`.
A 403 with the enrolment code on any call replaces the app with `TwoFactorEnrollmentPage`, which leads the person
through switching it on. A backend without a second step returns a token and offers none of these.

**Sign-in phone number.** Optionally `signInPhone` (`read`, `change({ phone, password, answer })`) lets the person
change or remove the number they sign in with: `SignInPhoneSection` (`src/features/auth/SignInPhoneSection.tsx`)
draws it on an account page, and draws nothing without it or for an account that has no number and may not set one.

**The Backbone flavour's auth paths.** By default the adapter reads `/api/v1/auth/*` (`login`, `refresh`, `logout`) and
the profile at `/api/v1/auth/me`, and offers no two-factor settings. A host whose service mounts
backbone-sapiens' gated auth router elsewhere says so once at startup, before the first render, with the
`set*` calls exported from `@/lib/api/adapters`:

| Call                             | Moves                                                                                               | Default           |
| -------------------------------- | --------------------------------------------------------------------------------------------------- | ----------------- |
| `setBackboneSignInBase(base)`    | `login`, the two-factor steps (`/login/mfa*`), the cookie `refresh` (`refreshPath`) and `logout`    | `api/v1/auth`     |
| `setBackboneProfilePath(path)`   | the profile read; the answer may be the full user or a slim `{ id, display_name, email_masked }`    | `api/v1/auth/me`  |
| `setBackboneTwoFactorBase(base)` | switches on the account page's two-factor section over sapiens' self-service `/mfa*` under `base`   | none (no section) |
| `setBackbonePasswordReset(on)`   | offers forgot and reset over sapiens' `/forgot-password` and `/reset-password` under the sign-in base, in the emailed-code mode | off (plain notice) |
| `setBackboneCasing(casing)`      | `"none"` turns the wire's casing bridge off, for a service that speaks snake_case end to end (below) | `"bridge"`        |

**A service that speaks snake_case end to end.** The stock `backbone` wire converts request bodies from snake_case to
camelCase and a response's `data` back (the [casing bridge](../guides/data-and-transport.md#the-casing-bridge-read-this)).
A product whose service reads and writes snake_case throughout keeps the Backbone sign-in and turns the bridge off:
`setBackboneCasing("none")`. The wire then changes nothing: a request body and a response reach their reader byte for
byte (`backbone.test.ts`, "backbone wire with no casing bridge"). The plain `api` client never bridged casing, so
hand calls are the same either way. The `salt` flavour has no bridge either, but it is a different backend (Laravel).

Sign-in follows sapiens' two-factor contract: an account with an authenticator is answered `{ mfa_required,
mfa_token }` (a `two-factor` challenge); one the host's policy holds until it enrols is answered
`403 MFA_ENROLMENT_REQUIRED` with an `mfa_token` (an `enrolment` challenge, answered through the adapter's
`enrolAtSignIn`: the sign-in page shows the QR code or the key, a code, then the recovery codes once); one inside the
policy's grace gets its token with `mfa_enrolment_due_at`, which `login` hands on as a `SignedIn` and
`TwoFactorGraceNotice` (drawn over every frame by `AppLayout`) turns into a dismissible note. The note takes clicks
only on its own card (its fixed box is pinned to the right edge and lets clicks through), and closing it is kept for
the tab in `tokenStore` (`getTwoFactorDueHidden` / `setTwoFactorDueHidden`): a route change, a frame swap or a reload
does not bring it back; a new sign-in, a sign-out or a changed grace date does. An adapter whose
backend asks for no password before switching on, off or renewing the recovery codes sets `twoFactor.passwordFree`:
the section then asks for none. A session adapter can name its own sign-in refusal codes with `twoFactorCodes`.
A product that must not let people switch it off passes `allowDisable={false}` (and a `disableNote` saying why and
who to ask, shown in the button's place) to `TwoFactorSection` or `TwoFactorPanel`. The adapter's `twoFactor` is one
object per base (`setBackboneTwoFactorBase`), so a screen can list it among an effect's inputs.

### Forgotten password: a link or an emailed code

`forgotPassword(http, email)` asks the service to mail a reset; `resetPassword(http, { token, email, password,
passwordConfirmation })` sets the new password. Both are optional: without `forgotPassword` the forgot page keeps a
plain notice, and without `resetPassword` the reset page says the reset happens elsewhere.

The mail carries one of two things, and the pages follow it:

| Mode   | What the mail carries                       | The pages                                                                                                                                              |
| ------ | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `link` | a link to `/reset-password?token=…&email=…` | the default. Forgot says where the link went and offers "Resend" after a wait; reset asks only the new password                                         |
| `code` | a short code (6 digits by default)          | forgot asks for the code and opens `/reset-password?email=…&sent=1`; reset asks the address, the code and the new password on one page, with "Send a new code" after the wait; the code goes to `resetPassword` as `token`; a code arriving in the address (`?token=`) is filled in |

The mode is the product's `setPasswordResetMode("code" | "link")` (`@/features/auth/forgotPassword`) when it calls
it, else the adapter's `passwordReset` (`"link" | "code"`), else `link`. `setResetCodeLength(n)` changes the code's
length (6), `setForgotResendSeconds(s)` or the adapter's `forgotPasswordResendSeconds` the wait before a new mail
(60 s). The Backbone flavour offers the code mode over sapiens with `setBackbonePasswordReset(true)`: `POST
<sign-in base>/forgot-password { email }` and `POST <sign-in base>/reset-password { email, token, new_password,
confirm_password }`. A refusal shows the service's own words, and what was typed is kept so a wrong code is fixed
without typing the passwords again.

### Allowed actions as permissions

Some services answer "what may this person do here" as the names of the acts they allow (`allowed_actions:
["reply_review", "refund_order"]`), not as `entity:action` permissions. A session adapter returns those as
`SessionProfile.actions` (a workspace adapter as `WorkspaceGrants.actions`, [workspace-context](workspace-context.md)),
and the product says once how each reads as permissions:

```ts
import { setActionPermissions } from "@/auth/actionPermissions";

setActionPermissions({ reply_review: "review:update", refund_order: ["order:refund", "payment:create"] });
// or a rule: setActionPermissions((actions) => actions.map((a) => a.replace(".", ":")));
```

The mapped permissions join `permissions` (absent stays absent only when the service sent neither list), so `can()`,
`callerHolds()`, menu items and locks answer from them. Without a mapping, and for a name the mapping leaves out, an
action is a permission as written: `can("reply_review")` holds.

## Refusals the service names by code

A refusal's `error.code` is read from the top of the body (`{ code }`) or from under `error` (`{ error: { code } }`),
for every status including a 429 limit. Three `set*` hooks let a product word and act on specific codes, each a
product's own call made once at startup:

- `setRefusalTexts([{ code, text }])` (`@/lib/api/serverSentences`): the words a refusal with that code is shown in,
  wherever its message is read (`getErrorMessage`, an alert, a toast). `text` is read when asked, so it follows the
  language.
- `setFreshCodeGate({ code, ask })` (`@/lib/api/client`): a 403 with that code is asked once more after `ask()`
  answers true (a prompt for a fresh authenticator code, for a critical act); several calls refused at once share one
  prompt, which is the product's to arrange. A cancelled prompt hands the refusal back as it came. The client's retry
  limit is two, so a call refused first for its token and then for a code is still tried again.
- `setSessionEndReasons([{ code, text }])` (`@/auth/sessionEnded`): a refresh refused with one of these codes ends the
  session as before, and the sign-in page says the words until the next sign-in begins.

`setShellBanner(Component | null)` (`@/shell/banner`) names a band both layout frames draw above every screen (for
something a person must hear on every page); it is not drawn on the sign-in pages.

## The salt flavour

For any salt-laravel application: the generic `ApiResourcesController` at `/api/v1/{collection}` and Passport auth.
Built from salt-laravel's and laravel-search-query's source (`routes/api.php`, `Controllers/Traits`, `Filters`); the
behaviour is exercised against a fake salt service in `salt.server.test.ts`. How to point an admin at one:
[data-and-transport](../guides/data-and-transport.md#pointing-the-admin-at-a-salt-laravel-service).

**Paths.** Salt has no module segment. A client generated with an empty module already calls
`/api/v1/<collection>`; `setSaltModules([...])` names module segments to drop, and `registerSaltCollections({...})`
maps a generated collection (`<module>/<collection>` or bare) to the salt one.

| Backbone                                                              | salt                                                   |
| --------------------------------------------------------------------- | ------------------------------------------------------ |
| `GET`, `POST` on the collection                                       | same                                                   |
| `GET`, `PUT`, `PATCH`, `DELETE /{id}`                                 | same (`DELETE` is the soft delete)                     |
| `GET /trash`                                                          | same                                                   |
| `GET /trash/{id}`, `GET /{id}/deleted`                                | `GET /{id}/trashed`                                    |
| `POST /{id}/restore`                                                  | same                                                   |
| `DELETE /trash/{id}`                                                  | `DELETE /{id}/delete` (hard delete)                    |
| `POST /delete/bulk` `{ ids }`                                         | `DELETE /selected` `{ selected }`                      |
| `POST /restore/bulk` `{ ids }`                                        | `POST /selected/restore` `{ selected }`                |
| `POST /restore/all`                                                   | `POST /all/restore`                                    |
| `DELETE /trash/bulk` `{ ids }`                                        | `DELETE /selected/delete` `{ selected }`               |
| `DELETE /empty`                                                       | `DELETE /all/delete`                                   |
| `PATCH /bulk` `{ ids, patch }`                                        | `PATCH /selected/patch` `{ selected, patch }` (1)      |
| `POST /bulk/preview` `{ ids, patch }`                                 | `POST /selected/preview` `{ selected, patch }` (1)     |
| `GET /import/template`                                                | same (1)                                               |
| `POST /import/check`, `POST /import/apply` `{ rows, updateExisting }` | same, `{ rows, update_existing }` (1)                  |
| `POST /import`, `POST /export`, `GET /report`                         | same (salt-laravel's own import and export do no work) |

(1) Salt-laravel has no route for these; a service adds them for the collections it lets take a bulk edit. Where it
does not, the preview answers 404 and the bulk-edit dialog says the list takes no bulk edit.

Refused (`UnsupportedOperation`): `POST /bulk`, `/upsert`, `/count`, `/trash/count`, `/aggregate`, `HEAD /{id}`,
`PUT /bulk`, cursors, and any operator below that salt does not have (`or`).

**Query.** `page`, `limit` (clamped to 100) and `search` keep their names (salt's search is `ilike` over every
column). `field=v` and `field[eq]=v` stay; `ne`/`noteq` → `notEq`; `gte`/`gteq` → `gtEq`; `lte`/`lteq` → `ltEq`;
`gt`, `lt`, `like`, `notlike`, `startwith`, `endwith` stay; `ilike`, `contain` and `notcontain` lose a wildcard
written at either end (salt adds its own); `in`, `notin`, `between`, `notbetween` go as items (`field[in][]=a`),
because one value is taken whole; `isnull`, `isnotnull` → `field[isnull]=1`. Every sort form → `orderby[field]=asc|desc`;
`include` → `relationship[]=name`; `fields`, `searchfields` and `estimate` are dropped (salt would select the engine's
projection names, camelCase and relation names among them, as columns and fail).

A model can filter a field with a method of its own (`public function tracking_status($query, $value)`), which
laravel-search-query hands the parameter as it came: such a method reads `field=v` or a comma list `field=a,b`, and
`field[in][]=a` reaches it as an array it cannot read. `setSaltMethodFilters({ <salt collection>: ["field"] })` names
those fields; on them `eq` goes as `field=v` and `in` as `field=a,b`, and any other operator is refused.

**Responses.** `{ app, status, code, message, errors, data, meta: { recordsTotal, recordsFiltered } }` becomes
`{ success, data, meta: { total, page, limit, total_pages } }`; one record becomes `{ success, data }`. Salt counts
`recordsFiltered` as `count() ?: recordsTotal`, so a filter matching nothing reports the table's size: a first page
with no rows is read as 0, and a short page closes the count. A refusal (`{ message, errors: { field: [...] } }`, 400)
is read by `normalizeError` like any other.

**Session.** `POST /api/v1/user/login` (`{ email, password, remember_me }`) → `data.token.access_token` (a Passport
personal access token); `GET /api/v1/user/profile` → `data` (the user, with spatie `roles`) and `permissions` beside
it; `DELETE /api/v1/user/logout`. These are the `AuthController` routes of a salt-laravel application, checked
against a running one; `setSaltAuthPaths({ login, profile, logout })` points elsewhere. With no refresh route the
session is `refresh: "none"`. A service that trades a token for a new one names it, `setSaltAuthPaths({ refresh })`,
and the session becomes `refresh: "token"`: the route is called with the current bearer and answers
`data.token.access_token`.
Permissions keep salt's spelling and add the generated one (`categories.read.*` → `category:read`; `destroy` →
`:delete`; `delete` → `:purge`; `*` parts stay wildcards). No `permissions` key leaves the profile's list absent.

**What the service decides.** A filter on a column missing from the model's `$filters` is silently ignored (an
unfiltered list); salt-laravel's generic controller does not enforce its own permission check (it builds a 401 and
drops it), so the server is not yet the authority a hidden button assumes.

### A related record's column

A filter on a field spelt with a dot (`showcases.showcase_id[eq]=s1`, a relation path before the last dot) becomes
laravel-search-query's relation filter, `relationship[showcases][showcase_id]=s1`: the rows that have a related
record with that value. It matches by equality, one value; any other operator, or several values, is refused
(`UnsupportedOperation`) rather than dropped. A list filter on such a field names its choices and takes one at a
time (`relation`, `single`; see [list tabs and filters](list-tabs-filters.md)).

### Files linked to a record

The salt flavour keeps a record's photos through salt-laravel-file's own collection (`saltFiles`, exported by the
flavours as `recordFiles`): a file is a row of `files` naming its owner by `foreign_table` and `foreign_id`, under a
`directory`, in its place (`order`, 0 first).

| Call      | Request                                                                                                    |
| --------- | ---------------------------------------------------------------------------------------------------------- |
| `list`    | `GET /api/v1/files?foreign_table=…&foreign_id=…&directory=…&limit=100`                                     |
| `upload`  | `POST /api/v1/files`, multipart: `file`, `directory`, `foreign_table`, `foreign_id`, `type=image`, `order` |
| `remove`  | `DELETE /api/v1/files/{id}/delete`: the row and the stored file go (a plain `DELETE` only hides the row)   |
| `reorder` | none in salt: a service with a route of its own names it with `setSaltFilesReorder(fn)`                    |

A file is never sent with the record's own request. Salt's `Fileable` fields do take files that way, but on an
update they replace a stored file of the same directory instead of adding one, and they skip the checks a service
puts on its `files` route (type, size, how many). A new record's files are uploaded under a key the form holds (its
code); the service moves them to the record's id when it creates it. See `RecordFilesField` in
[shared parts](shared-parts.md).

## `PeopleAdapter`: the team

A flavour that keeps a team adds a `people` adapter beside its wire and session: members, roles,
invitations, and the public preview and accept of an invitation. Any build, whatever its flavour, can give one with
`setPeople({ adapter })`. Only `members` is required: every other call is optional, and the team screens hide the
control of a call the adapter lacks. See [people](people.md).

## Adding a flavour

Implement `WireAdapter` and `SessionAdapter` (`types.ts`; and `PeopleAdapter` if it keeps a team), register them in `adapters/index.ts`, and
give each behaviour a test beside it. Throw `UnsupportedOperation` for what the backend cannot express.
Do not edit a generated file: if the adapter cannot express something, the gap is in the adapter.
