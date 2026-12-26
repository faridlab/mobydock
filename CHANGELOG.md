# Changelog

What changed for people who use Orcargo. Versions follow [semantic versioning](https://semver.org); before 1.0, a minor version may
break something, and says so here.

## [0.6.0] - 2026-12-26

Names for stacks, on your own machine and on a server.

**Before you upgrade:** once this version has opened the data folder, 0.5.0 cannot open its database any more. Keep a copy:
stop `serve` first (`systemctl stop orcargo.socket orcargo.service`, with `--user` for a service of your own; on a Mac
`orcargo service remove`, and install it again after), then copy the whole [data folder](https://github.com/faridlab/orcargo/blob/v0.6.0/docs/guide/stacks.md#the-data-folder).

- `orcargo gateway install` starts one Caddy container that serves names such as `http://shop.localhost`, taken from `routes` in
  `orcargo.yaml` or added with `orcargo gateway add`. No file of a stack changes and no port needs to be published.
  `gateway status`, `give`, `leave`, `apply` and `remove` go with it. See [names for stacks](https://github.com/faridlab/orcargo/blob/v0.6.0/docs/guide/addresses.md).
- `orcargo gateway install --public` serves public names on ports 80 and 443 with certificates that Caddy gets and renews. A
  certificate is asked for only once the name leads to the machine; `gateway status` shows the DNS record to make.
  Docker opens the ports past a firewall such as `ufw`. This was proven with a test certificate authority, and not yet on a
  real server with a real name.
- A stack that has its own proxy can keep it, let the gateway lead to it, or [move to the gateway](https://github.com/faridlab/orcargo/blob/v0.6.0/docs/guide/addresses.md#moving-from-a-proxy-of-your-own).
- The panel has a screen **Addresses**: every name with its link and state, and the gateway. Admins and owners add, remove and
  give names there; the page of a stack and the list of stacks show the links. For a public name it shows the DNS record to
  make and how long the certificate holds.
- `orcargo serve` keeps the names right: it hears from Docker when a container is made again.
- `orcargo check` says when a route names a service the Compose file does not have, or a name another stack has.
- With a gateway, `update`, `rollback` and the start button leave a network first when the Compose file asks for another one,
  because `docker compose up` would otherwise stop the app and fail.
- `orcargo status`, `check` and `watch` warn about the certificate of each public address. `check` and `watch` also say when
  the gateway no longer runs, and `check` calls a route good only when a gateway serves it.
- The alerts no longer say that a problem is over when it only cannot be checked any more, such as the disk or a certificate. It
  ends when it is seen to be good, or when its setting is taken away.
- Orcargo's own `curl` calls, also the Telegram alerts, no longer read `~/.curlrc`; the check of `health.url` still does.
- `gateway status` does not call an address good when its app only sends visitors on to the same https address, which goes
  round in a circle, and says what to change.
- An `orcargo.yaml` that is not valid is explained once, not twice.

## [0.5.0] - 2026-12-25

A panel that runs by itself, for people who sign in. `orcargo web`, with its key, is still there.

**Before you upgrade:** open the new link of `orcargo web` after each start, and see the three lines with "Breaking".

- `orcargo serve` is one program for every stack of a machine: it serves the panel on `127.0.0.1` and runs the alerts of every stack
  that sets `watch`. A stack added or removed counts within seconds. One that hangs or breaks does not stop the others.
- `orcargo stacks` keeps the list of those stacks: `stacks add`, `stacks remove`, and `--json`. A stack that moved or cannot be
  read is shown with why. A settings file that others can change is refused. `orcargo web` without folders, where there is no
  settings file, shows this list.
- `orcargo service install`, `status` and `remove`: `serve` starts with the machine, with systemd (as a system service for root, as
  a user service otherwise), or as a `LaunchAgent` when you sign in to a Mac. With systemd the system holds the port, also while the
  panel restarts.
- People sign in with a password and, if they like or an owner requires it, an authenticator app. Roles are owner, admin, operator
  and viewer; a viewer reads no logs and no text of other programs. Programs use keys with a name, a role and an end.
  `orcargo setup-link` shows the link that makes the first account, and `orcargo reset-password <name>` helps who is locked out.
  See [people and keys](https://github.com/faridlab/orcargo/blob/v0.5.0/docs/guide/people.md).
- The page is now a panel: the stacks and which one is not well, what was done and by whom, what the alerts see now, people and
  their roles, your account, and the settings. Each role sees only what it may do. It works on a phone and with the keyboard alone.
- Every change writes down who asked for it: the name of your system user in a terminal, the person or the key in the panel.
  `history --json` shows it as `by`.
- The page shows the history 50 changes at a time, and of a change the newest 256 KiB of what it showed.
- A flood of requests from strangers does not keep out who is signed in, up to a limit that
  [the design of the panel](https://github.com/faridlab/orcargo/blob/v0.5.0/docs/panel.md) names. Many idle connections no longer keep
  out who has the key of `web`.
- A data folder with one SQLite file holds the list and the accounts: `ORCARGO_DATA`, `/var/lib/orcargo` for root on Linux, else
  `~/.local/share/orcargo`. Looking at and updating a stack never needs it.
- New address `/api/v1/problems`: what the alerts see now, since when, and how many messages wait.
- **Breaking:** `web` makes a new key at every start, so an old link stops working. `~/.config/orcargo/web.key` holds the current one.
- **Breaking:** for programs that use the addresses of `web`: they moved from `/api/` to `/api/v1/`, a stack is asked for by the
  `number` of `/api/v1/stacks`, `history` answers in parts, and a change needs `Content-Type: application/json`.
- **Breaking:** no program that Orcargo starts gets the variable `ORCARGO_SECRET`; it is kept for the passphrase of stored secrets.
- Building from source now needs a C compiler.

**Not proven yet:** a restart of a real machine (it was tried in a container with systemd, and by loading the service again on a
Mac), and browsers other than Chromium.

## [0.4.0] - 2026-12-25

- **Breaking:** Mobydock is now called **Orcargo**, and nothing of the old name works any more. Rename `mobydock.yaml` to `orcargo.yaml`,
  the folder `.mobydock` (the history) to `.orcargo`, and `MOBYDOCK_` to `ORCARGO_` in your steps. Do it while no update runs. The page
  makes a new key.
- The licence is now Apache 2.0.
- A demo stack in `examples/demo`: an application, PostgreSQL, migrations, a backup and a restore, to try an update that
  works and one that fails. `scripts/demo.sh` runs it through updates that work and fail, and every way back, and checks each result.
- A version that stands alone in the env file, such as `APP_VERSION=1.4.0`, is no longer shown as `[hidden]` in the output
  of steps and other programs.
- `init` writes a first `orcargo.yaml` from the Compose files of a folder. It never writes over one, and copies no value of
  a setting into it.
- `config` checks the settings file alone, without Docker or the env file, and `config --schema` prints a JSON schema for
  editors.
- Programs for Mac, an install script that compares the checksum, and `brew install faridlab/tap/orcargo`. GitHub builds the files
  of a release from its tag and signs where they come from.

## [0.3.0] - 2026-12-25

- `web` now does things: start, stop and restart a service or the stack, read and follow logs, open a port, check, update and go
  back, with the questions of the terminal in the page. It also shows CPU, memory and the history.
- A change that was started on the page goes on when the page or `mobydock web` stops. Everything done there is written down first and
  kept with what it showed.
- `web` takes several stacks, each with its own environment: `mobydock web shop:production blog:dev`. `--open` opens the browser.
- **Breaking:** `web` wants an access key. It makes one at the first start and shows the link that holds it.
- **Breaking:** `/status.json` is gone. Use `mobydock status --json`.
- More secrets are hidden in messages and logs: the password inside an address such as `postgres://shop:password@db`, values with
  escaped quotes, and the values of a `.env` beside the Compose file when no `env_file` is named.
- `status --json` also has the `ports` of a service.

## [0.2.0] - 2026-12-25

- `web`: the same as `status`, as a page in a browser, on phone and desktop. It listens on this machine only and changes nothing.
- An update that finds nothing here now says first that the project name may have changed, before it names the first start.

## [0.1.0] - 2026-12-25

The first release, for Linux on x86-64 and ARM. Each file is one program that needs nothing else from the system; it calls
`docker compose` and `curl`, and `deploy` also calls `git` and `ssh` on your computer.

- `check`: is this machine ready for the stack? `status` and `history`: how is it now, and which version ran when?
- `update` and `rollback`: back up, migrate, start, and wait until healthy. A failure before the migration starts the old version again.
- `install`: the first start on a new server.
- `deploy`: from your computer, send the files of a version over SSH and update or install there. The work goes on when the connection breaks.
- `watch`: tell a Telegram chat when something goes wrong, and when it is good again.
