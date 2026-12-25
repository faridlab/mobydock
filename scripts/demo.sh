#!/usr/bin/env bash
# Takes the demo stack of examples/demo through a first start, updates that work and fail, and every
# way back, with a real Docker, and checks the result of each step.
#
#   scripts/demo.sh
#
# ORCARGO     the program to try; built from this repository when not set
# CARGO       the cargo to build it with, or a wrapper
# DEMO_PORT   the port on 127.0.0.1, 18738 by default, so a demo you run by hand is not in the way
#
# Everything has a Compose project name of its own and runs in a temporary copy. At the end, also after
# a failure, its containers, volumes, networks and built images are removed. The PostgreSQL image and
# the build cache of Docker stay.
set -euo pipefail

root=$(cd "$(dirname "$0")/.." && pwd)
port=${DEMO_PORT:-18738}
project=orcargo-demo-test-$$-$(date +%s)
work=
step="getting ready"

say() {
  step=$*
  printf '\n==> %s\n' "$step"
}

fail() {
  printf '\ndemo: FAILED in "%s": %s\n' "$step" "$*" >&2
  exit 1
}

# What is left of this run in Docker.
left_over() {
  local filter=label=com.docker.compose.project=$project
  docker ps -aq --filter "$filter" &&
    docker volume ls -q --filter "$filter" &&
    docker network ls -q --filter "$filter" &&
    docker image ls -q --filter "label=orcargo.demo=$project"
}

cleanup() {
  local status=$? images left
  trap - EXIT
  trap '' INT TERM HUP
  if [ -n "$work" ]; then
    if [ -f "$work/stack/.env" ]; then
      printf '\n==> removing what this run made\n'
      (cd "$work/stack" && docker compose down --volumes --remove-orphans --timeout 5) || status=1
      images=$(docker image ls --filter "label=orcargo.demo=$project" --format '{{.Repository}}:{{.Tag}}') || status=1
      # shellcheck disable=SC2086 # one word for each image
      [ -z "$images" ] || docker image rm $images >/dev/null || status=1
      left=$(left_over) || status=1
      if [ -n "$left" ]; then
        printf 'demo: FAILED: not removed, of project %s:\n%s\n' "$project" "$left" >&2
        status=1
      fi
    fi
    rm -rf "$work"
  fi
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM HUP

# Runs orcargo, shows what it says, and requires this exit code. Nobody answers its questions.
orcargo() {
  local want=$1 got
  shift
  printf '$ orcargo %s\n' "$*"
  set +e
  "$program" "$@" </dev/null 2>&1 | tee "$work/output"
  got=${PIPESTATUS[0]}
  set -e
  [ "$got" = "$want" ] || fail "orcargo $* ended with exit code $got, not $want"
}

said() {
  grep -qF -- "$1" "$work/output" || fail "the output does not say: $1"
}

expect() {
  [ "$3" = "$2" ] || fail "$1: expected '$2', found '$3'"
  printf 'ok  %s: %s\n' "$1" "$(printf '%s' "$2" | tr '\n' ',')"
}

sql() {
  docker compose exec -T db psql -U demo -d demo -v ON_ERROR_STOP=1 -qtAc "$1"
}

note() {
  sql "INSERT INTO notes (body) VALUES ('$1')"
}

notes() {
  sql 'SELECT body FROM notes ORDER BY id'
}

columns() {
  sql "SELECT count(*) FROM information_schema.columns WHERE table_name = 'notes' AND column_name = '$1'"
}

migrations() {
  sql 'SELECT name FROM schema_migrations ORDER BY name'
}

page() {
  curl --silent --fail --noproxy '*' --max-time 5 "http://127.0.0.1:$port$1"
}

running_app() {
  docker compose ps --quiet --status running app | wc -l | tr -d ' '
}

version_setting() {
  sed -n 's/^APP_VERSION=//p' .env
}

if [ -n "${ORCARGO:-}" ]; then
  program=$(command -v "$ORCARGO") || fail "ORCARGO=$ORCARGO is not a program"
  case $program in
    /*) ;;
    *) program=$PWD/$program ;;
  esac
else
  say "building orcargo"
  read -r -a cargo <<<"${CARGO:-cargo}"
  messages=$(cd "$root" && "${cargo[@]}" build --message-format=json-render-diagnostics) || fail "the build failed"
  program=$(printf '%s\n' "$messages" | sed -n 's/.*"executable":"\([^"]*\/orcargo\)".*/\1/p' | tail -n 1)
  [ -x "$program" ] || fail "cargo did not say where the program is"
fi

# Settings of the shell would win over those of the demo.
unset APP_VERSION DB_PASSWORD COMPOSE_FILE COMPOSE_PROFILES COMPOSE_ENV_FILES
export COMPOSE_PROJECT_NAME=$project DEMO_IMAGE=$project

work=$(mktemp -d "${TMPDIR:-/tmp}/orcargo-demo.XXXXXX")
mkdir "$work/stack"
# Named one by one: a .env, dumps and history of a demo run by hand stay behind.
for name in app backup.sh compose.yaml env.example orcargo.yaml restore.sh; do
  cp -R "$root/examples/demo/$name" "$work/stack/"
done
cd "$work/stack"
sed "s/18737/$port/g" compose.yaml >edited && cat edited >compose.yaml
# Long enough for a slow computer, and short enough to wait for a version that never gets healthy.
sed -e "s/18737/$port/g" -e "s/wait: 1m/wait: 25s/" orcargo.yaml >edited && cat edited >orcargo.yaml
rm edited
cp env.example .env
printf 'project %s, port %s, program %s\n' "$project" "$port" "$program"

say "the first start"
orcargo 0 install 1.0.0 --yes
expect "version served" 1.0.0 "$(page /version)"
expect "health" ok "$(page /health)"
note first

say "a good update"
orcargo 0 update 1.1.0 --yes
expect "version served" 1.1.0 "$(page /version)"
expect "the new column" 1 "$(columns author)"
expect "notes kept" first "$(notes)"

say "going back and keeping the database"
note second
orcargo 0 rollback --database keep --yes
expect "version served" 1.0.0 "$(page /version)"
expect "the newer column stays" 1 "$(columns author)"
expect "every note stays" $'first\nsecond' "$(notes)"

say "forward again"
orcargo 0 update 1.1.0 --yes
expect "version served" 1.1.0 "$(page /version)"
note third
before=$'first\nsecond\nthird'
applied=$'001-notes.sql\n002-author.sql'

say "a version that never becomes healthy"
orcargo 1 update 1.1.1 --yes
expect "the migration ran" 1 "$(columns words)"
expect "no health" 503 "$(curl --silent --noproxy '*' --max-time 5 -o /dev/null -w '%{http_code}' "http://127.0.0.1:$port/health" || true)"
orcargo 1 status
orcargo 0 rollback --database restore --yes
expect "version served" 1.1.0 "$(page /version)"
expect "health" ok "$(page /health)"
expect "the column is back" 1 "$(columns body)"
expect "every note is back" "$before" "$(notes)"

say "ready for a broken migration"
expect "notes before the broken update" "$before" "$(notes)"

say "an update whose migration fails"
orcargo 1 update 1.2.0 --yes
said "The database may have changed, so Orcargo does not go back by itself."
expect "the broken column is there" 1 "$(columns tags)"
expect "notes are lost" 0 "$(sql 'SELECT count(*) FROM notes')"
expect "the application is kept stopped" 0 "$(running_app)"
orcargo 1 status
said "update from 1.1.0 to 1.2.0 failed"

say "nothing about the database is decided without a person"
orcargo 1 rollback --yes
said "orcargo rollback --database restore"
orcargo 2 rollback --database restore
said "will be LOST"
expect "the database is untouched" 1 "$(columns tags)"

say "going back and restoring the database"
orcargo 0 rollback --database restore --yes
expect "version served" 1.1.0 "$(page /version)"
expect "the broken column is gone" 0 "$(columns tags)"
expect "every note is back" "$before" "$(notes)"
expect "migrations" "$applied" "$(migrations)"

say "a failure before the migration: the backup cannot be made"
mv backups backups.kept
: >backups
orcargo 1 update 1.2.0 --yes
said "\`./backup.sh\` failed"
said "The database was not changed. Version 1.1.0 runs again."
expect "version served" 1.1.0 "$(page /version)"
expect "version in .env" 1.1.0 "$(version_setting)"
expect "the migration did not run" 0 "$(columns tags)"
expect "notes untouched" "$before" "$(notes)"
rm backups
mv backups.kept backups

say "the end state"
orcargo 0 status
orcargo 0 history
said "1.1.0 runs again"

printf '\ndemo: every step ended as expected, in %s seconds.\n' "$SECONDS"
