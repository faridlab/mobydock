# The API of `orcargo serve`: what each address takes and answers

For who builds the page. [panel.md](panel.md) says who may call which address, and why. A test sends every request shown here
and compares what comes back, so this page is true: `src/accounts/tests/shapes.rs`.

## Every request

- Everything is under `/api/v1/`, on `127.0.0.1`. Send `Authorization: Bearer <token or key>`, except at the addresses for
  nobody: `hello`, `setup`, `session`, `link/look` and `link`.
- What is not a `GET` needs `Content-Type: application/json`, and an `Origin`, when sent, must be the panel's own.
- A request that takes nothing may have an empty body or `{}`. A field that is not shown here is refused.
- A field that is shown with a value and marked "may be left out" may also be `null`.
- A time is in seconds since 1970. A role is `viewer`, `operator`, `admin` or `owner`.
- A link that the panel gives is a `code`. The page shows `<its own origin>/#link=<code>`; the terminal's first link is
  `#setup=<code>`.

## Refusals

A refusal is a sentence as plain text, to show as it is, except where the page has to do something:

| Status | When |
|---|---|
| 400 | The request is not what the address takes (a body is always one object), or a name, password or number of days is not allowed |
| 401 | Nobody is known: sign in. At `session`, the name, password or code is wrong |
| 403 | The role is not enough, or it is yourself. At `me/confirm` and `me/password`, a wrong password or code |
| 403 `{"needs":"confirm"}` | Give the password again with `POST me/confirm`, then repeat |
| 403 `{"needs":"authenticator"}` | Set up an authenticator app first |
| 404 | No such address, or no person, key or stack with this number |
| 409 | It does not fit what is there now, such as a name that is taken |
| 410 | The link does not work any more |
| 429 | Wait as many seconds as `Retry-After` says: too many wrong tries, too many requests of one person at once (8, of which 4 by keys), or a stack that answers slowly |
| 503 | With `Retry-After`: too many requests or strangers at this moment, or who asks cannot be told now; try again, and keep the session. Without: a stack that cannot be used |

## Answers that come in parts

- `GET stacks/<n>/history` gives `{"attempts": [...], "next": <number or null>}`: the newest 50 changes, oldest first. When
  `next` is a number, `?before=<next>` gives the 50 before them.
- `GET stacks/<n>/job` gives the newest lines that fit in 256 KiB, from the number asked for with `after=` on. `left_out` says
  how many lines before them are not in the answer. A line longer than a whole answer is cut and says so; `next` is still what to ask with `after=` for what comes later.

## Before signing in

### `GET hello`

`mode` is `key` for `orcargo web`, where the page asks for its key, and `people` for `serve`. With `setup` there is nobody
yet, and the link of the terminal makes the first account.

```json answer
{ "mode": "people", "setup": true }
```

### `POST setup`

```json request
{ "code": "of the link", "name": "ann", "password": "at least 12 characters" }
```

```json answer
{ "token": "the session", "device": "keep it in this browser" }
```

### `POST session`

`code` is the code of the authenticator app, and `device` what this browser got the last time; both may be left out.

```json request
{ "name": "ann", "password": "secret words here", "code": "123456", "device": "kept by this browser" }
```

```json answer
{ "token": "the session", "device": "keep it in this browser" }
```

```json answer
{ "needs": "code" }
```

### `POST link/look`

`kind` is `invitation`, `reset` or `first_owner`; for the last one `name` is `null`.

```json request
{ "code": "of the link" }
```

```json answer
{ "kind": "invitation", "name": "vic", "role": "viewer" }
```

```json answer
{ "kind": "first_owner", "name": null, "role": "owner" }
```

### `POST link`

```json request
{ "code": "of the link", "password": "at least 12 characters" }
```

```json answer
{ "token": "the session", "device": "keep it in this browser" }
```

## Your own account

### `DELETE session`

```json answer
{}
```

### `GET me`

With `must_set_up`, the page shows only the setting up of an authenticator app and signing out.
`terminal_link_until` is not `null` while a link made in the terminal for this person still works: using another link does not
end it, so the page says until when.

```json answer
{
  "id": 1, "name": "ann", "role": "owner", "authenticator": false, "must_set_up": false, "terminal_link_until": null,
  "sessions": [{ "id": 1, "made": 1800000000, "seen": 1800000000, "current": true }]
}
```

```json answer
{
  "id": 1, "name": "ann", "role": "owner", "authenticator": false, "must_set_up": false,
  "terminal_link_until": 1800001800, "sessions": [{ "id": 1, "made": 1800000000, "seen": 1800000000, "current": true }]
}
```

### `POST me/password`

`code` may be left out. `keys` are the keys of the person, which stay: offer to end them.

```json request
{ "old": "the password of now", "new": "the new password", "code": "123456" }
```

```json answer
{
  "keys": [{ "id": 1, "person": 1, "person_name": "ann", "name": "ci", "role": "viewer", "made": 1800000000,
             "ends": 1807776000, "used": null }]
}
```

```json answer
{ "needs": "code" }
```

### `POST me/confirm`

`code` may be left out.

```json request
{ "password": "the password of now", "code": "123456" }
```

```json answer
{}
```

```json answer
{ "needs": "code" }
```

### `POST me/authenticator`

First with nothing: the secret is shown this once. Then with a code of the app.

```json request
{}
```

```json answer
{ "secret": "base32, to type into the app", "address": "otpauth://... for a picture to scan" }
```

```json request
{ "code": "123456" }
```

```json answer
{}
```

### `DELETE me/authenticator`

```json answer
{}
```

### `DELETE me/sessions`

Signs out everywhere else.

```json answer
{}
```

## People

For admins and owners. `invited` never had a password; `shut_out` had one taken away; both wait for a link.

### `GET people`

`seen` is `null` for who never signed in.

```json answer
[
  { "id": 1, "name": "ann", "role": "owner", "authenticator": false, "invited": false, "shut_out": false,
    "seen": 1800000000 },
  { "id": 2, "name": "new.one", "role": "viewer", "authenticator": false, "invited": true, "shut_out": false,
    "seen": null }
]
```

### `POST people`

```json request
{ "name": "vic", "role": "viewer" }
```

```json answer
{ "id": 2, "code": "of the link, shown once, for 3 days" }
```

### `PATCH people/<id>`

```json request
{ "role": "operator" }
```

```json answer
{}
```

### `DELETE people/<id>`

```json answer
{}
```

### `POST people/<id>/link`

```json answer
{ "code": "of the link, shown once" }
```

### `POST people/<id>/shut-out`

```json answer
{}
```

## Keys for programs

A key starts with `orc_`. It is sent like a session, and reaches the stacks, the activity, `GET addresses` and, as an
operator, `POST addresses/<id>/look` only.

### `GET keys`

`used` is `null` for a key that was never used.

```json answer
[
  { "id": 1, "person": 1, "person_name": "ann", "name": "ci", "role": "viewer", "made": 1800000000, "ends": 1807776000,
    "used": null },
  { "id": 2, "person": 1, "person_name": "ann", "name": "ci", "role": "operator", "made": 1800000000,
    "ends": 1807776000, "used": 1800000000 }
]
```

### `POST keys`

`days` may be left out: 90.

```json request
{ "name": "ci", "role": "operator", "days": 30 }
```

```json answer
{ "id": 1, "key": "orc_..., shown once", "ends": 1802592000 }
```

### `DELETE keys/<id>`

```json answer
{}
```

## The panel

### `GET activity`

Newest first, 50 at a time. `next` is what to ask for the older ones with `?before=`, or `null`. `unread` are the numbers of
stacks whose files cannot be read. `by` says who: a person, a key and its person, the user of a terminal, `{"kind":"web_key"}`,
or `null` for somebody unknown. An entry is one of three, told apart by `source`:

- `panel`: signing in, and changes to people, keys and the list. `what` is a word such as `invited`; `person` is the person of
  a key, else empty. Only admins and owners get those about people. `taken_back` is the terminal shutting everybody out.
- `version`: an update, rollback or first start, from the history of a stack. `finished` and `ending` are `null` when it was
  interrupted or runs; `job` is the change of the page that did it, else `null`.
- `job`: anything else that was ordered on a page, such as a restart. `finished` and `problem` may be `null`.

A viewer reads "an operator can read why" in `message` and `problem`.

```json answer
{
  "entries": [
    { "source": "panel", "at": 1800000000, "by": { "kind": "person", "id": 1, "name": "ann" }, "what": "signed_in",
      "about": "ann", "person": "" },
    { "source": "panel", "at": 1800000000, "by": null, "what": "setup_link", "about": "the first owner", "person": "" },
    { "source": "panel", "at": 1800000000, "by": { "kind": "person", "id": 1, "name": "ann" }, "what": "key_made",
      "about": "operator: ci", "person": "ann" },
    { "source": "job", "at": 1800000000, "by": { "kind": "key", "id": 1, "name": "ci", "person_id": 1, "person": "ann" },
      "stack": 0, "name": "shop", "environment": "dev", "job": 1, "title": "Start everything", "finished": null,
      "running": false, "problem": "what went wrong" },
    { "source": "version", "at": 100, "by": null, "stack": 0, "name": "shop", "environment": "dev", "change": "update",
      "from": "1.0", "to": "1.1", "finished": 101, "ending": "failed", "message": "what went wrong", "job": null }
  ],
  "next": null,
  "unread": []
}
```

### `GET settings`

`would_stop` counts who has no authenticator app: people, who could then only set one up, and their keys.

```json answer
{ "authenticator_required": false, "would_stop": { "people": 1, "keys": 1 } }
```

### `PATCH settings`

For owners. One without an authenticator app of their own cannot require one.

```json request
{ "authenticator_required": true }
```

```json answer
{ "stopped": { "people": 1, "keys": 1 } }
```

### `POST apps/image`

A confirmed owner session makes a stack from an image reference. The number identifies the stack
when the panel refreshes its list.

```json request
{"name":"site","image":"nginx:1.28"}
```

```json answer
{"number":1}
```

### `POST apps/catalogue`

A confirmed owner makes a stack using `postgresql`, `mariadb`, `valkey`, `uptime_kuma`, or `gitea`.

```json request
{"name":"database","recipe":"postgresql"}
```

```json answer
{"number":2}
```

### `GET stacks/<id>/variables`

The names of a managed app's variables and whether they are secret.

```json answer
[{"name":"KEY","secret":true}]
```

### `POST stacks/<id>/variables`

A confirmed owner sets a variable. Its value is used on the next start or update.

```json request
{"name":"KEY","value":"synthetic-secret","secret":true}
```

```json answer
{}
```

### `DELETE stacks/<id>/variables`

A confirmed owner removes a variable from future starts.

```json request
{"name":"KEY"}
```

```json answer
{}
```

### `POST stacks/<id>/remove`

A freshly confirmed owner orders removal of a managed app. The job makes the final backup first.
Its ID is used with the stack's usual job endpoint.

```json request
{"name":"database"}
```

```json answer
{"id":1}
```

### `DELETE stacks/<id>`

Takes the stack off the list. Nothing of the stack is touched.

```json answer
{}
```

## Addresses

The names under which visitors reach the stacks of the list; [addresses.md](addresses.md) has the rules. A change is only kept
by the panel; `serve` applies it within seconds. `orcargo web` answers the two that look, and only when it shows the list.
An address of a settings file has no `id` to look at again: `GET addresses` looks at all of them.

### `GET addresses`

What `orcargo gateway status --json` prints, with `seen_seconds_ago`, the age of the list, and `before_a_change: true` when
something was added, removed or given after it was looked at. While a look runs, which can take long when names do not answer,
this answers at once with the last list; before the first one it waits, and may answer `429`.

`gateway.state` is `not_installed`, `running`, `stopped`, `missing`, `foreign` or
`unknown`. `gateway.public` says whether it is open to everybody; a public one serves public names with certificates, and no
`.localhost` name, and then has `https_port`. `gateway` may also have `current` (whether it runs the Caddy of this program),
`refused` and `detail`.

The `state` of an address is `works`, `not_answering`, `stopped`, `name_taken`, `name_free`, `too_many`, `no_service`,
`not_reachable`, `waiting`, `refused`, `not_served`, `waits_for_dns`, `dns_unknown`, `waits_for_certificate`,
`certificate_failed`, `gateway_down` or `unknown`; more may come, and one that is not known is never good. `not_answering` is
also an app that only sends visitors on to the https address they asked for; `detail` then says so. `from` is `added`
or `settings_file`; only an added one has an `id`. An address may also have `decoded` (the name with its `xn--` parts read),
`taken_by` (a stack, as in `stack`), `detail`, `record` (the DNS records to make, such as
`[{"type": "A", "name": "shop.example.com", "value": "203.0.113.7"}]`; `value` is left out when the machine does not know its
public address) and `certificate` (how long it still holds). A viewer reads "an operator can read
why" for `refused` and `detail`, so also for why a certificate was refused.

```json answer
{
  "format": 1,
  "seen_seconds_ago": 0,
  "gateway": { "state": "not_installed", "port": 0, "public": false },
  "addresses": [
    { "id": 1, "name": "shop.localhost", "url": "http://shop.localhost",
      "stack": { "number": 1, "name": "shop", "environment": "dev" },
      "service": "web", "port": 8080, "from": "added", "state": "gateway_down" }
  ],
  "notes": []
}
```

### `POST addresses`

`stack` is the number of a stack of the list; `port` is the one inside the container. An important act. `409` says why a name
cannot be had: taken, added already, no such service. A name that the gateway of this kind does not serve is kept, and its
state says `not_served`. That a public name leads here can be told in the terminal only, with `--leads-here`.

```json request
{ "stack": 1, "name": "shop.localhost", "service": "web", "port": 8080 }
```

```json answer
{ "id": 1, "next": "a sentence about what happens now" }
```

### `POST addresses/<id>/look`

Looks again now, for an added address; the answer is that of `GET addresses`. DNS is asked about a public name once a minute
at most, however often somebody looks: when it was asked too lately, the answer also has `dns_again_in_seconds`.

```json answer
{
  "format": 1,
  "seen_seconds_ago": 0,
  "gateway": { "state": "not_installed", "port": 0, "public": false },
  "addresses": [
    { "id": 1, "name": "shop.localhost", "url": "http://shop.localhost",
      "stack": { "number": 1, "name": "shop", "environment": "dev" },
      "service": "web", "port": 8080, "from": "added", "state": "gateway_down" }
  ],
  "notes": []
}
```

### `POST addresses/give`

Gives a name that became free to a stack that asks for it. An important act.

```json request
{ "stack": 1, "name": "shop.localhost" }
```

```json answer
{ "next": "a sentence about what happens now" }
```

### `DELETE addresses/<id>`

An important act. Nothing of the stack is touched; an address of a settings file is removed there.

```json answer
{ "next": "a sentence about what happens now" }
```

## The stacks

`stacks`, `stacks/<id>/...` and `problems` answer as for `orcargo web`; their shapes are typed in
`webapp/src/orcargo/api.ts`. A stack created by Orcargo includes `"managed": true` in the list.

`GET stacks/<id>/services`, for an admin, lists the services of the Compose file with the ports it names, to choose from:
`[{"name": "web", "ports": [8080], "on_host": false}]`.
