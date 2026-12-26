# Design: Orcargo, a small hosting panel with a safe update

- **Status:** Accepted on 2026-12-25. Stages 0 to 4 and `deploy` are built. What comes next: [roadmap.md](roadmap.md).
- **This repository is public.** Keep product names, addresses, clients and real settings out of it, this page included.

## In one sentence

Orcargo is one program that turns a server or a laptop with Docker into a small hosting panel: it puts apps online from an
image, a Compose file, a ready-made app or a Git repository, and gives every one of them an update that is checked, backed
up, written down and honest about failure.

Today it checks, runs and updates stacks that already exist. The [roadmap](roadmap.md) leads to the rest.

## Decided by the owner

| Decision | Meaning |
|---|---|
| The repository is emptied and gets this new purpose | The 2021 toolbox (MariaDB, MongoDB, admin tools) goes; its history stays |
| It is a hosting panel, like Gocker | Decided on 2026-12-25. It will build images, connect to Git and offer ready-made apps. The safe update stays, for every app |
| It may set up and configure Caddy | One container for the machine. Orcargo writes its configuration and never carries traffic itself |
| It connects with Metaphor, and other people can use it for free | It must run without Metaphor and know nothing about our products |
| It watches production servers | Health, disk, memory, backups, certificates |
| It also helps on a laptop | Preparing a deployment, and daily development |
| The web page is built on `backbone-webapp` | The same React base as our other admin apps. The full copy in `webapp/` stays; the panel uses its colours, cards and chips, and has a small sign-in, menu, lists and forms of its own, as those of the base belong to another kind of server |
| The name is Orcargo | Decided on 2026-12-25; it was Mobydock, and nothing of the old name is supported: nobody used it in production. "Moby Dock" is the whale of Docker, and a search for it finds only that. Orca and cargo: the logo is never a whale like Docker's |
| The licence is Apache 2.0 | It was MIT until 0.3.0. It also covers patents, as companies ask for |
| The first alerts go to Telegram | Email comes second |

## Why build it

Updating a real store on one server showed the gap. It takes about eleven commands typed by hand, in an order that
matters, and the store is down from the first to the last. Going back is by hand too. `metaphor deploy` pushes images and
rolls out over SSH, but it does not do stop, back up, migrate, start.

## What it is not

- **Not a proxy of its own.** It will set up one Caddy container for the machine and write its configuration. Visitors never
  pass through Orcargo.
- **Not a backup format.** It runs the backup and restore commands of an app; later it also decides when, and proves that they work.
- **Not a second Docker.** An app is a Compose file, an env file and `orcargo.yaml` in a folder. They work without the panel.
- **Not a cluster.** One Orcargo looks after one machine. A panel may later show several; each keeps its own rules.
- **Not for strangers.** Apps of one panel can reach each other. Do not run apps of people who must not.

It becomes a hosting panel, as Coolify, Dokploy and Gocker (<https://github.com/boracomet/gocker>) are. We take ideas from
their documentation, never code. We read them; we did not run them.

## The commands

| Command | What it does | Changes anything? | Stage |
|---|---|---|---|
| `orcargo init` | Writes a first `orcargo.yaml` from the Compose files of a folder | Adds that file | |
| `orcargo config` | Is the settings file itself right? `--schema` describes it for editors | No | |
| `orcargo check` | Is this machine and its settings ready? Tools, disk, memory, ports, missing settings, a valid Compose file | No | 1 |
| `orcargo status` | Version, state and health of every service, disk, last backup | No | 1 |
| `orcargo update <version>` | Runs the update steps in order and stops at the first failure | Yes | 2 |
| `orcargo rollback` | Goes back to the previous version | Yes | 2 |
| `orcargo install <version>` | The first start on a new server | Yes | 2 |
| `orcargo deploy <version>` | From a laptop: sends the files of a version, and installs or updates on the server | Yes | 2 |
| `orcargo history` | Which version ran when, and how each update ended | No | 2 |
| `orcargo backup` | Runs the backup command under the update lock and records the result | Writes a backup | 5 |
| `orcargo watch` | Runs the checks on a schedule and sends an alert when something changes | Sends messages | 3 |
| `orcargo stacks` | The list of stacks of this machine | The list only | |
| `orcargo gateway` | Names for stacks, through one Caddy container; see [addresses](addresses.md) | The gateway and its networks | |
| `orcargo web` | The same in a browser, with start, stop, restart, logs, update and rollback | Yes | 4 |

Every reading command also has `--json`, and exits with code 1 when something must be fixed. The web page and Metaphor
use those same answers, so there is one source of truth.

The README shows an example. Orcargo always says what it could **not** check: "unknown" is never shown as "healthy".

## The settings file

One `orcargo.yaml` beside the Compose file; the [guide](guide/settings.md) lists what it holds today. The tool is generic, so everything
about a product lives there, per environment: a laptop and a server are rarely checked the same way.

The update steps come in three parts, because what may happen after a failure depends on the part.

`metaphor.deploy.yaml` stays. It says how an image gets from the laptop to the registry and the server. `orcargo.yaml`
says how the server checks and updates itself. The web page can never edit it.

`orcargo init` asks Docker Compose about each file and takes only the names of services from the answer, so no value of a
setting can reach the settings file. What a Compose file cannot tell is left as commented examples with `<...>` in place
of a command: nothing that init writes runs a command. It never writes over an `orcargo.yaml`.

`orcargo config` reads the settings file and nothing else, so it works in an editor's task or a repository's checks. A
mistake in the file is a finding (exit code 1); a file that cannot be read is exit code 2. The schema in `schema/` is
written by hand, and a test fails when it and the types know different settings.

## How an update works

1. Run `check`. Stop if something must be fixed.
2. Write down the current version.
3. Run `before_migrate`: fetch the new images, stop the app, back up.
4. Write down the exact time, then run `migrate`. A restore goes back to this moment: until here only the old version
   wrote to the database.
5. Run `after_migrate`: start the new version.
6. Wait until it is healthy, then record the result.

What happens on a failure depends on **where** it fails:

| Fails at | Database | Orcargo does |
|---|---|---|
| Check or image download | Unchanged | Nothing was stopped; the old version still runs |
| Stop or backup | Unchanged | Starts the old version again by itself |
| Migration | May be partly changed | Keeps the app stopped, shows the error and the choices |
| Start or health check | Changed | Shows the choices; does not go back by itself |
| Orcargo itself is stopped | Depends | `status` says so; run the update again, or go back |

**Going back changes the code, not the data.** After a migration, the old code may not work with the new tables. Putting
the database back as well loses every order placed since the backup. So Orcargo explains this and asks; it never decides
it alone.

This does not remove the downtime. Where old and new code must not use the same database at once, the application still
stops during an update. What improves is that no step is forgotten and a failure has a clear next step.

## From a laptop

`deploy` only brings files and starts the Orcargo on the server; every rule about updates stays in one place, there.

- **The work does not hang on the connection.** It runs in its own session and writes a log; the laptop only reads that log.
- **Files come from a git tag,** so what runs has a name, and secrets that git ignores cannot go along by accident.
- **The env file goes over once,** as input of `ssh`, never as an argument, and only when the server has none.
- **A first start is asked for by name** (`--first`), and refuses a machine with a container or volume of the stack: a
  guess that is wrong could run on a live database.
- **One stack, one server.** Several servers, building images, DNS and firewalls stay out.

## Watching production

Orcargo alerts when a service stops, restarts repeatedly or becomes unhealthy; when the disk is nearly full; when the
last backup is too old; and when a certificate is about to expire. It sends one message when a problem starts and one when
it ends, not one every minute.

A problem counts when two looks in a row see it, and is over in the same way. During an update it is silent. What cannot
be sent waits in a file, so an outage of the network hides nothing; after a crash a message can come twice, never not at all.
The bot's token goes to `curl` as input, because everyone on a machine can read the arguments of a program.

A server cannot report its own death. An outside check, such as Uptime Kuma on another machine, is still needed.

Testing that a backup really restores is worth more than checking its age. It comes after stage 3, as a command each
product supplies, because restoring is different for each one.

## On a laptop

- `orcargo status --env dev`: which services run and which are unhealthy.
- `orcargo check --env production`: compares the production settings file with its example before a deployment, and names
  missing settings without printing any value.
- A practice update on a local copy of the production stack, with the same command the server uses.

Starting and stopping development stacks stays with `metaphor docker`. A second command for it would only confuse.

## How it connects with Metaphor

- `metaphor orcargo <command>` passes the command to the `orcargo` program, from the workspace root or any
  folder in it. It is in `metaphor-cli` after 0.18.0. `metaphor` itself exits 1 for every failure; a script that needs
  the exit codes calls `orcargo`.
- `metaphor deploy push` builds and pushes images; `orcargo deploy` starts them. A release can run one after the other.
- Without Metaphor, people download one file and run it.

## How it is built

- **Rust, one program,** like the other Metaphor tools, following the workspace's Rust rules (NS01 to NS12).
- **It calls the `docker` command** instead of the Docker API. This follows the user's Docker context, and what it runs can
  be copied and run by hand. Both commands answered in under half a second on a development stack.
- **Files for what an app needs, one database for what the panel owns.** The update history and the jobs are plain files beside the
  stack. The list of stacks, and later people and keys, are one SQLite file; see "The data folder" below.
- **SQLite is built in,** so the program stays one file. For Linux, a release compiles it with clang against the headers of the musl
  that comes with Rust.
- **Servers:** Linux on x86-64 and ARM, as one file without other dependencies. The tests pass on ARM Linux in a
  container; a real server has not been tried.

### The data folder

- **An update never needs it.** Only `stacks`, and `web` when it shows the list, open it. A test runs an update and a rollback
  without the folder and with a broken one.
- **Its owner only** (0700, files 0600). One that others can read is refused, not mended quietly.
- **Steps of the schema** are inside the program, each in one transaction. A database of a newer program is refused and left as it is.
- **Several programs may have it open:** WAL, a wait for whoever writes, and every write in one `BEGIN IMMEDIATE` transaction that can
  read and refuse.
- **A stack is added in the terminal,** and its number is given once. Its settings file and every folder above must belong to the
  user or root and be writable by nobody else, checked each time it is read, without exception for shared folders, as `sshd` does.
- **Stored secrets are sealed** with XChaCha20-Poly1305, a new nonce each time, bound to their table, column and row. The key is a
  file in the folder, or comes from `ORCARGO_SECRET` with Argon2id. A sealed known value tells a wrong key before anything is written.
  This protects a copy of the database, not a machine: who can act as the owner of the folder can read the key file.

### People

The rules are in [`panel.md`](panel.md). Those that need no database are in `src/people/`; `src/store/` applies them, and takes the time
from whoever calls it.

- **One change, one transaction** that reads the session and the role of the one who asks again. The methods take the number of a
  session, so a key for programs cannot call them.
- **No password is computed inside a transaction:** the try is counted and written, the password is computed, then the answer is
  written. A gate lets two be computed at once and four wait.
- **Nothing a stranger sends grows the database or removes a count:** wrong tries are counted in a fixed number of buckets, and the
  activity has a limit for each kind.
- **Only one-way hashes are kept** of passwords (Argon2id, with its cost beside it) and of codes, tokens and keys (SHA-256). The
  secret of an authenticator app is sealed, as below.

### Why the commands do not use `backbone-framework`

[`backbone-framework`](https://github.com/faridlab/backbone-framework) is for backend services: an HTTP server, entities,
PostgreSQL, sign-in, queues. It is public and on crates.io, so nothing prevents using it. But the commands run, print and
stop; they have no server, entities or database, and Orcargo must keep working while the database it watches is down.
Its smallest useful crate, `backbone-health`, answers "is this service itself healthy?", which is not the question here.

Stage 3 needed none of it: `watch` is a loop without a server of its own, and systemd keeps its log and starts it again.
Stage 4 needed none either: `web` answers this machine only, with one key, which the standard library does in one small
file. Accounts, or answering a network, would change that; then look again, crate by crate:

| Crate | Possible use | Watch out |
|---|---|---|
| `backbone-health` | Orcargo's own health address | None known |
| `backbone-observability` | Logs of `web` | Turn off the metrics and tracing it does not need |
| `backbone-rate-limit` | Slows down guessing at sign-in | Use its in-memory store, not Redis |
| `backbone-auth` | Accounts, once the page is reachable from a network | Check that it works without PostgreSQL |
| `backbone-core`, `backbone-orm` | Not planned | They bring PostgreSQL and entities |

### Rules the updater keeps

- **An event is written before its action.** A crash or lost connection can then never hide that something was going on.
- **"The database may have changed" sticks.** After a failed migration, a second attempt that fails early must not start
  the old version by itself, and still remembers the last version that worked and the moment to go back to.
- **The version lives in the env file only.** A variable of the same name in the shell would win over the file, so
  Orcargo refuses to start then.
- **A step has no time limit.** Stopping a slow migration halfway does more harm than waiting.

## Safety rules

1. It never prints a secret, also not in errors, logs or JSON. The [guide](guide/good-to-know.md) says exactly what is hidden.
2. It never deletes a volume, and has no "clean everything" command.
3. The repository is public: no product names, addresses, clients or real settings in code, tests or examples.
4. The web page listens on `127.0.0.1` only and wants a key; an SSH tunnel reaches it. Access to Docker is in practice full
   control of the server, so the page can order only what "Rules the page keeps" allows.
5. One update at a time: a lock stops two people from updating the same stack together.

## Stages

| Stage | Contents | Finished when |
|---|---|---|
| 0 | Tag the old content, empty the repository in a normal commit, set up the Rust project | The old files can still be read at the tag |
| 1 | `check`, `status`, `--json` | Both work on two real development stacks, and a stopped or unhealthy service is reported |
| 2 | `update`, `rollback`, `history` | On a local copy of a production stack, an update works, and a forced failure in each row of the table above ends as described |
| 3 | `watch` and alerts | A stopped service and an old backup each send one message, and one more when fixed |
| 4 | Web page | Every button does its work on a real throwaway stack, failures included, on phone and desktop |

Stage 1 comes first because an update relies on its checks. What comes after stage 4 is in the [roadmap](roadmap.md).

## The web page

The first page only showed what `status` prints. That was not worth a program that keeps running, so it became the place for daily
work: one page for the stacks of a machine, where a person sees a problem and does something about it.

| A person wants to | The page | Proven by |
|---|---|---|
| see what is wrong | Services, machine, application; what is old or was not checked never looks good | `App.test.tsx`, `tests/panel.rs` |
| find out why | The log of a service, followed and filtered | `a_log_is_in_order_and_without_secrets` |
| get it working | Start, stop, restart; nothing starts while an update is unfinished | `nothing_starts_by_hand_while_an_update_is_unfinished` |
| bring a new version | The same code as `orcargo update`, line by line, with its question | `an_update_asks_first_and_only_the_right_answer_counts` |
| get out of a failed update | Go back, and choose what happens to the database | A walk on a throwaway stack |

### Rules the page keeps

- **A key, not a password.** Whoever can use Docker controls the machine, and other accounts of a machine can reach `127.0.0.1`.
  The key is 32 random bytes, new at every start, in a file only its owner reads. It travels in a header, never in a cookie: browsers share cookies
  between all ports of `localhost`, and send them along when another website asks.
- **The key reaches the browser after a `#`,** which browsers do not send to a server; the page then takes it out of the address.
- **Only the name `127.0.0.1`.** Another website can point its own name at that address, so a request for any other name is
  refused. So is `localhost`: it can also mean `::1`, where another program may listen and would get the key.
- **At most 32 requests at a time,** so that a program that only opens connections cannot take what a running update needs. At
  most 24 of them may be callers without the key. When one more comes, the one of those that waited longest is closed: who has
  the key still gets in.
- **One request for each connection,** at most 16 KiB with its headers, sent within five seconds. An answer that nobody reads is
  given up.
- **One way in.** One place decides from the headers who asks, and one table says who may call which address. An address that
  is not in the table is refused, and the body of who is not let in is never read.
- **A change comes as JSON and from our own page.** `POST`, `PUT`, `PATCH` and `DELETE` need `Content-Type: application/json`,
  and an `Origin`, when there is one, must be `http://` and the `Host`. No answer allows another website anything (no CORS).
- **No free command.** The page sends one of a few orders. A name must belong to the stack, a version must look like one, and the
  steps come from `orcargo.yaml`, which the page cannot change.
- **The page has no updater of its own.** `update` and `rollback` run the same code as in a terminal, under the same lock.
- **A question belongs to one change.** An answer names both, so a late click cannot answer the next question.
- **An old answer never looks good,** and no button works on top of one. After a change the stack is looked at again first.
- **Two pages cause one look.** A look runs Docker and the commands of the stack, so an answer is shared for five seconds,
  unless a change began or ended meanwhile.

### How a change runs

Every order of the page is a program of its own, `orcargo job`, which `web` starts in its own process group. So Ctrl-C, a closed
terminal or a crash ends the page and not a migration.

- **One file for each change,** `.orcargo/<environment>/jobs/<number>.jsonl`, readable by its owner only: the start with its time,
  every line shown, every question, and the end. `web` writes the start before the program exists, so nothing happens unseen.
- **The program holds its file locked while it lives,** from the moment the file is made. A file without an end that nobody holds is a
  change that was interrupted. This needs no process numbers, which a system uses again.
- **An answer is a file too,** made only once, so two pages cannot answer the same question differently. A page that starts later can
  still answer.
- **The page only reads the files.** Two pages, or a page after a restart, show the same.
- The last 50 changes are kept, with at most 50,000 lines each. The history of versions stays a file of its own, because an update in a
  terminal has no such file.

Builds and backups will run the same way.

### One program for every stack

`orcargo serve` is the same server with the stacks of the list, and the alerts.

- **The list is read again every five seconds,** and every settings file with it, with the check of who may write it. A stack keeps
  its number. One that cannot be used stays on the page with why.
- **One thread watches one stack** and sleeps between two looks. One that hangs holds only itself; one that panics is tried again
  half a minute later. What a panic says is not written, as it may hold a value of a setting.
- **The page asks about one stack at most eight times at once,** so a stack whose programs hang cannot take every place.
  With accounts it is four, and two of one person. Only what runs programs of the stack counts. The page asks those one
  after the other from one tab: how it is and what it uses in one row, a log or a check beside them, so it never waits for them.
- **One thing answers "who is this?"** (`http::Identity`): `web` with its key, `serve` with its accounts (`src/accounts/`): a
  bearer that starts with `orc_` is a key, anything else a session. Each request opens its own connection to the database, which
  costs about a tenth of a millisecond.
- **The entry decides once who may call an address** (`src/http/rules.rs`), also that whoever must set up an authenticator app
  does nothing else. What is about one person, the store checks again inside its transaction.
- **A connection is not work.** Up to 256 may wait to be read; the oldest makes room, and taking them never waits. A place of
  the 32 is taken when a request is all here and it is known who asks, and held until its answer is written.
- **What strangers ask takes none of those places,** and at most eight run at once, apart for `hello`, signing in and links, so
  that strangers who make the panel compute passwords do not take the places of who is signed in. `hello` needs no place and no
  database once there are people. A request with a link that waits or a known browser is looked up first (one read) and then
  treated as of somebody signed in.
- **One person holds at most 8 places, their keys at most 4 of them.**
- **One panel for one data folder.** `serve` holds `serve.lock` and writes its port in it, which the terminal commands read.
- **A finished change is read from its file once;** the activity keeps its summary as long as the file keeps size and time.
- **It can take its port from the system** (`LISTEN_PID`, `LISTEN_FDS`), only a socket that listens on `127.0.0.1`. Which of the
  two opened the port is a value of its own (`serve::Port`), because sessions must end when the program opened it itself.
- **`problems` reads what the watching program wrote down** and asks Docker nothing. It says `on`, `behind`, `paused` (a change
  runs), `off` (nobody watches, so nothing is known) or `unset`. Only what is watched has problems in it.
- **`SIGTERM` and `SIGINT` end it.** A change is a program of its own in its own process group and goes on. A message that was not
  sent waits in its file.
- **Text of programs has a type of its own** (`ProgramText`). One place decides for an answer whether it is written or replaced by
  "an operator can read why", which is what a viewer gets.
- **A change writes down who asked,** in the first line of its job file and in the history; an answer, who gave it. A key for
  programs answers only the questions of its own changes.

`serve` also keeps the gateway up to date, on a thread of its own: it follows `docker events` and applies what changed
([addresses](addresses.md)). With nothing new it asks Docker once a minute, with four commands (`ps`, `inspect`,
`network inspect`, and one inside the gateway), and Compose once in five minutes for each stack that has a name. A gateway
that is down or a stack that is slow holds up nothing else. On a public gateway it also asks DNS, once a minute, about each
name that waits for a certificate, on a thread of its own.

### Starting with the machine

`orcargo service` writes the files of systemd or launchd, marked as its own, and touches no other.

- **What a service runs can only be replaced by who runs it, or root** (`trust::kept`, the rule for settings files, followed
  through every link). Else another user of the machine would get that user's rights, root's included.
- **A socket unit holds the port,** and the service restarts without a last try: systemd closes the socket of a service that it
  gave up on. Five seconds between two starts keep a broken one cheap.
- **`KillMode=process`** (launchd: `AbandonProcessGroup`) leaves a running change alone.
- **No sandboxing settings.** The commands of a settings file run from the panel and must do what they do in a terminal: write
  anywhere their user may, use `/tmp` together with Docker, and use `sudo`.
- **The taking over of the socket is the `listenfd` crate,** which holds the unsafe code that turns a file number into a socket.

### How the page is built

- The server is in `src/http/`: `axum` for the routes, on `hyper`, on one thread of `tokio`. What runs Docker runs on threads of
  its own, so a slow Docker holds up no other request. The addresses are under `/api/v1/`. There is no TLS code.
- The built files are committed in `webapp/page/` and go inside the program, so a server needs one file and building it needs
  no Node.
- **`webapp/` is a copy of `backbone-webapp`,** decided by the owner on 2026-12-25. That base is private, so the copy came
  without its history, and without product names and the parts made for one product. Check the same when taking over a newer base.
- **One page, two doors.** It asks `hello` first: the page of `web` wants its key, the panel of `serve` a person
  (`webapp/src/orcargo/Root.tsx`). One view of a stack serves both; for a viewer it offers nothing that changes something and
  asks for no text of programs.
- **The panel keeps two things in the browser,** the session and the token that says this browser signed in before. The code of
  a link is taken out of the address at once and held in memory only. Where the person is stands after `#/`, so a reload stays
  there.
- **The server decides, the page follows.** A button that a role may not use is not shown, but the server refuses it all the
  same. The page asks who it is every 15 seconds and after every refusal; `401` goes back to sign-in, and an act that needs the
  password again is sent once more after it was given.
- **It asks for little.** At most five requests are on the way at a time, nothing is asked while the tab is hidden, and a
  `429` is waited out as told. A `503` keeps the session; signing in and a link are tried again by themselves for 15 seconds.
- **The page uses only the look of the base:** its colours, card and chips, from `webapp/src/orcargo/`. The base expects the
  sign-in and list endpoints of a backbone service; nothing of that is in the built files.

## Risks

| Risk | Answer |
|---|---|
| The tool delays the products that need it | Stage 4 can wait; written update steps keep working without Orcargo |
| A bug in the updater harms a real server | Practise every failure on a local copy first; a backup always comes before a migration |
| The panel grows faster than its safety | Every new way to change an app goes through the file of the change, the lock and the history |
