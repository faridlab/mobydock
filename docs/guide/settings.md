# The settings file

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

## By hand

Put an `orcargo.yaml` beside your Compose file. Only `version`, `name` and one environment with a `compose_file` are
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
      command: ./scripts/backup.sh
      last_backup_command: ./scripts/last-backup.sh   # prints seconds since 1970
```

Then, from that folder or one below it:

```sh
orcargo check --env production
orcargo status --env production
orcargo status --env production --json
```

`--env` is not needed when the file has one environment.

**The commands in this file run as you.** Treat it with the same care as a script. Use read-only
commands for `check`, `health` and `backup.last_backup_command`. The `orcargo backup` command runs
`backup.command` under the same lock as an update and records its outcome in `orcargo history`.

## Every setting

`version: 1`, `name` (shown in reports) and `environments` stand at the top. In an environment only `compose_file` is required.
Sizes are written like `500MB` or `10GB`, times like `30s`, `5m`, `26h` or `7d`.

| Setting | What it is | Without it |
|---|---|---|
| `compose_file` | The Compose file, from the folder of `orcargo.yaml` | Required |
| `env_file` | The file with the settings of the stack | The `.env` beside the Compose file is read, to hide its values |
| `finishes` | Services that do their work and stop | Those another service waits for are known already |
| `check.settings_example` | An example of the env file; `check` says which settings are still missing | Not compared |
| `check.min_free_disk`, `check.min_memory` | The least the machine must have | Shown, not judged |
| `check.commands` | Your own checks; they must succeed and only read | None |
| `health.url` | An address that answers with a success code when the application works | Not checked |
| `health.command` | A command that succeeds while the application works | Not checked |
| `health.wait` | How long a new version may take to become healthy | `2m` |
| `health.certificate.address_setting` | The name of a setting in the env file that holds the public address | The certificate of `health.url` |
| `backup.max_age` | The oldest the last backup may be | Required in `backup` |
| `backup.command` | Makes a backup when you run `orcargo backup` | Backups on demand are unavailable |
| `backup.last_backup_command` | Prints the time of the last backup in seconds since 1970 | Required in `backup` |
| `version_setting` | The name of the setting in the env file that holds the version | No updates |
| `confirm` | Ask before every change | `true` |
| `update.before_migrate`, `update.migrate`, `update.after_migrate` | The steps of an [update](updates.md) | No updates |
| `rollback.restore_database` | The steps that put the database back | Going back can only keep the database |
| `rollback.start` | The steps that start the old version | `docker compose up -d` |
| `install` | The steps of the [first start](servers.md) on a new server | No first start |
| `server.address` | `user@host`, or a name from `~/.ssh/config` | Give `--server` |
| `server.folder` | The folder on the server, as a full path | Required in `server` |
| `server.tag_prefix` | What stands before the version in a git tag | Nothing: the tag is `1.5.0` |
| `routes` | The [addresses](addresses.md) of the stack, through the gateway | None |
| `routes.name` | A name ending in `.localhost` for this machine, such as `shop.localhost`, or a public one for a [public gateway](addresses.md#on-a-server) | Required in a route |
| `routes.service` | The service of the Compose file that takes the visitors | Required in a route |
| `routes.port` | The port inside its containers; it need not be published | Required in a route |
| `watch.every` | The time between two looks, at least `10s` | `1m` |
| `watch.telegram.token_setting`, `watch.telegram.chat_setting` | The names of the settings that hold the bot and the chat of your [alerts](alerts.md) | Required in `watch` |
