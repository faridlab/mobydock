#!/usr/bin/env bash
# Installs the program of dist/ with its Homebrew formula and removes it again. For a computer made for tests: it uses Homebrew there.
set -euo pipefail
cd "$(dirname "$0")/.."
export HOMEBREW_NO_AUTO_UPDATE=1
brew tap-new --no-git orcargo/try >/dev/null
formula=$(brew --repository)/Library/Taps/orcargo/homebrew-try/Formula/orcargo.rb
mkdir -p "${formula%/*}"
# The files are not published yet, so it takes the ones beside it.
sed "s#https://github.com/faridlab/orcargo/releases/download/v[^/]*#file://$PWD/dist#" dist/orcargo.rb >"$formula"
brew install orcargo/try/orcargo
brew test orcargo/try/orcargo
brew uninstall orcargo
brew untap orcargo/try
