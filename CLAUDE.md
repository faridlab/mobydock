# Orcargo

A command that checks, shows and updates Docker Compose stacks. Read `docs/design.md` before changing what it does, `docs/panel.md` before changing who may do what, and `docs/addresses.md` before changing how a stack gets a name.

## Rules

- **This repository is public.** No product names, addresses, clients or real settings in code, tests, docs or commits.
- Only `stacks`, and `web` when it shows the list, open the store: looking at and changing a stack work without it.
- A program is started with `machine::program`, which keeps the passphrase from it.
- Never print the value of a setting. A message of another program goes through `probe::message_of`.
- `check`, `status`, `history`, `config` and `watch` change nothing in a stack. `service` changes only its own files of systemd or launchd, which hold a mark. `gateway` changes only the container, volume and network that carry its mark, and which networks its container is in. `init` only adds `orcargo.yaml`. Only `src/update.rs` and `src/act.rs` (start, stop, restart) change one, and `src/deploy.rs` sends files and starts it on a server; read "Rules the updater keeps" in
  the design first, and rehearse a change to it on a throwaway stack. `backup` runs the stack's
  backup command under the same lock and records it in the history. A managed app is made in a
  fresh private folder. Its variables change its private dotenv file under the stack lock.
  Removal takes a final backup under the lock and removes the exact containers verified for that
  app. Its files and volumes stay.
- Something that could not be checked is `Unknown`, never `Ok`.
- A secret never goes into the arguments of a program; `Machine::feed` gives it as input.
- Everything that touches the machine goes through the `Machine` trait, so tests need no Docker.
- The `--json` output is an interface: raise `format` when a field changes its meaning or goes away.
- The page is `webapp/src/orcargo/`; the rest of `webapp/` is a copy of our React base. Rust reads the built files in
  `webapp/page/`, which are committed: run `scripts/page.sh` after a change and commit both.
- `web` and `serve` listen on `127.0.0.1` only, and every answer except the page itself needs a key or a session. A new address goes into the table in `src/http/rules.rs`, and into the table of expectations in `src/accounts/tests/every.rs`. A new order from the page goes into
  `Order` in `src/job.rs`; it never takes a free command, and names only what belongs to the stack. See "The web page" in the design.
- Text of another program in an answer of the API has the type `ProgramText` (`src/text.rs`), so a viewer does not get it.
- Run `scripts/gate.sh` before merging (needs `cargo-deny`, Node and `pnpm`; `CARGO` may name a wrapper).
- A release needs `rustup component add llvm-tools` on the computer that runs `scripts/release.sh`.
- A release: raise the version in `Cargo.toml`, add its section to `CHANGELOG.md`, merge, and ask the owner. Then push the tag:
  GitHub builds a draft (`.github/workflows/release.yml`). The owner publishes it, and its `orcargo.rb` goes into the Homebrew tap.

## Where things are

For people: `README.md` (short) and `docs/guide/`. A new setting goes into the table in `docs/guide/settings.md`; a test holds it to the schema.

| File | What |
|---|---|
| `src/config.rs` | `orcargo.yaml`, and its rules |
| `schema/orcargo.schema.json` | The same for editors; a test keeps it the same as `src/config.rs` |
| `src/init.rs`, `src/review.rs` | `init` and `config` |
| `src/store/` | The data folder and its SQLite file: schema steps, the list of stacks, the key of sealed secrets; people, sign-in, links, keys and the activity |
| `src/people/` | The rules about people without files or a clock: names, passwords, roles, waiting times, authenticator codes, tokens |
| `src/secret.rs` | Sealing and opening a stored secret |
| `src/stacks.rs`, `src/trust.rs` | The list of stacks as it is shown; whether a settings file may be believed |
| `src/settings.rs` | The env file: comparing, and hiding values |
| `src/compose.rs` | Reading what Docker Compose answers |
| `src/probe.rs` | Questions both commands ask |
| `src/check.rs`, `src/status.rs` | The commands that look |
| `src/update.rs` | `install`, `update` and `rollback` |
| `src/deploy.rs` | `deploy`: the same from a laptop, over SSH |
| `src/history.rs` | What was updated, as events in a file |
| `src/version.rs` | The version in the env file |
| `src/watch.rs`, `src/telegram.rs` | `watch`: what is a problem, what was told; sending it |
| `src/http/mod.rs`, `server.rs`, `socket.rs` | The server: listening, "who is this?", how many at once, how large and how slow |
| `src/http/entry.rs`, `rules.rs`, `key.rs` | The one way in: the name, the origin, who asks, and who may call what |
| `src/http/api.rs`, `assets.rs` | The routes under `/api/v1/`; the files of the page |
| `src/panel.rs` | What the page asks and orders |
| `src/addresses.rs` | The names of stacks as the page asks for them; `src/gateway/` decides and applies |
| `src/accounts/`, `tests/accounts.rs` | The accounts of `serve`: who asks, the addresses about people, activity. `docs/api.md` shows its shapes, held by a test |
| `src/serve.rs` | `serve`: reading the list again, and one thread that watches each stack |
| `src/gateway/` | Names for stacks. `plan.rs` and `caddy.rs` decide and touch nothing; `docker.rs`, `mod.rs` (one `apply`), `commands.rs`, `follow.rs` (in `serve`), `status.rs`, `way.rs` (leaving a network before an `up`), `leads.rs` (whether a public name leads here) |
| `src/gateway_command.rs`, `src/store/gateway.rs` | `gateway`: its command line; the added addresses and who holds each name |
| `src/inherited.rs` | The socket that the system hands `serve` |
| `src/service/`, `src/service_command.rs` | `service`: the files of systemd and launchd, and its command line |
| `src/asker.rs`, `src/text.rs` | Who asks, and their role; text of programs that a viewer does not get |
| `src/job.rs` | A change from the page: its own program, and the file it writes |
| `src/act.rs`, `src/lock.rs` | Start, stop, restart; one change at a time |
| `tests/reports.rs`, `tests/updates.rs`, `tests/watching.rs`, `tests/deploying.rs`, `tests/panel.rs`, `tests/starting.rs`, `tests/settings_file.rs`, `tests/http.rs`, `tests/serve.rs`, `tests/service.rs`, `tests/inherited.rs`, `tests/gateway.rs` | The commands against a pretend machine |
| `tests/stacks.rs`, `tests/without_store.rs` | The program itself on real folders: the list, and updating without the data folder |

<!-- rust-rules:start (one identical copy in every Rust repo; full text: metaphora docs/handbook/rust-rules.md) -->
## Rust rules (NS01 to NS12)

Every Rust change in this repo follows the twelve Rust rules. The full text, with the reason and
the check for each rule, is the metaphora handbook page
[`docs/handbook/rust-rules.md`](https://github.com/faridlab/metaphora/blob/main/docs/handbook/rust-rules.md).
Cite the code (for example `NS04`) in reviews and commits.

- **NS01 Types carry the meaning:** newtypes and enums for ids, money and states; parse input once, at the boundary.
- **NS02 Never panic on input:** no `unwrap`, `expect`, indexing or unchecked arithmetic on request, file, env, row or message data; return a typed error.
- **NS03 Errors are typed, never swallowed:** `thiserror` in libraries, `anyhow` only in binaries; no `let _ =`, `.ok()` or `unwrap_or_default()` that hides a failure.
- **NS04 Ownership is designed, not appeased:** never add `clone`, `to_vec`, `to_owned`, `Rc`/`Arc`, `RefCell`/`Cell`, `Box`, indices, a split, a lifetime or `unsafe` only to make it compile. `Arc` for state shared across tasks is design, not appeasement.
- **NS05 Unsafe stays in one place:** `#![forbid(unsafe_code)]` by default; any exception lives in one module with `// SAFETY:` on every block.
- **NS06 Pure core, effects at the edge:** domain logic does no database, network, clock or env access; the edge passes those in.
- **NS07 Structure:** one concept per module, private or `pub(crate)` by default, dependencies point inward, generated code and hand code (`*.ext.rs`) kept apart.
- **NS08 Comments and naming:** domain names, comments say why, every public item documented, no session jargon.
- **NS09 Reuse before writing:** search std, current dependencies and the framework first; promote shared code upstream, never copy it.
- **NS10 Dependencies:** each new crate justified, unused default features off, `cargo deny` clean.
- **NS11 Proof, tests, speed:** a fix starts with a test that fails on the old code; a speed claim comes with a measurement.
- **NS12 The CI gate:** `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings -W clippy::pedantic`, `cargo test` and `cargo deny check` all pass; every `#[allow]` says why. Adopted repo by repo: until this repo runs it, reviewers enforce it by hand.
<!-- rust-rules:end -->
