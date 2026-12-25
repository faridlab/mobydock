#!/usr/bin/env bash
# Every check a change must pass. Set CARGO to run cargo through a wrapper.
set -euo pipefail
cd "$(dirname "$0")/.."
scripts/page.sh
read -r -a cargo <<<"${CARGO:-cargo}"
"${cargo[@]}" fmt --check
"${cargo[@]}" clippy --all-targets -- -D warnings
"${cargo[@]}" test
"${cargo[@]}" deny check
