# Changelog

What changed for people who use Orcargo. Versions follow [semantic versioning](https://semver.org); before 1.0, a minor version may
break something, and says so here.

## [Unreleased]

- `orcargo service install`, `status` and `remove`: `orcargo serve` starts with the machine, with systemd (as a system service
  for root, as a user service otherwise) or as a `LaunchAgent` on a Mac. With systemd the system holds the port, also while the
  panel restarts, and `serve` takes over that socket.
- `orcargo serve` is one program for every stack of `orcargo stacks`: it serves the page on `127.0.0.1` and runs the alerts of
  every stack that sets `watch`. A stack added or removed counts within seconds. One that hangs or breaks does not stop the
  others.
- People can sign in to `serve`, with a password and, if they like or an owner requires it, an authenticator app. Roles are owner,
  admin, operator and viewer; a viewer gets no text of programs. Programs use keys with a name, a role and an end.
  `orcargo setup-link` shows the link that makes the first account, and `orcargo reset-password <name>` helps who is locked out.
  See [people and keys](docs/guide/people.md).
- The page of `serve` is now a panel: sign in, the stacks and which one is not well, what was done and by whom, what the alerts
  see now, people and their roles, your account with its authenticator app, sessions and keys, and whether an authenticator app
  is required. Each role sees only what it may do, and a viewer reads no logs. It works on a phone, and an address inside it
  stays after a reload. `orcargo web` shows the same page with its key as before.
- One `serve` for one data folder: a second one is refused. A person, with all their sessions and keys, has at most 8 requests
  in work at a time, 4 of them by keys, and a flood from strangers does not keep out who is signed in or has a link.
- `web` and `serve` let many connections wait without holding a place, so idle ones no longer keep out who has the key.
- The page's history comes 50 changes at a time, and a change shows the newest 256 KiB of its lines, with a line longer than that cut
  and marked.
- `web` makes a new key at every start. Open the new link after a restart; `~/.config/orcargo/web.key` holds the current one.
- A stack of the list that cannot be used is now shown on the page with why, not left out.
- Every change writes down who asked for it: the name of your system user in a terminal, "web key" from the page. `history --json`
  and the jobs of the page show it as `by`.
- The page asks for a stack by its number, which stays. Programs that used `/api/v1/stacks/<place>` of `web` without folders
  must use the `number` of `/api/v1/stacks`.
- New address `/api/v1/problems`: what the alerts see now, since when, and how many messages wait.
- `orcargo stacks` keeps a list of the stacks of a machine: `stacks add`, `stacks remove`, and `--json`. A stack that moved or
  cannot be read is shown with why. A settings file that others can change is refused. `orcargo web` without folders, where
  there is no settings file, shows this list.
- A data folder with one SQLite file holds the list: `ORCARGO_DATA`, `/var/lib/orcargo` for root on Linux, else
  `~/.local/share/orcargo`. Looking at and updating a stack never needs it.
- No program that Orcargo starts gets the variable `ORCARGO_SECRET`; it is kept for the passphrase of stored secrets.
- Building from source now needs a C compiler.
- `web` has a new server inside. The page works as before. Its addresses moved from `/api/` to `/api/v1/`; reload a page that
  was open during the upgrade.
- A change sent to `web` by a program needs `Content-Type: application/json`, and a browser's `Origin` must be the page's own.
- Connections that are only opened no longer keep out who has the key.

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
