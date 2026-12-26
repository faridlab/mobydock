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
| `orcargo stacks` | The stacks of this machine: list, add and remove them | The list only |
| `orcargo service` | Make `orcargo serve` start with the machine, with systemd or launchd | The service only |
| `orcargo gateway` | Names such as `http://shop.localhost` or `https://shop.example.com` for your stacks, through one Caddy container | The gateway and its networks |
| `orcargo web` | A page in your browser: see, start, stop, update and go back, and read logs | Yes, when you click |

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

![The page of a stack: its services, the machine, and the buttons to update, stop and restart](docs/images/page.png)

`orcargo serve` shows every stack of a machine to people who sign in, each with a role:

![The list of stacks of a panel: one stack with a stopped service first, then one where everything is good](docs/images/panel.png)

**It is young.** `update` and `rollback` were rehearsed on a copy of a production stack, failures included, but not yet on a real
server. Rehearse with your own stack first.

## Try it

[examples/demo](examples/demo/README.md) is a small stack to try an update on, one that works, one that never becomes healthy and one whose migration
fails, in about five minutes.

## Install

On Linux or a Mac, with Homebrew:

```sh
brew install faridlab/tap/orcargo
```

On a server, the script compares the checksum of the program and puts it in `/usr/local/bin`, or in `~/.local/bin` when you may not
write there. `ORCARGO_VERSION=0.6.0` before `sh` takes that version.

```sh
curl -fsSL https://raw.githubusercontent.com/faridlab/orcargo/master/scripts/install.sh | sh
```

Every file of a release was built by GitHub from its tag. With the GitHub command you can check that:
`gh attestation verify <file> --repo faridlab/orcargo`. The Linux program runs on any Linux of its processor.

To build it yourself, with [Rust](https://rustup.rs) 1.99 or newer:

```sh
cargo install --git https://github.com/faridlab/orcargo
```

Building also needs a C compiler, for the SQLite that goes into the program.

It needs `docker` with the Compose plugin, `sh`, `df`, and `curl` for a health address. It runs on Linux and macOS.

What `orcargo serve` costs while it waits:

| | Memory | Of one processor core |
|---|---|---|
| No watched stack (started by systemd; 6 minutes on 64-bit ARM Linux in a container) | 3.9 MB | 0.013% |
| Two watched stacks | 4.6 to 6.7 MB | 0.06%; 0.85% with the `docker` commands it starts |

## Start

```sh
cd your-stack
orcargo init      # writes orcargo.yaml from the Compose files of this folder
orcargo check     # is this machine ready?
orcargo status    # how is the stack?
orcargo web --open
```

`init` changes nothing in your stack. To update with Orcargo, fill in [your steps](docs/guide/updates.md): how to back up, how to
migrate, how to start.

**The commands in `orcargo.yaml` run as you.** Treat that file with the same care as a script.

## Read more

| Page | What is in it |
|---|---|
| [The settings file](docs/guide/settings.md) | `init`, `config`, completion in your editor, and every setting |
| [Updates, and going back](docs/guide/updates.md) | The steps, what happens after a failure, and what your backup must get right |
| [From a laptop to the server](docs/guide/servers.md) | `deploy`, and the first start on a new server |
| [Alerts](docs/guide/alerts.md) | `watch` with Telegram, as a service of the system |
| [The list of stacks](docs/guide/stacks.md) | `stacks`, the data folder, what to back up |
| [In a browser](docs/guide/browser.md) | What the page can do, its key, and using it on a server |
| [Names for stacks](docs/guide/addresses.md) | `http://shop.localhost`, and `https://shop.example.com` on a server: the gateway, certificates, taken ports, networks, and moving from a proxy of your own |
| [One program for all stacks](docs/guide/serve.md) | `serve`: the alerts and the panel for every stack of the list |
| [People and keys](docs/guide/people.md) | Accounts, roles, keys for programs, and what to do when locked out |
| [Good to know](docs/guide/good-to-know.md) | Exit codes, what is hidden in messages, override files |
| [Design](docs/design.md) | How it is meant to work, and why |

## Help

[CONTRIBUTING.md](CONTRIBUTING.md) says how to start, and the [roadmap](docs/roadmap.md) what is planned. A security problem goes
[here](SECURITY.md), not into an issue.

## Licence

[Apache 2.0](LICENSE); versions up to 0.3.0 were MIT. The licences of what the web page uses are in [webapp/page/licenses.md](webapp/page/licenses.md). The local development toolbox this repository held before is at the tag `old-toolbox`.
