#!/bin/sh
# Puts the database back as it was before the update.
set -eu
cd "$(dirname "$0")"

dump=backups/update-${ORCARGO_UPDATE:?is set by orcargo}.sql
[ -s "$dump" ] || { echo "there is no $dump" >&2; exit 1; }
# A new, empty database, so nothing the newer version added stays behind.
docker compose exec -T db dropdb -U demo --force demo
docker compose exec -T db createdb -U demo demo
docker compose exec -T db psql -U demo -d demo -v ON_ERROR_STOP=1 -q <"$dump" >/dev/null
echo "restored $dump"
