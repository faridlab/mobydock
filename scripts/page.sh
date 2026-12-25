#!/usr/bin/env bash
# Checks the web page and builds it into webapp/page/. Fails when the built files in git are not the ones of this source.
set -euo pipefail
cd "$(dirname "$0")/../webapp"
pnpm install --frozen-lockfile --silent
pnpm exec biome check --diagnostic-level=error .
pnpm exec vitest run src/mobydock
pnpm build:page
if [ -n "$(git status --porcelain -- page)" ]; then
  echo "page: webapp/page/ changed; look at it, then commit it with the source" >&2
  exit 1
fi
