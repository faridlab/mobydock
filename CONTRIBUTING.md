# Helping with Orcargo

Thank you for looking here. A clear problem report helps as much as code.

## Before you write code

- **A small fix** (a bug, a wrong message, a typo): open a pull request directly.
- **Something new:** open an issue first, and say what you want to do with it. The [roadmap](docs/roadmap.md) shows what is planned
  and in which order; every piece there is free to take unless its issue says someone has it.
- [docs/design.md](docs/design.md) says what the tool does and why. "Rules the updater keeps" is the part to know before you change
  how a stack is updated.

## Set up

You need [Rust](https://rustup.rs) 1.99 or newer and a C compiler (for the SQLite inside the program), and for the web page Node 22 and [pnpm](https://pnpm.io). The tests need no Docker.

```sh
git clone https://github.com/faridlab/orcargo && cd orcargo
cargo test                      # the program
cargo run -- check --file path/to/orcargo.yaml
```

Some tests add stacks in `target/`. Like every stack of the list, it and the folders above must not be writable by your group:
with `umask 002`, run `chmod go-w` on your checkout and the folders above it.

The page is in `webapp/src/orcargo/`. The built page in `webapp/page/` is in git, so `cargo install` works without Node:
run `scripts/page.sh` after a change and commit both.

## Before you open a pull request

`scripts/gate.sh` runs every check; GitHub runs the same on Linux and macOS. It also needs
[`cargo-deny`](https://github.com/EmbarkStudios/cargo-deny): `cargo install --locked cargo-deny`.

- **A fix starts with a test that fails without it.** Tests use a pretend machine (`tests/`), so they are fast and touch nothing.
- **Never show the value of a setting,** also not in an error. Something that could not be checked is "unknown", never "ok".
- **A change to updating or going back** is also tried on a real stack that may break. Say in the pull request what you tried.
- **A new dependency** needs a reason in the pull request.
- Write what a person who uses the tool will notice in `CHANGELOG.md`, under "Unreleased".
- No names, addresses or settings of real servers or companies in code, tests or issues.

[CLAUDE.md](CLAUDE.md) has the rules for the code in short, and a table that says what is where. Code written with an AI tool is
welcome under the same rules: you understand it, you tried it, and you answer questions about it.

What you send is under the [Apache 2.0 licence](LICENSE), as its section 5 says. There is nothing to sign.
