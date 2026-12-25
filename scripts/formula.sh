#!/usr/bin/env bash
# Prints the Homebrew formula of a release: formula.sh <version> <SHA256SUMS>
set -euo pipefail
version=$1 sums=$2
part() {
  local file=orcargo-$1.tar.gz sum
  sum=$(awk -v file="$file" '$2 == file { print $1 }' "$sums")
  [ -n "$sum" ] || { echo "formula: $sums does not name $file" >&2; exit 1; }
  printf '      url "https://github.com/faridlab/orcargo/releases/download/v%s/%s"\n      sha256 "%s"' "$version" "$file" "$sum"
}
mac_arm=$(part aarch64-apple-darwin) mac_intel=$(part x86_64-apple-darwin)
linux_arm=$(part aarch64-unknown-linux-gnu) linux_intel=$(part x86_64-unknown-linux-gnu)
cat <<RUBY
class Orcargo < Formula
  desc "Checks, runs and safely updates Docker Compose stacks"
  homepage "https://github.com/faridlab/orcargo"
  version "$version"
  license "Apache-2.0"

  on_macos do
    on_arm do
$mac_arm
    end
    on_intel do
$mac_intel
    end
  end

  on_linux do
    on_arm do
$linux_arm
    end
    on_intel do
$linux_intel
    end
  end

  def install
    bin.install "orcargo"
  end

  test do
    assert_match version.to_s, shell_output("#{bin}/orcargo --version")
  end
end
RUBY
