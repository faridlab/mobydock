# Mobydock

One small program that sits beside a Docker Compose stack, on a server or a laptop. It tells you whether the machine is
ready, how the stack is doing, and brings it safely to another version.

| Command | What it does | Changes anything? |
|---|---|---|
| `mobydock check` | Is this machine ready? Docker, memory, disk, ports, the Compose file, and settings still missing | No |
| `mobydock status` | How is the stack now? Every service, the disk, the application, the last backup, the certificate and the last update | No |
| `mobydock history` | Which version ran when, and how each update ended | No |
| `mobydock update <version>` | Check, back up, migrate, start, and wait until the new version is healthy | Yes |
| `mobydock rollback` | Go back to the version before the last update | Yes |
| `mobydock install <version>` | The first start on a new server | Yes |
| `mobydock deploy <version>` | From a laptop: send the files of a version, and update or install on the server | Yes |
| `mobydock watch` | Look every minute, and tell a Telegram chat when a problem starts and when it is over | Sends messages |
| `mobydock web` | The same as `status`, as a page in a browser on this machine | No |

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

A `?` means Mobydock could not tell. It never shows that as good.

## Install

For Linux, on a server (`aarch64` in place of `x86_64` for ARM):

```sh
base=https://github.com/faridlab/mobydock/releases/latest/download
file=mobydock-x86_64-unknown-linux-gnu.tar.gz
curl -fsSLO "$base/$file" && curl -fsSL "$base/SHA256SUMS" | sha256sum -c --ignore-missing &&
  tar -xzf "$file" && sudo install mobydock /usr/local/bin/
```

The program inside runs on any Linux of that processor. On a Mac, or to build it yourself, with
[Rust](https://rustup.rs) 1.99 or newer:

```sh
cargo install --git https://github.com/faridlab/mobydock
```

It needs `docker` with the Compose plugin, `sh`, `df`, and `curl` for a health address. It runs on Linux and macOS.

## Set it up

Put a `mobydock.yaml` beside your Compose file. Only `version`, `name` and one environment with a `compose_file` are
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
mobydock check --env production
mobydock status --env production
mobydock status --env production --json
```

`--env` is not needed when the file has one environment.

**The commands in this file run as you.** Treat it with the same care as a script. Under `check`, `health` and `backup`,
use commands that only read: `check` and `status` change nothing themselves, but cannot promise that for your commands.

## Updates

Add these to an environment. The steps are yours; Mobydock runs them in order and stops at the first failure.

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

`mobydock update 1.5.0` writes the version in the env file, runs the steps, and waits until every service, the health
address and the health command are good for ten seconds, at most `health.wait` (two minutes unless you set it).

What happens after a failure depends on where it is:

| It fails | The database | What Mobydock does |
|---|---|---|
| In the check | Unchanged | Nothing was changed |
| Before the migration | Unchanged | Starts the old version again by itself |
| From the migration on | May be changed | Changes nothing more, and shows your choices |

**Going back changes the code, not the data.** After a migration you choose:

- `mobydock rollback --database keep` starts the old version on the database as it is now.
- `mobydock rollback --database restore` runs your `restore_database` steps first. Everything written since the
  migration began is lost, so Mobydock asks, also with `confirm: false`. Only `--yes` skips the question.

What your steps must get right:

- **The backup belongs to an update.** Every step gets `MOBYDOCK_UPDATE`, a number that names the update. Use it in the
  name of a dump or restore point, and leave that alone when it is there already: an update tried again after a failed
  migration keeps its number, and a new dump would hold the changed database.
- **Make it after the application stopped,** or what was written in between is lost in a restore. `MOBYDOCK_BEFORE` holds
  the moment just before the migration, such as `2026-12-25 10:00:00+00`; it is empty until then. `MOBYDOCK_VERSION`
  holds the version.
- **A restore must also remove what the new version added.** For PostgreSQL that means a fresh database, not
  `pg_restore --clean` over the old one.
- **Set `backup` as well.** Then Mobydock refuses to migrate when no backup was made.

Over SSH, run updates inside `tmux` or `screen`. A lost connection stops an update halfway; `mobydock status` shows that,
and you can run the update again or go back.

Mobydock keeps its history in `.mobydock/`, beside `mobydock.yaml`.

## From a laptop to the server

`mobydock deploy` sends the files over SSH and lets the Mobydock on the server do the work. Say where that is, and what a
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
mobydock deploy 1.4.0 --env production --first --program ./mobydock-linux    # a new server
mobydock deploy 1.5.0 --env production                                       # every version after it
mobydock deploy --follow --env production                                    # what is it doing, or did it do?
```

It looks at the server, says what it will do, and asks. Then:

1. It sends the files of the git tag, from the folder that holds `mobydock.yaml`. Edits you did not commit do not go along.
   A file you removed from git stays on the server.
2. When the server has no env file, it sends yours, readable for its owner only. One that is there is never replaced.
3. It runs `install` or `update` there, **apart from your connection:** when that breaks, the server goes on, and `--follow`
   shows the rest.

- **Prepare the server first:** Docker, SSH with a key, the firewall, DNS, and `docker login` for a private registry. The user needs
  to write in `folder` and to use Docker. Images come from your registry; Mobydock does not build or send them.
- **`--program` sends Mobydock itself,** to `.mobydock/` on the server. It must be built for the server; without it, the server needs
  `mobydock` on its `PATH`. Take it from the [releases](https://github.com/faridlab/mobydock/releases) and unpack it; `--program` wants the
  program, not the `.tar.gz`.
- **`install` never runs on a stack that exists:** a container, a volume or an earlier update stops it. Only a first start that
  failed can be tried again.
- **The new files are there before the update starts.** When it fails early, the old version starts again with the new
  Compose file.
- **A failed update shows its choices.** Run those commands on the server, in `folder`; a Mobydock that came with `--program` is
  `./.mobydock/mobydock` there.

## Alerts

`mobydock watch` tells you when a service stops, is unhealthy or keeps restarting; when the application, the disk, the
backup or the last update is not good; and when a certificate ends within two weeks. One message when a problem starts,
one when it is over.

1. In Telegram, ask [@BotFather](https://t.me/BotFather) for a new bot. Write to that bot once, or add it to a group.
2. Open `https://api.telegram.org/bot<token>/getUpdates`; the number after `"chat":{"id":` is the chat.
3. Put both in the env file, and their names in `mobydock.yaml`:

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

4. `mobydock watch --env production --test` sends a test message.
5. Let the server keep it running, for example with `/etc/systemd/system/mobydock.service`:

```ini
[Unit]
Description=Mobydock watches the shop
Wants=network-online.target
After=network-online.target docker.service

[Service]
WorkingDirectory=/srv/shop
ExecStart=/usr/local/bin/mobydock watch --env production
Restart=always
RestartSec=10

[Install]
WantedBy=multi-user.target
```

`systemctl enable --now mobydock` starts it, `journalctl -u mobydock` shows what it sent. A change in `mobydock.yaml`, or
of the bot or chat, needs `systemctl restart mobydock`. With another scheduler, start `mobydock watch --once` every minute.

- **A problem counts when two looks in a row see it,** so an alert takes one to two minutes, and a bad moment is no alert.
- **It is silent during `mobydock update` and `rollback`.** An update that ended badly is a problem of its own.
- **When Telegram cannot be reached, messages wait** and arrive later with their time.
- **A good backup or certificate is looked at again after 15 minutes,** not every minute.
- **A server cannot report its own death.** Let something on another machine look at your address too.
- Telegram receives the names of your stack and services, and the short messages `mobydock status` shows.

## In a browser

`mobydock web --env production` shows what `status` shows, on phone and desktop, and looks again every minute while the page
is in view. It has no buttons that change anything.

It answers on `127.0.0.1` only. To see a server from your computer, open an SSH tunnel:

```sh
ssh -L 7410:127.0.0.1:7410 shop-production     # then open http://127.0.0.1:7410
```

- **There is no sign-in.** Everyone with an account on that machine can open the page. It shows the names of your services and
  the short messages of `status`; settings stay hidden there as well.
- **Do not put it behind your reverse proxy.** It refuses every name but `127.0.0.1` and `localhost`, so that another website
  cannot read it through your browser.
- **When Mobydock stops, the page says so** and marks what it still shows as old.
- `--port` takes another port. A change in `mobydock.yaml` needs a restart. The JSON is at `/status.json`.

## Good to know

- **Exit codes:** 0 when all is well, 1 when something must be fixed or a change failed, 2 when Mobydock could not
  run or changed nothing.
- **Your settings stay private.** Mobydock shows the names of settings, not their values, except the version. In messages
  of other programs it replaces the values of the env file by `[hidden]`. Not replaced: values shorter than four
  characters, and plain lowercase words such as `redis`, unless the name of the setting sounds secret (`KEY`, `PASSWORD`,
  `TOKEN` and the like). Without an `env_file` there is nothing to compare with.
- **An override file counts.** `compose.override.yaml` beside a Compose file with a standard name is used, as Compose
  itself does.
- **Services without a health check** show as `no check`. Add a `healthcheck` in your Compose file to do better.
- **A machine cannot report its own death.** Keep a monitor somewhere else as well.

## Licence

[MIT](LICENSE). The licences of what the web page uses are in [webapp/page/licenses.md](webapp/page/licenses.md). The local development toolbox this repository held before is at the tag `old-toolbox`.
