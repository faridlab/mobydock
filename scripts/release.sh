#!/usr/bin/env bash
# Builds the files of a release into dist/: for Linux, and on a Mac also for Mac. Publishes nothing. Set CARGO to run cargo
# through a wrapper. `.github/workflows/release.yml` runs it on a Mac, so a release has all four.
# It needs clang, `rustup component add llvm-tools`, and the network: it downloads the headers of musl.
set -euo pipefail
cd "$(dirname "$0")/.."
read -r -a cargo <<<"${CARGO:-cargo}"
version=$(sed -n 's/^version = "\(.*\)"$/\1/p' Cargo.toml | head -1)
[ -z "$(git status --porcelain)" ] || { echo "release: commit or remove the changes first" >&2; exit 1; }
grep -q "^## \[$version\]" CHANGELOG.md || { echo "release: CHANGELOG.md has no section for $version" >&2; exit 1; }

# The linker that comes with Rust, so a Mac can build these too.
export CARGO_TARGET_X86_64_UNKNOWN_LINUX_MUSL_LINKER=rust-lld CARGO_TARGET_AARCH64_UNKNOWN_LINUX_MUSL_LINKER=rust-lld
# Messages in the program must not show the folders of the computer that built it.
sysroot=$(rustc --print sysroot)
export RUSTFLAGS="--remap-path-prefix=$PWD=orcargo --remap-path-prefix=${CARGO_HOME:-$HOME/.cargo}=cargo --remap-path-prefix=$sysroot=rust"

# SQLite is C, built into the program. For Linux, clang compiles it against the headers of musl, of the same
# version as the musl that comes with Rust. Only the headers are taken; the download is checked first. The archive is
# made by llvm-ar, which comes with Rust too: the `ar` of a Mac leaves Linux objects out without a word.
musl=1.2.5
musl_sum=a9a118bbe84d8764da0ea0d28b3ab3fae8477fc7e4085d90102b8596fc7c75e4
command -v clang >/dev/null || { echo "release: clang is needed to build for Linux" >&2; exit 1; }
ar="$(rustc --print sysroot)/lib/rustlib/$(rustc -vV | sed -n 's/^host: //p')/bin/llvm-ar"
[ -x "$ar" ] || { echo "release: llvm-ar is missing; run: rustup component add llvm-tools" >&2; exit 1; }
work=$(mktemp -d "${TMPDIR:-/tmp}/orcargo-release.XXXXXX")
trap 'rm -rf "$work"' EXIT
# The server of musl is not always there; the checksum decides what is taken, not the address.
for from in https://musl.libc.org/releases https://sources.buildroot.net/musl "https://distfiles.alpinelinux.org/distfiles/v3.21"; do
  curl -fsSL --connect-timeout 15 --max-time 120 -o "$work/musl.tar.gz" "$from/musl-$musl.tar.gz" && break
done
echo "$musl_sum  $work/musl.tar.gz" | shasum -a 256 -c - >/dev/null
for processor in x86_64 aarch64; do
  # A tree for each: some headers are generated, and make would keep those of the first processor.
  mkdir "$work/$processor"
  tar -xzf "$work/musl.tar.gz" -C "$work/$processor"
  make -s -C "$work/$processor/musl-$musl" ARCH="$processor" prefix="$work/$processor" install-headers
  target=${processor}_unknown_linux_musl
  export "CC_$target=clang" "AR_$target=$ar" "CFLAGS_$target=-nostdlibinc -isystem $work/$processor/include"
done

# Root owns the program when root unpacks it, not a user of this computer.
if [[ $(tar --version) == *GNU* ]]; then owner=(--owner=root:0 --group=root:0); else owner=(--uid 0 --gid 0 --uname root --gname root); fi

rm -rf dist && mkdir dist
# musl makes one file that needs nothing from the system; the name says gnu, as `metaphor plugin add` looks for.
builds="x86_64-unknown-linux-musl:x86_64-unknown-linux-gnu aarch64-unknown-linux-musl:aarch64-unknown-linux-gnu"
if [ "$(uname -s)" = Darwin ]; then
  builds="$builds x86_64-apple-darwin:x86_64-apple-darwin aarch64-apple-darwin:aarch64-apple-darwin"
fi
for build in $builds; do
  target=${build%%:*}
  program=$("${cargo[@]}" build --locked --release --target "$target" --message-format json-render-diagnostics |
    sed -n 's/.*"executable":"\([^"]*\)".*/\1/p' | tail -1)
  if LC_ALL=C grep -qaF "$HOME" "$program"; then echo "release: $program shows $HOME" >&2; exit 1; fi
  COPYFILE_DISABLE=1 tar "${owner[@]}" -czf "dist/orcargo-${build##*:}.tar.gz" -C "$(dirname "$program")" orcargo
done
(cd dist && shasum -a 256 -- *.tar.gz >SHA256SUMS && cat SHA256SUMS)
if [ "$(uname -s)" = Darwin ]; then scripts/formula.sh "$version" dist/SHA256SUMS >dist/orcargo.rb; fi
awk -v start="## [$version]" 'index($0, start) == 1 { on = 1; next } /^## \[/ { on = 0 } on' CHANGELOG.md >dist/notes.md

cat <<TEXT

Built $version from $(git rev-parse --short HEAD) to look at. To release it, push its tag; GitHub builds the files again as a draft:
  git tag v$version && git push origin v$version
Publish the draft after reading it, then put orcargo.rb of the release into Formula/ of the Homebrew tap.
TEXT
