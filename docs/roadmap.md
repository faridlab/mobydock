# Roadmap

- **Status:** Proposed on 2026-12-25. The owner has not decided the open questions at the end.
- Each milestone is a release that is useful alone. Each numbered piece is one pull request, with its own proof.

## The promise

For a developer or a small team that runs its own product with Docker Compose, on one server or a few, with a database that must not
be lost: **an update you do not have to be afraid of.** Mobydock checks first, makes sure of a backup, writes each step down before it
does it, and says after a failure exactly where you are and what you can choose.

Other tools are better at other things: push code and be online (Coolify, Dokploy, Gocker), updates without downtime (Kamal), every
container and volume with roles for a team (Portainer). We do not race them on the number of features. What we have must be complete.

## 0.3.0: the page acts

- [x] **1.1** Start, stop, restart, logs, check, update and rollback from the page, behind a key.
- [ ] **1.2** A change goes on when `mobydock web` stops. It runs as a program of its own with its output in a file, as `deploy`
  does already. *Proof:* stop `web` during a migration, start it again, and the page shows the change and its end.
- [ ] **1.3** Start, stop and restart are written down before they happen, and shown with the updates. *Proof:* a machine that fails
  right after the writing leaves an entry that says "interrupted".
- [ ] **1.4** An environment for each stack: `mobydock web ./shop:production ./blog:dev`.

## 0.4.0: try it in five minutes, and join in

- [ ] **2.1** CI runs `scripts/gate.sh` for every pull request, on Linux and macOS. *Proof:* a hand-made change in `webapp/page/` fails.
- [ ] **2.2** Releases built by CI as a draft, also for Mac, with checksums and a proof of where they were built.
- [ ] **2.3** `brew install`, and an install script that checks the checksum.
- [ ] **2.4** `mobydock init` writes a first `mobydock.yaml` from what it sees in the Compose file.
- [ ] **2.5** A demo stack in `examples/`: an application, PostgreSQL, a migration, backup and restore.
- [ ] **2.6** CI runs the demo with real Docker, through every failure of an update.
- [ ] **2.7** `CONTRIBUTING.md`, `SECURITY.md`, a code of conduct, forms for issues and pull requests, first tasks for newcomers.
- [ ] **2.8** Documentation pages; the README becomes short.
- [ ] **2.9** `mobydock config` checks the settings file alone, and editors get a schema for it.

## 0.5.0: it runs by itself

- [ ] **3.1** A list of the stacks of this machine: `mobydock stacks add`. A folder that moved is shown, not dropped.
- [ ] **3.2** `mobydock serve`: the page and the alerts for all of them in one process. One stack that hangs does not stop the others.
- [ ] **3.3** `mobydock service install`: it starts with the machine, with systemd or launchd. *Proof:* restart the machine.
- [ ] **3.4** Keys with a name and a role: look, operate, change. *Proof:* one test tries every address with every role.
- [ ] **3.5** The page shows the problems the alerts see, since when, and which messages wait.
- [ ] **3.6** Logs of a longer time and of all services together, and saving them.

## 0.6.0: daily work and trouble

- [ ] **4.1** Named tasks in `mobydock.yaml`, such as clearing a cache, from the terminal and the page. This is instead of a terminal
  in the browser.
- [ ] **4.2** Alerts by webhook and email, beside Telegram.
- [ ] **4.3** "Why?": exit code, out of memory, the last health check, the last lines, for a service that is not well.
- [ ] **4.4** Which settings are missing, and setting one. A value never comes back from Mobydock.
- [ ] **4.5** A message when a change ends.
- [ ] **4.6** A restart from the page ends when the service is healthy, or says that it is not.

## 0.7.0: backup and restore, complete

The commands stay the product's own; Mobydock decides when they run, and shows what there is.

- [ ] **5.1** `mobydock backup`: now, written down, under the same lock as an update.
- [ ] **5.2** Backups on a schedule; one that fails or is missed is an alert.
- [ ] **5.3** The list of moments you can go back to.
- [ ] **5.4** A restore drill into a spare place. `status` says how old the last proven restore is.
- [ ] **5.5** `mobydock restore`, outside a rollback. It backs up first, and the person types the name of the stack.

## 0.8.0: addresses

- [ ] **6.1** Routes in `mobydock.yaml`; `check` reports a name that two stacks want.
- [ ] **6.2** On a laptop: `http://shop.localhost` for every stack, through one Caddy container that Mobydock sets up.
- [ ] **6.3** On a server: public names with certificates.
- [ ] **6.4** Visitors see "back soon" during an update.
- [ ] **6.5** A GitHub Action that runs `mobydock deploy`.

## 0.9.0: reach

- [ ] **7.1** `mobydock open <server>` opens the tunnel and the page.
- [ ] **7.2** Several servers on one page, each with its own Mobydock, over SSH.
- [ ] **7.3** `deploy` fetches the right program for the server and checks it.
- [ ] **7.4** The page under a public name, with accounts and a second factor, after a security review from outside.

## 1.0.0: move, retire, and promises

- [ ] **8.1** `mobydock move`: a stack with its data to another server. The old one stays, stopped.
- [ ] **8.2** `mobydock retire`: a last backup, stop, and a list of what is left to delete by hand.
- [ ] **8.3** The settings file and the JSON are stable, and an update, a failure and a rollback on a real server are written up.

## What we do not build

Building images, a connection to Git, ready-made apps, a proxy of our own, a firewall, a backup format, a terminal or file manager in
the browser, changing `mobydock.yaml` or a Compose file from the page, graphs over time, Kubernetes, and any command that deletes a
volume.

## Open questions for the owner

1. **The promise:** safe changes for stacks people already have, or a hosting panel? This roadmap assumes the first.
2. **The proxy:** may Mobydock set up Caddy (0.8.0)? The design says "not a reverse proxy" today. Proposed: yes, and it never carries
   the traffic itself.
3. **A public address for the page (7.4):** proposed as the last piece, or never. A tunnel does the same with much less risk.
4. **The name,** before the project is promoted. See "Risks" in the [design](design.md).
5. **`webapp/`:** keep the full copy of the React base, or only what the page uses? Proposed: only what it uses, before 2.7.
