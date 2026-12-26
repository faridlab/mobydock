# People and keys

`orcargo serve` lets in people with an account, and programs with a key. (`orcargo web` has neither: it has one key, for you.)

## The first account

```sh
orcargo serve          # in a terminal, it shows the link while there is nobody
orcargo setup-link     # or, beside a panel that runs already, such as a service
```

Open the link in your browser and choose a name and a password of 12 characters or more. It works once, for 30 minutes. Run the
command as the panel's user, with the same `ORCARGO_DATA`; it finds the running panel and its port there. For a service
installed as root that is `sudo orcargo setup-link`, with `ORCARGO_DATA` written after `sudo` when you use it. A link is shown in a
terminal only, never in a pipe or a log; over SSH use `ssh -t`.

After that you sign in on the page. After a few wrong tries the next one has to wait, and the page counts the seconds down.
Programs can do the same through the API, which [api.md](../api.md) describes.

## Roles

| | viewer | operator | admin | owner |
|---|---|---|---|---|
| See stacks, status, versions and activity | yes | yes | yes | yes |
| Read logs; check, start, stop, restart, update, go back | | yes | yes | yes |
| Take a stack off the list; manage viewers and operators | | | yes | yes |
| Manage admins and owners; require an authenticator app | | | | yes |

**Invite somebody** on the People screen: give a name and a role, copy the link and send it to them yourself. It is shown once
and works once, for 3 days; with it they choose a password. On the same screen you change a role, which counts from their next
request on, or:

- **Reset link:** for who forgot their password. It works once, for 30 minutes. Nothing changes until it is used.
- **Shut out:** for an account in wrong hands. Password, authenticator app, sessions and keys end at once; a reset link lets the
  real person back in.
- **Remove:** the account is gone. What it did stays in the activity.

You are offered only what your role may do, and nothing about yourself. Before an act that matters the page asks for your
password again, when you last gave it more than ten minutes ago.

## Your authenticator app

On **My account**, scan the picture with the app, or type the letters into it, then type the code that the app shows. From then
on signing in asks for a code. An owner can require one of everybody on **Settings**, which says first how many people and keys
that stops; who has none can then only set one up.

## Keys for programs

Make a key on **My account**: a name, a role (at most operator, and your own) and how many days it works (90
unless said, at most 365). It is shown once, starts with `orc_`, and reaches the stacks, the activity and the addresses only, which it cannot change. It ends with its
person: when they are removed, shut out or reset, or their role falls below that of the key.

## Locked out, or an account in wrong hands

```sh
orcargo reset-password ann                      # in a terminal of the machine
orcargo reset-password ann --shut-out-others    # when another account cannot be trusted
```

The first ends the password, authenticator app, sessions and keys of `ann` **at once**, and shows a link with which `ann` chooses a
new password. It names the other owners who can still sign in. The second makes `ann` the only one who gets in, as an owner:
everybody else is shut out and needs a new link from `ann`. It asks first; `--yes` skips the question.

Run them as `setup-link` is run: as the panel's user, so with `sudo` for a service installed as root.

Who can run these controls Docker on the machine already.

## What to know

- A session ends after 7 days without use, 30 days in any case, at sign-out and when the password changes. All sessions end when
  `serve` starts, unless the system holds its port (the systemd service).
- Wrong passwords and codes make the next try wait.
- The page sends what it holds to whoever listens on the port. Through an SSH tunnel, use `-o ExitOnForwardFailure=yes`.
- Keep the data folder: it holds the accounts, and `secret.key`, without which `serve` does not start.
