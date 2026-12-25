# Design: Mobydock checks, updates and watches Docker Compose servers

- **Status:** Accepted on 2026-12-25. Stages 0 to 4 and `deploy` are built.
- **This repository is public.** Keep product names, addresses, clients and real settings out of it, this page included.

## In one sentence

Mobydock is one program that sits beside a Docker Compose stack, on a server or on a laptop, and answers three
questions: is it ready, is it healthy, and can I update it safely?

## Decided by the owner

| Decision | Meaning |
|---|---|
| The repository is emptied and gets this new purpose | The 2021 toolbox (MariaDB, MongoDB, admin tools) goes; its history stays |
| It will have a web page, like Gocker | Later, after the commands work |
| It connects with Metaphor, and other people can use it for free | It must run without Metaphor and know nothing about our products |
| It watches production servers | Health, disk, memory, backups, certificates |
| It also helps on a laptop | Preparing a deployment, and daily development |
| The web page is built on `backbone-webapp` | The same React base as our other admin apps; a full copy is public here, in `webapp/` |
| The name stays for now | See "The name" under Risks |
| The first alerts go to Telegram | Email comes second |

## Why build it

Updating a real store on one server showed the gap. It takes about eleven commands typed by hand, in an order that
matters, and the store is down from the first to the last. Going back is by hand too. `metaphor deploy` pushes images and
rolls out over SSH, but it does not do stop, back up, migrate, start.

## What it is not

- **Not a hosting panel.** It does not build images, connect to Git, or replace Compose.
- **Not a reverse proxy.** Each stack keeps its own.
- **Not a backup tool.** It runs the product's own backup command and checks how old the last backup is.
- **Not a manager of many servers.** One Mobydock looks after the stacks on its own machine.

Gocker (<https://github.com/boracomet/gocker>) does all of these. We take ideas from its documentation, not its code: its
first commit is from 24 December 2026 and it has one author. We read it; we did not run it.

## The commands

| Command | What it does | Changes anything? | Stage |
|---|---|---|---|
| `mobydock check` | Is this machine and its settings ready? Tools, disk, memory, ports, missing settings, a valid Compose file | No | 1 |
| `mobydock status` | Version, state and health of every service, disk, last backup | No | 1 |
| `mobydock update <version>` | Runs the update steps in order and stops at the first failure | Yes | 2 |
| `mobydock rollback` | Goes back to the previous version | Yes | 2 |
| `mobydock install <version>` | The first start on a new server | Yes | 2 |
| `mobydock deploy <version>` | From a laptop: sends the files of a version, and installs or updates on the server | Yes | 2 |
| `mobydock history` | Which version ran when, and how each update ended | No | 2 |
| `mobydock watch` | Runs the checks on a schedule and sends an alert when something changes | Sends messages | 3 |
| `mobydock web` | The same information in a browser | No, at first | 4 |

Every reading command also has `--json`, and exits with code 1 when something must be fixed. The web page and Metaphor
use that same JSON, so there is one source of truth.

The README shows an example. Mobydock always says what it could **not** check: "unknown" is never shown as "healthy".

## The settings file

One `mobydock.yaml` beside the Compose file; the README lists what it holds today. The tool is generic, so everything
about a product lives there, per environment: a laptop and a server are rarely checked the same way.

The update steps come in three parts, because what may happen after a failure depends on the part.

`metaphor.deploy.yaml` stays. It says how an image gets from the laptop to the registry and the server. `mobydock.yaml`
says how the server checks and updates itself. The web page can never edit it.

## How an update works

1. Run `check`. Stop if something must be fixed.
2. Write down the current version.
3. Run `before_migrate`: fetch the new images, stop the app, back up.
4. Write down the exact time, then run `migrate`. A restore goes back to this moment: until here only the old version
   wrote to the database.
5. Run `after_migrate`: start the new version.
6. Wait until it is healthy, then record the result.

What happens on a failure depends on **where** it fails:

| Fails at | Database | Mobydock does |
|---|---|---|
| Check or image download | Unchanged | Nothing was stopped; the old version still runs |
| Stop or backup | Unchanged | Starts the old version again by itself |
| Migration | May be partly changed | Keeps the app stopped, shows the error and the choices |
| Start or health check | Changed | Shows the choices; does not go back by itself |
| Mobydock itself is stopped | Depends | `status` says so; run the update again, or go back |

**Going back changes the code, not the data.** After a migration, the old code may not work with the new tables. Putting
the database back as well loses every order placed since the backup. So Mobydock explains this and asks; it never decides
it alone.

This does not remove the downtime. Where old and new code must not use the same database at once, the application still
stops during an update. What improves is that no step is forgotten and a failure has a clear next step.

## From a laptop

`deploy` only brings files and starts the Mobydock on the server; every rule about updates stays in one place, there.

- **The work does not hang on the connection.** It runs in its own session and writes a log; the laptop only reads that log.
- **Files come from a git tag,** so what runs has a name, and secrets that git ignores cannot go along by accident.
- **The env file goes over once,** as input of `ssh`, never as an argument, and only when the server has none.
- **A first start is asked for by name** (`--first`), and refuses a machine with a container or volume of the stack: a
  guess that is wrong could run on a live database.
- **One stack, one server.** Several servers, building images, DNS and firewalls stay out.

## Watching production

Mobydock alerts when a service stops, restarts repeatedly or becomes unhealthy; when the disk is nearly full; when the
last backup is too old; and when a certificate is about to expire. It sends one message when a problem starts and one when
it ends, not one every minute.

A problem counts when two looks in a row see it, and is over in the same way. During an update it is silent. What cannot
be sent waits in a file, so an outage of the network hides nothing; after a crash a message can come twice, never not at all.
The bot's token goes to `curl` as input, because everyone on a machine can read the arguments of a program.

A server cannot report its own death. An outside check, such as Uptime Kuma on another machine, is still needed.

Testing that a backup really restores is worth more than checking its age. It comes after stage 3, as a command each
product supplies, because restoring is different for each one.

## On a laptop

- `mobydock status --env dev`: which services run and which are unhealthy.
- `mobydock check --env production`: compares the production settings file with its example before a deployment, and names
  missing settings without printing any value.
- A practice update on a local copy of the production stack, with the same command the server uses.

Starting and stopping development stacks stays with `metaphor docker`. A second command for it would only confuse.

## How it connects with Metaphor

- `metaphor mobydock <command>` passes the command to the `mobydock` program, from the workspace root or any
  folder in it. It is in `metaphor-cli` after 0.18.0. `metaphor` itself exits 1 for every failure; a script that needs
  the exit codes calls `mobydock`.
- `metaphor deploy push` builds and pushes images; `mobydock deploy` starts them. A release can run one after the other.
- Without Metaphor, people download one file and run it.

## How it is built

- **Rust, one program,** like the other Metaphor tools, following the workspace's Rust rules (NS01 to NS12).
- **It calls the `docker` command** instead of the Docker API. This follows the user's Docker context, and what it runs can
  be copied and run by hand. Both commands answered in under half a second on a development stack.
- **Files, not a database:** the update history is a plain file beside the stack.
- **Servers:** Linux on x86-64 and ARM, as one file without other dependencies. The tests pass on ARM Linux in a
  container; a real server has not been tried.

### Why the commands do not use `backbone-framework`

[`backbone-framework`](https://github.com/faridlab/backbone-framework) is for backend services: an HTTP server, entities,
PostgreSQL, sign-in, queues. It is public and on crates.io, so nothing prevents using it. But the commands run, print and
stop; they have no server, entities or database, and Mobydock must keep working while the database it watches is down.
Its smallest useful crate, `backbone-health`, answers "is this service itself healthy?", which is not the question here.

Stage 3 needed none of it: `watch` is a loop without a server of its own, and systemd keeps its log and starts it again.
Stage 4 needed none either: `web` answers `GET` for five fixed addresses on this machine, which the standard library does
in one small file. A sign-in would change that; then look again, crate by crate:

| Crate | Possible use | Watch out |
|---|---|---|
| `backbone-health` | Mobydock's own health address | None known |
| `backbone-observability` | Logs of `web` | Turn off the metrics and tracing it does not need |
| `backbone-rate-limit` | Slows down guessing at sign-in | Use its in-memory store, not Redis |
| `backbone-auth` | Sign-in, once pages can change things | Check that it works without PostgreSQL |
| `backbone-core`, `backbone-orm` | Not planned | They bring PostgreSQL and entities |

### Rules the updater keeps

- **An event is written before its action.** A crash or lost connection can then never hide that something was going on.
- **"The database may have changed" sticks.** After a failed migration, a second attempt that fails early must not start
  the old version by itself, and still remembers the last version that worked and the moment to go back to.
- **The version lives in the env file only.** A variable of the same name in the shell would win over the file, so
  Mobydock refuses to start then.
- **A step has no time limit.** Stopping a slow migration halfway does more harm than waiting.

## Safety rules

1. It never prints a secret, also not in errors, logs or JSON. The README says exactly what is hidden.
2. It never deletes a volume, and has no "clean everything" command.
3. The repository is public: no product names, addresses, clients or real settings in code, tests or examples.
4. The web page listens on `127.0.0.1` only and starts read-only; an SSH tunnel reaches it. Buttons that change something
   need a sign-in and their own design first, because access to Docker is in practice full control of the server.
5. One update at a time: a lock stops two people from updating the same stack together.

## Stages

| Stage | Contents | Finished when |
|---|---|---|
| 0 | Tag the old content, empty the repository in a normal commit, set up the Rust project | The old files can still be read at the tag |
| 1 | `check`, `status`, `--json` | Both work on two real development stacks, and a stopped or unhealthy service is reported |
| 2 | `update`, `rollback`, `history` | On a local copy of a production stack, an update works, and a forced failure in each row of the table above ends as described |
| 3 | `watch` and alerts | A stopped service and an old backup each send one message, and one more when fixed |
| 4 | Web page, read-only | It shows the same as `status --json`, on phone and desktop |

Stage 1 comes first because an update relies on its checks.

## The web page

`mobydock web` serves one page and the same JSON as `status --json`. The built files are committed in `webapp/page/` and go
inside the program, so a server needs one file and building it needs no Node.

- **`webapp/` is a copy of `backbone-webapp`,** decided by the owner on 2026-12-25. That base is private, so the copy came
  without its history, and without product names and the parts made for one product. Check the same when taking over a newer base.
- **The page uses only the look of the base:** its colours, card and chips, from `webapp/src/mobydock/`. The base expects the
  sign-in and list endpoints of a backbone service; nothing of that is in the built files, which are a tenth of the size.
- **An old answer never looks good.** When Mobydock stops answering, the page says so and takes the colours away.
- **Listening on `127.0.0.1` is not enough.** Another website can point its own name at that address, so a request for any
  other name is refused, and so is one that another website starts.
- **Two pages cause one look.** A look runs Docker and the commands of the stack, so an answer is shared for five seconds.

## Risks

| Risk | Answer |
|---|---|
| The tool delays the products that need it | Stage 4 can wait; written update steps keep working without Mobydock |
| A bug in the updater harms a real server | Practise every failure on a local copy first; a backup always comes before a migration |
| The tool slowly becomes a second Gocker | "What it is not" is the limit; crossing it needs a new decision |
| The name | Docker calls its whale "Moby Dock", and its [trademark guidelines](https://www.docker.com/legal/trademark-guidelines/) protect the whale design. We found no rule about the name alone. Never use a whale as the logo, and decide again before promoting the tool |
