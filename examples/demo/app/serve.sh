#!/bin/sh
# Answers one web request: `nc` starts this for every connection.
read -r _method path _protocol
# The rest of the request is not needed, but must be read.
while read -r line && [ "$line" != "$(printf '\r')" ]; do :; done

answer() {
  printf 'HTTP/1.1 %s\r\nContent-Type: text/plain; charset=utf-8\r\nConnection: close\r\n\r\n%s\n' "$1" "$2"
}

case $path in
  /health)
    # Healthy means: the database answers, and has the table and column this program reads.
    if psql -qtAc 'SELECT body FROM notes LIMIT 1' >/dev/null 2>&1; then
      answer '200 OK' ok
    else
      answer '503 Service Unavailable' 'the database is not ready'
    fi
    ;;
  /version) answer '200 OK' "$APP_VERSION" ;;
  /)
    if notes=$(psql -qtAc 'SELECT body FROM notes ORDER BY id' 2>/dev/null); then
      answer '200 OK' "$(printf 'Notes, version %s\n\n%s' "$APP_VERSION" "$notes")"
    else
      answer '503 Service Unavailable' 'the database is not ready'
    fi
    ;;
  *) answer '404 Not Found' 'no such page' ;;
esac
