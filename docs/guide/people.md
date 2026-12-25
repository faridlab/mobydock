# People and keys

`orcargo serve` lets in people with an account, and programs with a key. (`orcargo web` has neither: it has one key, for you.)

The page does not sign in yet. Everything here works through the API, which [api.md](../api.md) describes.

## The first account

```sh
orcargo serve          # in a terminal, it shows the link while there is nobody
orcargo setup-link     # or, beside a panel that runs already, such as a service
```

The link works once, for 30 minutes. What follows `#setup=` is its code. Run the command as the panel's user, with the same
`ORCARGO_DATA`, and with `--port` when the panel does not listen on 7410. A link is shown in a terminal only, never in a pipe or a
log; over SSH use `ssh -t`.

Until the page does it, send the code yourself. Put the request in a file that only you can read, so that the password is in no
history of your shell, and remove the file afterwards:

```sh
curl -H 'Content-Type: application/json' -d @setup.json http://127.0.0.1:7410/api/v1/setup
# setup.json: {"code": "...", "name": "ann", "password": "at least 12 characters"}
```

The answer holds the session `token`. Send it as a header from a file, so that it is not on the command line:

```sh
curl -H @session.header http://127.0.0.1:7410/api/v1/me
# session.header: Authorization: Bearer <token>
```

## Roles

| | viewer | operator | admin | owner |
|---|---|---|---|---|
| See stacks, status, versions and activity | yes | yes | yes | yes |
| Read logs; check, start, stop, restart, update, go back | | yes | yes | yes |
| Take a stack off the list; manage viewers and operators | | | yes | yes |
| Manage admins and owners; require an authenticator app | | | | yes |

Admins invite somebody with `POST people`, and give them the code of the link, which works once, for 3 days. The person chooses a
password with `POST link`.

## Keys for programs

A signed-in person makes a key with `POST keys`: a name, a role (at most operator, and their own) and how many days it works (90
unless said, at most 365). It is shown once, starts with `orc_`, and reaches the stacks and the activity only. It ends with its
person: when they are removed, shut out or reset, or their role falls below that of the key.

## Locked out, or an account in wrong hands

```sh
orcargo reset-password ann                      # in a terminal of the machine
orcargo reset-password ann --shut-out-others    # when another account cannot be trusted
```

The first ends the password, authenticator app, sessions and keys of `ann` **at once**, and shows a link with which `ann` chooses a
new password. It names the other owners who can still sign in. The second makes `ann` the only one who gets in, as an owner:
everybody else is shut out and needs a new link from `ann`. It asks first; `--yes` skips the question.

Who can run these controls Docker on the machine already.

## What to know

- A session ends after 7 days without use, 30 days in any case, at sign-out and when the password changes. All sessions end when
  `serve` starts, unless the system holds its port (the systemd service).
- Wrong passwords and codes make the next try wait.
- The page sends what it holds to whoever listens on the port. Through an SSH tunnel, use `-o ExitOnForwardFailure=yes`.
- Keep the data folder: it holds the accounts, and `secret.key`, without which `serve` does not start.
