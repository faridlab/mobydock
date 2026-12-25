# The panel: people, roles and keys

- **Status:** accepted as the plan for 0.5.0. Built in pieces; the [roadmap](roadmap.md) says which are done.
- The tests named here are the proof. When code and this page differ, one of them is wrong: do not just change the page.

## Two ways to open the same page

| | `orcargo web` | `orcargo serve` |
|---|---|---|
| For | One person, now and then, on their own machine | A machine that runs for others, always |
| Stacks | The folders you name, or the one here | The list of `orcargo stacks` |
| Who gets in | Whoever has the key in `web.key` | People with an account, and keys with a name |
| Alerts | No | Yes, for every stack that sets `watch` |
| Starts with the machine | No | Yes, after `orcargo service install` |

Both are the same server and the same rules. They differ in one part: what answers "who is this?". Both listen on `127.0.0.1` only.

## Who may do what

| | viewer | operator | admin | owner |
|---|---|---|---|---|
| See stacks, status, versions and activity | yes | yes | yes | yes |
| Read logs, and what a change showed | | yes | yes | yes |
| Run the checks, start, stop, restart, update, go back, answer a question | | yes | yes | yes |
| Add a stack to the list, or take it off | | | yes | yes |
| Invite, change and remove viewers and operators; end their keys | | | yes | yes |
| The same for admins and owners | | | | yes |

- **A viewer reads no logs.** Logs hold data of customers.
- **There is always an owner.** The last one cannot be removed or made something less.
- **Nobody raises themselves.** A person gives at most a role that the table lets them manage, and never changes their own.
- **A role counts from the next request on,** because it is read with every request, not kept in the session.
- **One table in the code.** Every address of the API names the right it needs; one without a right does not compile or is
  refused. *Proof:* one test asks every address with every role, every kind of key and nobody.

## Signing in

- **The first owner.** While there are no people, `serve` makes a code of 32 random bytes and shows a link that holds it after a
  `#`, on a terminal only; as a service it is read with `orcargo setup-link`. It works once, for 30 minutes, and only while there
  are no people. *Proof:* two requests at the same moment make one owner.
- **Passwords:** 12 to 256 characters, any of them, and not one of the well-known ones. Stored as Argon2id (19 MiB, 2 rounds).
  At most two are computed at the same time, so sign-in cannot take the memory of the apps.
- **A wrong password costs time.** After five wrong ones for a name, the next try waits 1 second, then twice as long each time, up
  to five minutes. The count is in the database, so a restart does not clear it. A name that does not exist costs the same time and
  gives the same answer. Every request comes from this machine or its tunnel, so an address says nothing and is not used.
  People who are signed in do not notice it, and `orcargo reset-password` clears it.
- **An authenticator app** (TOTP, RFC 6238) is offered to everybody and can be made required for all by an owner. One step early or
  late is accepted, and a code works once. Its secret is sealed in the database.
- **A session** is 32 random bytes; the database holds only its SHA-256. It ends after 7 days without use, after 30 days in any case,
  at sign-out, and when the password or the authenticator changes or the person is removed. The page sends it in a header, as it
  does with the key today: a cookie would go to every port of this machine.
- **Important acts ask for the password again** when the last time is more than 10 minutes ago: people, roles, keys, the
  authenticator, and the list of stacks.
- **Locked out:** `orcargo reset-password <name>` on the machine makes a link that works once, for 30 minutes. It also takes the
  authenticator away and ends every session of that person. Who can run it already controls Docker. For others, an admin
  makes such a link on the page.
- **An invitation** is the same kind of link, for 3 days: the person chooses the password.

## Keys for programs

- A key has a name, a role and an end (at most one year ahead; 90 days unless chosen). It is shown once. The database holds its
  SHA-256, and when it was last used.
- **At most operator.** No key can touch people, keys or the list, whoever made it.
- **It ends with the person who made it,** and never does more than that person may do now.
- It starts with `orc_`, so that scanners for leaked secrets can find it.

## Who did it

Every change writes down who asked for it: in the first line of its job file, in the history of versions, and in the activity.
From a terminal that is the name of the system's user; from a key, the name of the key and of its person. Signing in, a wrong
password after the fifth, and every change to people, roles, keys and the list go into the activity of the panel too, which
nobody can edit there. Names of people are shown to people who are signed in, never in alerts.

## The API

Everything is under `/api/v1/`, in JSON. "Right" is the lowest role. `web` with its key counts as an operator, and has no
people, keys or list to manage.

| Address | Right | What |
|---|---|---|
| `GET hello` | nobody | `{"mode": "key" \| "people", "setup": bool}`: which sign-in to show. Nothing else, no version |
| `POST setup` | the code | `{code, name, password}` makes the first owner, and gives a session |
| `POST session` | nobody | `{name, password, code?}` gives `{token}`; `{"needs": "code"}` when an authenticator is set and the password is right |
| `DELETE session` | viewer | Sign out here |
| `GET me` | viewer | Name, role, authenticator, sessions |
| `POST me/password`, `POST me/confirm` | viewer | Change it; give it again for an important act |
| `POST me/authenticator`, `DELETE me/authenticator` | viewer | Begin (secret, shown once) and finish with a code; take it away |
| `DELETE me/sessions` | viewer | Sign out everywhere else |
| `POST link`, `GET link` | the link | See whose invitation or reset it is; choose the password |
| `GET people` | admin | Name, role, authenticator yes or no, last seen |
| `POST people`, `POST people/<id>/link` | admin | Invite; a new link for who is locked out |
| `PATCH people/<id>`, `DELETE people/<id>` | admin | Role; remove |
| `GET keys`, `POST keys`, `DELETE keys/<id>` | operator | Your own; an admin also sees and ends those of people they manage |
| `GET activity` | viewer | Changes of every stack and of the panel, newest first; entries about people for admins only |
| `GET problems` | viewer | What the alerts see now, since when, and how many messages wait |
| `POST stacks`, `DELETE stacks/<id>` | admin | The list |
| `GET stacks`, `stacks/<id>/status`, `history`, `jobs`, `usage` | viewer | As today |
| `GET stacks/<id>/check`, `logs`, `job` | operator | As today; `check` runs commands of the stack |
| `POST stacks/<id>/act`, `reply` | operator | As today |

Refusals: `401` when nobody is known, `403` when the role is not enough, `403` with `{"needs": "confirm"}` when the password must
be given again, `429` with `Retry-After` for the waiting time. A person who may not see something gets the same answer as when it
does not exist.

## What we decided against

| Idea | Why not |
|---|---|
| Accounts in `orcargo web` too | A person alone on their laptop gains nothing; the key file already belongs to them |
| Roles for each stack | Every app of one machine shares Docker. A role for one stack would promise a wall that is not there |
| Lock an account after wrong passwords | Anybody could lock the owner out |
| Codes to print for a lost phone | `reset-password` on the machine and a link from an admin do the same, with nothing to lose |
| Signing in with GitHub or Google | It needs a public address, which comes in 0.11.0 |
