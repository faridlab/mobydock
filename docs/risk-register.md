# Risk register

Changes that touch money, access, data or a contract others use, until the weekly full run proved them. The run clears its lines.

| Date | What changed | What proves it |
|---|---|---|
| 2026-12-25 | `web` can change a stack, behind an access key | `cargo test` (`web`, `tests/panel.rs`), and a browser walk on a throwaway stack: update, a failure before and in the migration, both ways back |
| 2026-12-25 | A change from the page is a program of its own, and its file says how it ended | `cargo test` (`job`, `tests/panel.rs`), and a walk that kills `web` before the answer and in the migration, and then the change itself |
| 2026-12-25 | A data folder with one SQLite file, sealed secrets (nothing stores one yet), and the list of stacks, which refuses a settings file that others can change | `cargo test` (`store`, `secret`, `trust`, `tests/stacks.rs`, `tests/without_store.rs`), `scripts/release.sh`, and the Linux programs adding and listing a stack in Alpine and Debian on both processors |
| 2026-12-25 | `web` has a new server (`axum`, `/api/v1/`): the key, the refused names and origins, the request limits, and who may call which address | `cargo test` (`http`, `tests/http.rs` over a real connection, `tests/panel.rs`), and a browser walk on a throwaway stack |
| 2026-12-25 | `serve`: the page and the alerts for every stack of the list; who asks is one question that `serve` answers with nobody; a viewer gets no text of programs; every change says who asked; `web` has a new key at every start; the API names a stack by its number and has `problems` | `cargo test` (`tests/serve.rs`, `tests/panel.rs`, `tests/http.rs`, `tests/stacks.rs`, `http`), and a walk on throwaway stacks: alerts seen, and `serve` killed during a change |
| 2026-12-25 | Accounts, without the server yet: people, roles, sign-in, sessions, links, keys for programs and their activity (auth) | `cargo test` (`people`, `store`, among them `store::rules_tests`, and `tests/stacks.rs`); the addresses and the pages need their own proof when they exist |
| 2026-12-25 | `service`: writes and removes units as root; `serve` takes a socket from the system, and every program starts without what tells of it | `cargo test` (`tests/service.rs`, `tests/inherited.rs`), and a walk with systemd 252 in a container: install, a killed panel while the port stays held, a restart of the container, a stop during a running program, remove. Not proven: a real machine, and launchd loading the agent |
| 2026-12-25 | `service install` and `status` refuse a program, `docker` or data folder that others can replace | `cargo test` (`tests/service.rs`, `trust`), and `--print` on a Mac with a real group-writable folder. Not proven: another owner on a real file system |
