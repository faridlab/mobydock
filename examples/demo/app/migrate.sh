#!/bin/sh
# Runs the migrations this database has not seen, in order.
set -eu

sql() {
  psql -v ON_ERROR_STOP=1 -qtA "$@"
}

sql -c 'SET client_min_messages = warning' -c 'CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY)'
for file in /demo/migrations/*.sql; do
  name=$(basename "$file")
  applied=$(sql -c "SELECT count(*) FROM schema_migrations WHERE name = '$name'")
  [ "$applied" = 0 ] || continue
  echo "applying $name"
  # Not in one transaction, as many real migrations cannot be: what ran before a failure stays.
  sql -f "$file"
  sql -c "INSERT INTO schema_migrations VALUES ('$name')"
done
