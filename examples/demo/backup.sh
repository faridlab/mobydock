#!/bin/sh
# Writes the database to a file named after the update.
set -eu
cd "$(dirname "$0")"

dump=backups/update-${ORCARGO_UPDATE:?is set by orcargo}.sql
# An update tried again after a failed migration keeps its first dump: the database may be
# half changed by now.
if [ -f "$dump" ]; then
  echo "keeping $dump"
  exit 0
fi
mkdir -p backups
# Written beside it first, so a dump that stops halfway is never taken for a whole one.
docker compose exec -T db pg_dump -U demo -d demo >"$dump.part"
mv "$dump.part" "$dump"
date +%s >backups/last-backup
echo "wrote $dump"
