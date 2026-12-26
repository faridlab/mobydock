#!/bin/sh
# Installs orcargo from a release on GitHub, after comparing its checksum. Asks for no password and changes no other file.
#   ORCARGO_VERSION   the version, such as 0.6.0 (otherwise the latest)
#   ORCARGO_FOLDER    where the program goes (otherwise /usr/local/bin when you may write there, or ~/.local/bin)
set -eu

# In a function, so a download that stops halfway runs nothing.
main() {
  case "$(uname -s)" in
    Linux) system=unknown-linux-gnu ;;
    Darwin) system=apple-darwin ;;
    *) stop "there is no program for $(uname -s); build it with cargo" ;;
  esac
  case "$(uname -m)" in
    x86_64 | amd64) processor=x86_64 ;;
    aarch64 | arm64) processor=aarch64 ;;
    *) stop "there is no program for a $(uname -m) processor; build it with cargo" ;;
  esac
  file=orcargo-$processor-$system.tar.gz
  releases=${ORCARGO_RELEASES:-https://github.com/faridlab/orcargo/releases}
  if [ -n "${ORCARGO_VERSION:-}" ]; then from=$releases/download/v${ORCARGO_VERSION#v}; else from=$releases/latest/download; fi

  if [ -n "${ORCARGO_FOLDER:-}" ]; then
    folder=$ORCARGO_FOLDER
  elif [ -d /usr/local/bin ] && [ -w /usr/local/bin ]; then
    folder=/usr/local/bin
  else
    folder=$HOME/.local/bin
  fi

  work=$(mktemp -d)
  trap 'rm -rf "$work"' EXIT
  trap 'exit 1' HUP INT TERM
  echo "Getting $from/$file"
  curl -fsSL -o "$work/$file" "$from/$file" || stop "could not get $file"
  curl -fsSL -o "$work/SHA256SUMS" "$from/SHA256SUMS" || stop "could not get the checksums"

  wanted=$(awk -v file="$file" '$2 == file { print $1 }' "$work/SHA256SUMS")
  if command -v sha256sum >/dev/null; then sum=$(sha256sum "$work/$file"); else sum=$(shasum -a 256 "$work/$file"); fi
  [ -n "$wanted" ] && [ "${sum%% *}" = "$wanted" ] || stop "the checksum of $file is wrong; nothing was installed"

  tar -xzf "$work/$file" -C "$work" orcargo
  "$work/orcargo" --version >/dev/null || stop "the program does not start here; nothing was installed"
  mkdir -p "$folder"
  # Beside its place first, so a running orcargo is never half replaced.
  cp "$work/orcargo" "$folder/.orcargo.new"
  chmod 755 "$folder/.orcargo.new"
  mv "$folder/.orcargo.new" "$folder/orcargo"
  echo "Installed $("$folder/orcargo" --version) in $folder"
  case ":$PATH:" in *":$folder:"*) ;; *) echo "Add $folder to your PATH to start it as orcargo." ;; esac
}

stop() {
  echo "install: $*" >&2
  exit 1
}

main
