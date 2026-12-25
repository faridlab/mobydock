#!/usr/bin/env bash
# Builds the files of a release for Linux into dist/. Publishes nothing. Set CARGO to run cargo through a wrapper.
set -euo pipefail
cd "$(dirname "$0")/.."
read -r -a cargo <<<"${CARGO:-cargo}"
version=$(sed -n 's/^version = "\(.*\)"$/\1/p' Cargo.toml | head -1)
[ -z "$(git status --porcelain)" ] || { echo "release: commit or remove the changes first" >&2; exit 1; }
grep -q "^## \[$version\]" CHANGELOG.md || { echo "release: CHANGELOG.md has no section for $version" >&2; exit 1; }

# The linker that comes with Rust, so a Mac can build these too.
export CARGO_TARGET_X86_64_UNKNOWN_LINUX_MUSL_LINKER=rust-lld CARGO_TARGET_AARCH64_UNKNOWN_LINUX_MUSL_LINKER=rust-lld
# Messages in the program must not show the folders of the computer that built it.
export RUSTFLAGS="--remap-path-prefix=$PWD=mobydock --remap-path-prefix=${CARGO_HOME:-$HOME/.cargo}=cargo --remap-path-prefix=$(rustc --print sysroot)=rust"

# Root owns the program when root unpacks it, not a user of this computer.
if tar --version | grep -q GNU; then owner=(--owner=root:0 --group=root:0); else owner=(--uid 0 --gid 0 --uname root --gname root); fi

rm -rf dist && mkdir dist
for arch in x86_64 aarch64; do
  # musl makes one file that needs nothing from the system; the name is the one `metaphor plugin add` looks for.
  target=$arch-unknown-linux-musl
  program=$("${cargo[@]}" build --locked --release --target "$target" --message-format json-render-diagnostics |
    sed -n 's/.*"executable":"\([^"]*\)".*/\1/p' | tail -1)
  if LC_ALL=C grep -qaF "$HOME" "$program"; then echo "release: $program shows $HOME" >&2; exit 1; fi
  COPYFILE_DISABLE=1 tar "${owner[@]}" -czf "dist/mobydock-$arch-unknown-linux-gnu.tar.gz" -C "$(dirname "$program")" mobydock
done
(cd dist && shasum -a 256 -- *.tar.gz >SHA256SUMS && cat SHA256SUMS)
awk -v start="## [$version]" 'index($0, start) == 1 { on = 1; next } /^## \[/ { on = 0 } on' CHANGELOG.md >dist/notes.md

cat <<TEXT

Built $version from $(git rev-parse --short HEAD). To publish, after this commit is on GitHub:
  gh release create v$version --target $(git rev-parse HEAD) --title v$version --notes-file dist/notes.md dist/*.tar.gz dist/SHA256SUMS
TEXT
