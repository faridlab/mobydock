# Changelog

What changed for people who use Mobydock. Versions follow [semantic versioning](https://semver.org); before 1.0, a minor version may
break something, and says so here.

## [Unreleased]

## [0.2.0] - 2026-12-25

- `web`: the same as `status`, as a page in a browser, on phone and desktop. It listens on this machine only and changes nothing.
- An update that finds nothing here now says first that the project name may have changed, before it names the first start.

## [0.1.0] - 2026-12-25

The first release, for Linux on x86-64 and ARM. Each file is one program that needs nothing else from the system; it calls
`docker compose` and `curl`, and `deploy` also calls `git` and `ssh` on your computer.

- `check`: is this machine ready for the stack? `status` and `history`: how is it now, and which version ran when?
- `update` and `rollback`: back up, migrate, start, and wait until healthy. A failure before the migration starts the old version again.
- `install`: the first start on a new server.
- `deploy`: from your computer, send the files of a version over SSH and update or install there. The work goes on when the connection breaks.
- `watch`: tell a Telegram chat when something goes wrong, and when it is good again.
