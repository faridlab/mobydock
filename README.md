# Mobydock

One small program that sits beside a Docker Compose stack, on a server or a laptop, and tells you whether the machine is
ready for it and how it is doing now.

It is young. Today it has two commands, and neither changes anything:

| Command | Question it answers |
|---|---|
| `mobydock check` | Is this machine ready? Docker, memory, disk, ports, the Compose file, and settings still missing |
| `mobydock status` | How is the stack now? Every service, the disk, the application itself, and the last backup |

Safe updates, going back to an earlier version, alerts and a web page are planned: see [docs/design.md](docs/design.md).

```text
shop  production

  ok    shop-app-1   1.4.0  running  healthy   Up 3 days (healthy)
  ?     shop-jobs-1  1.4.0  running  no check  Up 3 days
  ok    shop-db-1    18     running  healthy   Up 3 weeks (healthy)

  ok    disk     41% used, 59.2 GB free
  ok    address  https://shop.example.com/up answers 200
  FAIL  backup   30 hours ago; it may be at most 26 hours old

1 to fix, 1 not checked.
```

A `?` means Mobydock could not tell. It never shows that as good.

## Install

There is no download yet. With [Rust](https://rustup.rs) 1.99 or newer:

```sh
cargo install --git https://github.com/faridlab/mobydock
```

It needs `docker` with the Compose plugin, `df`, and `curl` for a health address. It runs on Linux and macOS.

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

**The commands in this file run as you.** Treat it with the same care as a script, and give it commands that only read:
Mobydock changes nothing itself, but it cannot promise that for them.

## Good to know

- **Exit codes:** 0 when nothing must be fixed, 1 when something must, 2 when Mobydock could not run.
- **Your settings stay private.** Mobydock shows the names of settings, never their values. Messages of other programs are
  shown with every value from the env file replaced by `[hidden]`. Values shorter than four characters are not replaced,
  and without an `env_file` there is nothing to compare with.
- **Services without a health check** show as `no check`. Add a `healthcheck` in your Compose file to do better.
- **A machine cannot report its own death.** Keep a monitor somewhere else as well.

## Licence

[MIT](LICENSE). The local development toolbox this repository held before is at the tag `old-toolbox`.
