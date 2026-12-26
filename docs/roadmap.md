# Roadmap

- **Status:** The owner decided on 2026-12-25 that Orcargo becomes a hosting panel. The pieces and their order are a proposal,
  and the open questions are at the end.
- Each milestone is a release that is useful alone. Each numbered piece is one pull request, with its own proof.
- The word after a piece is its **lane**. Pieces of one milestone in different lanes can be built at the same time.
  Pieces in the same lane touch the same files and go one after another.

| Lane | Files |
|---|---|
| `core` | `src/update.rs`, `src/act.rs`, `src/job.rs`, `src/history.rs`, `src/backup.rs`, `src/config.rs` |
| `server` | `src/http/`, `src/panel.rs`, `src/main.rs` |
| `store` | `src/store/`, `src/people.rs`, `src/secret.rs` |
| `page` | `webapp/src/` and the built files in `webapp/page/` |
| `gateway` | `src/gateway/` |
| `build` | `src/build.rs`, `src/source.rs`, `src/catalog/` |
| `project` | `.github/`, `docs/`, `examples/`, `scripts/` |

## The promise

A small hosting panel for your own server. It puts apps online from an image, a Compose file, a ready-made app or your Git
repository, with addresses and certificates, as one program that needs nothing but Docker.

What makes it different: **every app gets an update you do not have to be afraid of.** Orcargo makes sure of a backup, writes
each step down before it does it, says after a failure exactly where you are, never decides about your database, and never
shows a secret. An app is plain files that also work without the panel.

Coolify, Dokploy and Gocker have more features today. We do not race them on the number. What we have must be complete.

## 0.3.0: the page acts

- [x] **1.1** Start, stop, restart, logs, check, update and rollback from the page, behind a key. `page` `server`
- [x] **1.2** A change goes on when `orcargo web` stops. Each change is a program of its own, with a file
  `.orcargo/<env>/jobs/<n>.jsonl` that holds its start, lines, questions and end. `core`
  *Proof:* stop `web` during a migration, start it again, and the page shows the change and its end.
- [x] **1.3** Start, stop and restart are written down before they happen, and shown with the updates. `core`
  *Proof:* a machine that fails right after the writing leaves an entry that says "interrupted".
- [x] **1.4** An environment for each stack: `orcargo web ./shop:production ./blog:dev`. `server`

## 0.4.0: a new name, try it in five minutes, and join in

- [x] **2.0** The new name and the Apache 2.0 licence. `core`
- [x] **2.1** CI runs `scripts/gate.sh` for every pull request, on Linux and macOS. `project`
  *Proof:* a hand-made change in `webapp/page/` fails.
- [x] **2.2** Releases built by CI as a draft, for Linux and Mac, with checksums and a proof of where they were built. `project`
- [x] **2.3** `brew install`, and an install script that checks the checksum. `project`
- [x] **2.4** `orcargo init` writes a first `orcargo.yaml` from what it sees in the Compose file. `core`
- [x] **2.5** A demo stack in `examples/`: an application, PostgreSQL, a migration, backup and restore. `project`
- [x] **2.6** CI runs the demo with real Docker, through every failure of an update. `project`
- [x] **2.7** `CONTRIBUTING.md`, `SECURITY.md`, a code of conduct, forms for issues and pull requests, first tasks. `project`
- [x] **2.8** Documentation pages; the README becomes short. `project`
- [x] **2.9** `orcargo config` checks the settings file alone, and editors get a schema for it. `core`

## 0.5.0: a panel that runs by itself, with people

The rules for people, roles and keys, and the addresses of the API, are in [panel.md](panel.md).

- [x] **3.1** A new web server inside (`axum`), with the same answers as before under `/api/v1`. It listens on this machine
  only, and Orcargo holds no TLS code. `server`
  *Proof:* every test of the old server passes against the new one, the refused names and the request limit included.
- [x] **3.2** A data folder and one SQLite file for what the panel owns. An update never needs it. `store`
  *Proof:* an update and a rollback work with the database file removed.
- [x] **3.3** Stored secrets are sealed with a key file, or a passphrase in `ORCARGO_SECRET`. `store`
  *Proof:* a test finds no secret as text in the database file.
- [x] **3.4** The list of stacks of this machine: `orcargo stacks add`. A folder that moved is shown, not dropped. `store`
- [x] **3.5** `orcargo serve`: the panel and the alerts for every stack in one program. One that hangs does not stop the
  others. `server`
  *Proof:* a test where one stack hangs and one panics while the others are shown and watched.
- [ ] **3.6** `orcargo service install`: it starts with the machine, with systemd or launchd. `server`
  With systemd, the system holds the port. Walked with systemd in a container, accounts and a restart of the container
  included; on a Mac it was loaded by launchd, started
  again after a kill, and stopped and started a real container. A restart of a real machine is not yet proven.
  *Proof:* restart the machine. The idle memory and processor use are measured and written in the README.
- [x] **3.7** The first start prints a link with a one-time code; it makes the owner's account. Sign-in with a password and an
  authenticator app. `orcargo reset-password` helps who is locked out. `store`
  *Proof:* wrong passwords get slower answers; a session ends at sign-out, and when the password changes.
  On the page since 3.9.
- [x] **3.8** Roles: owner, admin, operator, viewer. Keys for the terminal and for CI, each with a name, a role and an end. `store`
  *Proof:* one test tries every address with every role and every kind of key.
  Managing people on the page is 3.10.
- [x] **3.9** The page becomes the panel: sign-in, menu, and lists of stacks, changes and activity, from the React base. `page`
  *Proof:* a walk in the browser as a viewer shows no button that changes something, and the server refuses a hand-made request.
- [x] **3.10** People: invite with a link, change a role, remove. `page`
- [x] **3.11** The page shows the problems the alerts see, since when, and which messages wait. `page`

## 0.6.0: addresses

What a person gets, how the gateway reaches a stack, and the rules it keeps are in [addresses.md](addresses.md).

- [x] **4.1** Routes in `orcargo.yaml`; `check` reports a name that two stacks want. `core`
- [x] **4.2** On a laptop: `http://shop.localhost` for every stack, through one Caddy container that Orcargo sets up. A new
  configuration is checked before it is used, and the last good one is kept. `gateway`
  *Proof:* two stacks under names without ports; one stops and the other still answers; a broken route changes nothing.
- [ ] **4.3** On a server: public names with certificates that renew themselves. The page says which DNS record is needed and
  waits for it. `gateway`
  *Proof:* a real server with a real name. Built and proven against a test certificate authority; the real server is missing.
- [ ] **4.4** Addresses on the page: add, remove, the state of each certificate. `page`
  *Built: add, remove, the state of each name and how long its certificate holds. A real certificate has not been seen on the
  page: that comes with the real server of 4.3.*
- [x] **4.5** Visitors see "back soon" while an update has the app stopped. It ends with the update, also a failed one. `gateway`
- [x] **4.6** A stack that brings its own proxy keeps it; the guide says how to move to the shared one. `project`

## 0.7.0: apps from an image, a Compose file, or the catalogue

The design for managed apps is in [apps.md](apps.md).

- [x] **5.1** An app that Orcargo makes: a folder with a Compose file, an env file and `orcargo.yaml`, written from what the
  panel stores. It also runs by hand with `docker compose`. `core`
  *Proof:* generated a throwaway app on macOS, copied the three files into an isolated Linux Docker
  host, and started it there using only Compose. It read a setting from the copied `.env` and exited successfully.
- [x] **5.2** A new app from an image, also from a private registry. `build`
  *Proof:* a throwaway owner session created and started an app from a public image and another
  from an authenticated registry. The registry refused an anonymous manifest request, and the
  private app's image reference was absent from the local cache before the start.
- [x] **5.3** A new app from a pasted Compose file. Orcargo names what would reach outside its own containers, and asks. `build`
  *Proof:* the terminal listed a bind mount and a published port. Declining kept the list untouched.
  Approving created the stack, and the service served the bind-mounted file on the listed port.
- [x] **5.4** Take over a stack that already runs. Its files and its data stay where they are. `store`
  *Proof:* ran `init` and `stacks add` on a running throwaway stack. Registration kept the container ID,
  its start time and mounts, both configuration files, and the data in its named volume. See [the guide](guide/stacks.md#adopt-a-running-compose-stack).
- [x] **5.5** Variables of an app. A secret one is written and never shown again; the activity keeps its name only. `page`
  *Proof:* set, replaced and removed a synthetic secret on a running throwaway app. The replacement took
  effect on the next start. The values were absent from the panel answers, logs, job files, activity and database plaintext.
- [x] **5.6** `orcargo backup`: back up now, written down, under the same lock as an update. `core`
  *Proof:* backed up data from a running throwaway stack, refused a second backup while the first
  held the lock, and verified that both a successful backup and a later failing command appeared in history.
- [x] **5.7** The catalogue: PostgreSQL, MariaDB, Valkey, Uptime Kuma and Gitea. Each comes with backup and
  restore steps. Orcargo generates the database passwords, and the web apps use their first-user setup screens. `build`
  *Proof:* installed each database, wrote a record, backed it up, updated, and wrote a second record.
  Rollback restored the first record and the earlier image. The second record was gone. Both web apps served
  their setup page and completed a backup.
- [x] **5.8** The page of an app: its versions, "go back", its variables, its addresses, its logs. `page`
  *Proof:* signed into a throwaway panel in Chrome, opened the app and saw its version, variables,
  and address. The address served the app through an isolated gateway. Opened the live container
  log and used **Go back** to start the previous image again.
- [x] **5.9** Remove a managed app after the owner confirms its name. A successful final backup is required before removing
  its containers. The app files, backups and data volumes stay on the host. `core`
  *Proof:* a wrong name and an ordinary stack order were refused. A failed backup left its container
  running. A successful removal kept the app folder, the archive and the named data volume.

## 0.8.0: your code, built

- [ ] **6.1** A build is a change like any other: its own program, a job file, a limit on memory and time. One build at a time
  on a small machine; a newer request takes the place of one that waits. `build`
  *Proof:* a build that takes all memory is stopped, and the apps that run go on.
- [ ] **6.2** Build an app from a folder you send: `orcargo create blog .`, or a zip file in the browser. What `.gitignore`
  names and `.env` files are not sent. `build`
- [ ] **6.3** Code from any Git server, with a deploy key or a token that may only read. Fetching runs in a small container,
  and the secret is never an argument of a program. `build`
  *Proof:* the token is in no job file, no log and no list of processes.
- [ ] **6.4** A new version from code goes through the safe update: build, backup, the "before" command, start, healthy. A
  version that does not become healthy never replaces the one that works. `core`
  *Proof:* the demo, with a build that fails, a migration that fails, and a version that never becomes healthy.
- [ ] **6.5** Going back to one of the last five versions takes seconds; nothing is built again. `core`
- [ ] **6.6** New commits go live by themselves: Orcargo asks the Git server every minute. This can be switched off. `build`
- [ ] **6.7** A webhook that only says "look now". It is signed, and Orcargo then asks the Git server itself. `server`
  *Proof:* a request with a wrong signature, an old one sent again, and a very large one change nothing.
- [ ] **6.8** Settings in the code: an optional file in the repository for build, start, port, health page and the "before"
  command. Secrets, limits and addresses are never read from it. `build`
- [ ] **6.9** Apps without a Dockerfile, for a few languages first. `build`
- [ ] **6.10** Connect GitHub with one click, and choose repositories from a list. `build`
- [ ] **6.11** New app, build output as it happens, and versions on the page. `page`

## 0.9.0: backup and restore, complete

- [ ] **7.1** Backups on a schedule; one that fails or is missed is an alert. `core`
- [ ] **7.2** The list of moments you can go back to, in the terminal and on the page. `core`
- [ ] **7.3** A restore drill into a spare place. `status` says how old the last proven restore is. `core`
  *Proof:* the demo restores into a second container, and a broken backup is reported.
- [ ] **7.4** `orcargo restore`, outside a rollback. It backs up first, and the person types the name of the app. `core`
  *Proof:* write a row, back up, write another, restore: the second row is gone, and the history says so.
- [ ] **7.5** An encrypted copy of the backups in S3 storage, sent by a helper container. `build`
- [ ] **7.6** A backup of the panel itself: its database, its key, the files of its apps. `store`

## 0.10.0: daily work and trouble

- [ ] **8.1** Named tasks of an app, such as clearing a cache, from the terminal and the page; also at fixed times. `core`
- [ ] **8.2** Alerts by webhook and email, beside Telegram; a message when a change ends. `core`
- [ ] **8.3** "Why?": exit code, out of memory, the last health check, the last lines, for a service that is not well. `core`
- [ ] **8.4** Logs of a longer time and of all services together, and saving them. `server`
- [ ] **8.5** Memory and processor limits for an app, and a page that shows what each app and the machine use now. `page`
- [ ] **8.6** A restart from the page ends when the service is healthy, or says that it is not. `core`
- [ ] **8.7** Protect an app with a password, or open it to some addresses only. `gateway`

## 0.11.0: reach

- [ ] **9.1** `orcargo open <server>` opens the tunnel and the panel. `server`
- [ ] **9.2** The panel under a public name: only by choice, through the gateway, on a name no app can take, with the second
  step of sign-in required for everybody. `gateway`
  *Proof:* a security review from outside before the release.
- [ ] **9.3** `orcargo login <address>`: the terminal works with a panel elsewhere. A GitHub Action that publishes. `server`
- [ ] **9.4** Several servers on one panel, each with its own Orcargo, over SSH. `server`
- [ ] **9.5** `deploy` fetches the right program for the server and checks it. `core`
- [ ] **9.6** The API is described and has a version. `project`

## 1.0.0: move, and promises

- [ ] **10.1** `orcargo move`: an app with its data to another server. The old one stays, stopped. `core`
- [ ] **10.2** Move the whole panel to another machine in one encrypted file. `store`
- [ ] **10.3** The settings file, the API and the JSON are stable, and there is a way from every 0.x version. `project`
- [ ] **10.4** An update, a failure and a rollback on a real server, written up with its numbers. `project`

## Later, not planned yet

A preview for every pull request, a temporary address without a domain, several copies of an app, moving in from another
panel, more ready-made apps, more languages for the panel.

## What we do not build

A proxy, firewall or backup format of our own; mailboxes; Kubernetes or Swarm; running apps of strangers who must not reach
each other; an AI assistant; and any command that removes data as a side effect of something else.

## Open questions for the owner

1. **Removing data:** may a person remove the volumes of an app from the panel, by typing its name, after a backup? The
   design says "never deletes a volume" today. Proposed: yes, as its own act, never as a side effect.
2. **A terminal and a file browser in the page,** as the other panels have. Proposed: named tasks first (8.1); a terminal
   later, for signed-in people only, never for keys.
3. **Apps without a Dockerfile (6.9):** use an existing builder, or write our own for a few languages? Proposed: an existing
   one, if it needs nothing on the server but Docker.
