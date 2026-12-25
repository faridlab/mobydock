# Orcargo

One small program that sits beside a Docker Compose stack, on a server or a laptop. It tells you whether the machine is
ready, how the stack is doing, and brings it safely to another version.

| Command | What it does | Changes anything? |
|---|---|---|
| `orcargo init` | Write a first `orcargo.yaml` from the Compose files of a folder | Adds that one file |
| `orcargo config` | Is the settings file itself right? Needs no Docker and no env file | No |
| `orcargo check` | Is this machine ready? Docker, memory, disk, ports, the Compose file, and settings still missing | No |
| `orcargo status` | How is the stack now? Every service, the disk, the application, the last backup, the certificate and the last update | No |
| `orcargo history` | Which version ran when, and how each update ended | No |
| `orcargo update <version>` | Check, back up, migrate, start, and wait until the new version is healthy | Yes |
| `orcargo rollback` | Go back to the version before the last update | Yes |
| `orcargo install <version>` | The first start on a new server | Yes |
| `orcargo deploy <version>` | From a laptop: send the files of a version, and update or install on the server | Yes |
| `orcargo watch` | Look every minute, and tell a Telegram chat when a problem starts and when it is over | Sends messages |
| `orcargo web` | A page in your browser: see, start, stop, update and go back, and read logs | Yes, when you click |

It is young: `update` and `rollback` were rehearsed on a copy of a production stack, failures included, but not yet on a
real server. Rehearse with your own stack first. How it is
meant to work is in [docs/design.md](docs/design.md).

```text
shop  production

  ok    shop-app-1   1.4.0  running  healthy   Up 3 days (healthy)
  ?     shop-jobs-1  1.4.0  running  no check  Up 3 days
  ok    shop-db-1    18     running  healthy   Up 3 weeks (healthy)

  ok    disk         41% used, 59.2 GB free
  ok    address      https://shop.example.com/up answers 200
  FAIL  backup       30 hours ago; it may be at most 26 hours old
  ok    certificate  valid for 61 days more

1 to fix, 1 not checked.
```

A `?` means Orcargo could not tell. It never shows that as good.

## Try it

[examples/demo](examples/demo/README.md) is a small stack to try an update on, one that works and one whose migration
fails, in about five minutes.

## Install

Until 0.4.0 is out, build it yourself; the [releases](https://github.com/faridlab/orcargo/releases) so far have an older name.

On Linux or a Mac, with Homebrew:

```sh
brew install faridlab/tap/orcargo
```

On a server, the script compares the checksum of the program and puts it in `/usr/local/bin`, or in `~/.local/bin` when you may not
write there. `ORCARGO_VERSION=0.4.0` before `sh` takes that version.

```sh
curl -fsSL https://raw.githubusercontent.com/faridlab/orcargo/master/scripts/install.sh | sh
```

Every file of a release was built by GitHub from its tag. With the GitHub command you can check that:
`gh attestation verify <file> --repo faridlab/orcargo`. The Linux program runs on any Linux of its processor.

To build it yourself, with [Rust](https://rustup.rs) 1.99 or newer:

```sh
cargo install --git https://github.com/faridlab/orcargo
```

It needs `docker` with the Compose plugin, `sh`, `df`, and `curl` for a health address. It runs on Linux and macOS.

## Set it up

```sh
orcargo init      # writes orcargo.yaml from the Compose files of this folder
orcargo config    # is the file itself right?
orcargo check     # is this machine ready?
```

`init` makes one environment of `compose.yaml` (named `default`) and one of each file such as `compose.dev.yaml` (named
`dev`), each taken alone: it does not merge files. It never writes over an `orcargo.yaml`, and copies no value of a
setting into it. A Compose file cannot tell how to back up, migrate, update or go back, so those are commented examples
for you to fill in.

`config` looks at every environment in the file, or with `--env` at one, and says where a mistake is. It does not look
whether the files and commands that the settings name are there; `check` does. It exits with 1 for a mistake in the file,
and takes `--json`.

For completion and checks in your editor, save the schema and name it in the first line of `orcargo.yaml`, which editors
with the YAML language server read:

```sh
orcargo config --schema > orcargo.schema.json
```

```yaml
# yaml-language-server: $schema=./orcargo.schema.json
```

Or write the file yourself: put an `orcargo.yaml` beside your Compose file. Only `version`, `name` and one environment with a `compose_file` are
required. Every path and command starts from the folder of this file.

```yaml
version: 1
name: shop

environments:
  dev:
    compose_file: compose.dev.yaml

  production:
    compose_file: compose.yaml
    env_file: .env
    finishes: [migrate]            # services that do their work and stop
    check:
      settings_example: .env.example
      min_free_disk: 10GB
      min_memory: 4GB
      commands:
        - ./scripts/preflight.sh
    health:
      url: https://shop.example.com/up
      command: docker compose exec -T app shop doctor
    backup:
      max_age: 26h
      last_backup_command: ./scripts/last-backup.sh   # prints seconds since 1970
```

Then, from that folder or one below it:

```sh
orcargo check --env production
orcargo status --env production
orcargo status --env production --json
```

`--env` is not needed when the file has one environment.

**The commands in this file run as you.** Treat it with the same care as a script. Under `check`, `health` and `backup`,
use commands that only read: `check` and `status` change nothing themselves, but cannot promise that for your commands.

## Updates

Add these to an environment. The steps are yours; Orcargo runs them in order and stops at the first failure.

```yaml
    version_setting: SHOP_IMAGE      # in the env file: SHOP_IMAGE=registry.example.com/shop:1.4.0
    confirm: true                    # ask before a change; this is the default
    update:
      before_migrate:                # fetch, stop, back up
        - docker compose pull app jobs
        - docker compose stop app jobs
        - ./scripts/backup.sh
      migrate:
        - docker compose run --rm app shop migrate
      after_migrate:
        - docker compose up -d
    rollback:
      restore_database:              # optional
        - docker compose stop app jobs
        - ./scripts/restore.sh
      start:                         # optional; without it: docker compose up -d
        - docker compose up -d
```

`orcargo update 1.5.0` writes the version in the env file, runs the steps, and waits until every service, the health
address and the health command are good for ten seconds, at most `health.wait` (two minutes unless you set it).

What happens after a failure depends on where it is:

| It fails | The database | What Orcargo does |
|---|---|---|
| In the check | Unchanged | Nothing was changed |
| Before the migration | Unchanged | Starts the old version again by itself |
| From the migration on | May be changed | Changes nothing more, and shows your choices |

**Going back changes the code, not the data.** After a migration you choose:

- `orcargo rollback --database keep` starts the old version on the database as it is now.
- `orcargo rollback --database restore` runs your `restore_database` steps first. Everything written since the
  migration began is lost, so Orcargo asks, also with `confirm: false`. Only `--yes` skips the question.

What your steps must get right:

- **The backup belongs to an update.** Every step gets `ORCARGO_UPDATE`, a number that names the update. Use it in the
  name of a dump or restore point, and leave that alone when it is there already: an update tried again after a failed
  migration keeps its number, and a new dump would hold the changed database.
- **Make it after the application stopped,** or what was written in between is lost in a restore. `ORCARGO_BEFORE` holds
  the moment just before the migration, such as `2026-12-25 10:00:00+00`; it is empty until then. `ORCARGO_VERSION`
  holds the version.
- **A restore must also remove what the new version added.** For PostgreSQL that means a fresh database, not
  `pg_restore --clean` over the old one.
- **Set `backup` as well.** Then Orcargo refuses to migrate when no backup was made.

Over SSH, run updates inside `tmux` or `screen`. A lost connection stops an update halfway; `orcargo status` shows that,
and you can run the update again or go back.

Orcargo keeps its history in `.orcargo/`, beside `orcargo.yaml`.

## From a laptop to the server

`orcargo deploy` sends the files over SSH and lets the Orcargo on the server do the work. Say where that is, and what a
first start does:

```yaml
    install:                         # the first start on a new server
      - docker compose up -d --wait db
      - docker compose run --rm app shop migrate
      - docker compose up -d
    server:
      address: shop-production       # user@host, or a name from ~/.ssh/config; or give --server
      folder: /srv/shop
      tag_prefix: v                  # version 1.5.0 has the git tag v1.5.0
```

```sh
orcargo deploy 1.4.0 --env production --first --program ./orcargo-linux    # a new server
orcargo deploy 1.5.0 --env production                                       # every version after it
orcargo deploy --follow --env production                                    # what is it doing, or did it do?
```

It looks at the server, says what it will do, and asks. Then:

1. It sends the files of the git tag, from the folder that holds `orcargo.yaml`. Edits you did not commit do not go along.
   A file you removed from git stays on the server.
2. When the server has no env file, it sends yours, readable for its owner only. One that is there is never replaced.
3. It runs `install` or `update` there, **apart from your connection:** when that breaks, the server goes on, and `--follow`
   shows the rest.

- **Prepare the server first:** Docker, SSH with a key, the firewall, DNS, and `docker login` for a private registry. The user needs
  to write in `folder` and to use Docker. Images come from your registry; Orcargo does not build or send them.
- **`--program` sends Orcargo itself,** to `.orcargo/` on the server. It must be built for the server; without it, the server needs
  `orcargo` on its `PATH`. Take it from the [releases](https://github.com/faridlab/orcargo/releases) and unpack it; `--program` wants the
  program, not the `.tar.gz`.
- **`install` never runs on a stack that exists:** a container, a volume or an earlier update stops it. Only a first start that
  failed can be tried again.
- **The new files are there before the update starts.** When it fails early, the old version starts again with the new
  Compose file.
- **A failed update shows its choices.** Run those commands on the server, in `folder`; an Orcargo that came with `--program` is
  `./.orcargo/orcargo` there.

## Alerts

`orcargo watch` tells you when a service stops, is unhealthy or keeps restarting; when the application, the disk, the
backup or the last update is not good; and when a certificate ends within two weeks. One message when a problem starts,
one when it is over.

1. In Telegram, ask [@BotFather](https://t.me/BotFather) for a new bot. Write to that bot once, or add it to a group.
2. Open `https://api.telegram.org/bot<token>/getUpdates`; the number after `"chat":{"id":` is the chat.
3. Put both in the env file, and their names in `orcargo.yaml`:

```yaml
    watch:
      every: 1m                      # this is the default; at least 10s
      telegram:
        token_setting: ALERT_BOT_TOKEN
        chat_setting: ALERT_CHAT_ID
    health:
      url: https://shop.example.com/up
      certificate:                   # only when `url` is not the public address
        address_setting: APP_URL     # a name in the env file
```

4. `orcargo watch --env production --test` sends a test message.
5. Let the server keep it running, for example with `/etc/systemd/system/orcargo.service`:

```ini
[Unit]
Description=Orcargo watches the shop
Wants=network-online.target
After=network-online.target docker.service

[Service]
WorkingDirectory=/srv/shop
ExecStart=/usr/local/bin/orcargo watch --env production
Restart=always
RestartSec=10

[Install]
WantedBy=multi-user.target
```

`systemctl enable --now orcargo` starts it, `journalctl -u orcargo` shows what it sent. A change in `orcargo.yaml`, or
of the bot or chat, needs `systemctl restart orcargo`. With another scheduler, start `orcargo watch --once` every minute.

- **A problem counts when two looks in a row see it,** so an alert takes one to two minutes, and a bad moment is no alert.
- **It is silent during `orcargo update` and `rollback`.** An update that ended badly is a problem of its own.
- **When Telegram cannot be reached, messages wait** and arrive later with their time.
- **A good backup or certificate is looked at again after 15 minutes,** not every minute.
- **A server cannot report its own death.** Let something on another machine look at your address too.
- Telegram receives the names of your stack and services, and the short messages `orcargo status` shows.

## In a browser

```sh
orcargo web --open                                     # the stack in this folder
orcargo web shop blog --env dev --open                 # several stacks on one page
orcargo web shop:production blog:dev --open            # each with its own environment
```

One page for daily work with your stacks, on phone and desktop:

| On the page | What it does |
|---|---|
| Start, Stop, Restart | One service, or start or stop the whole stack |
| Log | The last 500 lines of a service, followed while the window is open; show only the lines with some words |
| `:8080` | Opens the port a service has on this machine |
| Check | The same as `orcargo check` |
| Update, Go back | The same as `orcargo update` and `rollback`: every line they print, and their questions, in the page |
| Activity | Everything done from the page, how it ended, and what it showed |
| Versions | Which version ran when, and how each update ended, also from a terminal |

It asks before it stops, updates or goes back. While an update is unfinished it starts nothing by hand: the database may be
halfway. One change at a time runs on a stack, whether it comes from the page or a terminal.

**The key.** The page wants a key, because a change here is a change on the machine. Orcargo makes one the first time, in
`~/.config/orcargo/web.key`, readable by you only. `--open` opens the browser with it; without `--open` the terminal shows
a link that holds it. The browser remembers it. Everyone who has the key can do everything in the table and read the logs. To
end a key, delete the file and start `orcargo web` again.

It answers on `127.0.0.1` only. To use it on a server from your computer, open an SSH tunnel, and then the link that
Orcargo shows on the server:

```sh
ssh -L 127.0.0.1:7410:127.0.0.1:7410 shop-production
```

- **A change does not need the page.** It goes on when you close the browser, stop `orcargo web` or lose the SSH connection. Open the
  page again and it shows the change, its questions too. A restart of the machine does stop it; the page then says "interrupted".
- **A question without an answer for ten minutes counts as no.**
- **Do not put it behind your reverse proxy.** It answers to no other name than `127.0.0.1`, not even `localhost`, so that
  another website or program cannot get between you and the page.
- **Logs can hold data of your customers.** Only the values of the env file are hidden in them.
- **On a machine that others use too,** delete the key file when you stop using the page. Someone else could answer on that port
  while Orcargo does not run, and the browser would show them the key.
- **When Orcargo stops, the page says so,** marks what it still shows as old, and offers no buttons on it.
- `--port` takes another port. A change in `orcargo.yaml` needs a restart.

## Good to know

- **Exit codes:** 0 when all is well, 1 when something must be fixed or a change failed, 2 when Orcargo could not
  run or changed nothing.
- **Your settings stay private.** Orcargo shows the names of settings, not their values, except the version. In messages
  of other programs it replaces the values of the env file by `[hidden]`. Not replaced: values shorter than four
  characters, and plain lowercase words such as `redis`, unless the name of the setting sounds secret (`KEY`, `PASSWORD`,
  `TOKEN` and the like). Without an `env_file` it uses the `.env` beside the Compose file.
- **An override file counts.** `compose.override.yaml` beside a Compose file with a standard name is used, as Compose
  itself does.
- **Services without a health check** show as `no check`. Add a `healthcheck` in your Compose file to do better.
- **A machine cannot report its own death.** Keep a monitor somewhere else as well.

## Help

[CONTRIBUTING.md](CONTRIBUTING.md) says how to start, and the [roadmap](docs/roadmap.md) what is planned. A security problem goes
[here](SECURITY.md), not into an issue.

## Licence

[Apache 2.0](LICENSE); versions up to 0.3.0 were MIT. The licences of what the web page uses are in [webapp/page/licenses.md](webapp/page/licenses.md). The local development toolbox this repository held before is at the tag `old-toolbox`.
