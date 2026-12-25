# One program for all stacks

```sh
orcargo stacks add shop:production     # once for each stack
orcargo serve                          # keeps running
```

`serve` takes every stack of [the list](stacks.md):

- it runs the [alerts](alerts.md) of each one that has a `watch` part, in place of one `orcargo watch` for each;
- it serves the page on `127.0.0.1:7410` (`--port` takes another), for [people with an account](people.md).

Run it as the same user as `orcargo stacks add`: each user has a list of their own. A stack you add or remove counts within seconds, and so does a change in an `orcargo.yaml`. A change of the bot or the chat in the
env file needs a restart. A stack that hangs or cannot be read does not stop the others.

**What does not work yet:** the page itself has no sign-in, accounts or people's list. Until it has, accounts and
[keys for programs](people.md) work through the API, and [`orcargo web`](browser.md) beside it, on another port, is the page for
one person.

`Ctrl-C` or `SIGTERM` ends it. A stack that another `orcargo watch` watches already is left to that one.

## Start it with the machine

```sh
orcargo service install   # shows the files it will write, and asks
orcargo setup-link        # the first time: the link that makes the owner's account
orcargo service status    # installed? running? which version, which port, where is the log
orcargo service remove    # takes away what install made
```

`install` takes `--port`, `--yes` (do not ask) and `--print` (only show the files, change nothing). Run it again after a change
of port: it replaces the files and starts anew. When nothing changed, it does nothing. It never writes over a file that it did
not make, and `remove` removes only its own. The data folder, with the list of stacks, always stays.

| Where | What `install` makes | The log |
|---|---|---|
| Linux, as root | `orcargo.socket` and `orcargo.service` in `/etc/systemd/system` | `journalctl -u orcargo` |
| Linux, as another user | The same two in `~/.config/systemd/user` | `journalctl --user -u orcargo` |
| macOS | A `LaunchAgent` in `~/Library/LaunchAgents` | `~/Library/Logs/orcargo.log` |

**Only the one who runs the service, or root, may be able to replace what it runs.** `install` refuses a program that somebody
else could change: the file, every folder above it, and where its links lead must belong to that user or root, and neither the
group nor others may write them. For the system service all of it must be root's: a program of your own user, such as one from
Homebrew on Linux, is copied first, `sudo install -m 755 "$(command -v orcargo)" /usr/local/bin/orcargo`. The same holds for a
`docker` in an unusual folder, and for `ORCARGO_DATA`. On a Mac the group of the administrators (`admin`) may write too, as
Homebrew leaves its folders so, and each administrator can use `sudo` anyway. `--print` shows the warning, and `status` tells
when it became so later; such a program is then not started to ask for its version. Access lists beside the rights are not read.

**Nobody sees the terminal of a service,** so make the first account with `orcargo setup-link`, as the same user as the service:
`sudo orcargo setup-link` for the system service. When you installed with `ORCARGO_DATA` or `--port`, give them here too.

**Install as the user whose stacks it shows.** Each user has a list of their own: with `sudo` it is root's.

- **With systemd, the system holds the port,** also while the panel restarts, so no other program can take it and receive what
  your browser sends. A panel that crashed is started again after five seconds, without end: systemd closes the port of a
  service that it gives up on. To stop it, stop both: `systemctl stop orcargo.socket orcargo.service`; with only the service
  stopped, the next request starts it again.
- **A change that runs is not stopped** with the panel. A restart of the machine does stop it.
- **A user's service** runs only while that user is signed in, and everything it started ends at sign-out. To start it with the
  machine and keep it, run `loginctl enable-linger` yourself. It lets all your services run without you, so Orcargo never does it.
  The user must be able to use Docker without `sudo`.
- **On a Mac** it starts when you sign in, not before, and launchd does not hold the port for the panel: while the panel is down,
  another program on the Mac could take it.
- **`PATH`.** A service starts with a short one. `install` looks where your `docker` is and writes a `PATH` with that folder and
  the usual system folders. A step in an `orcargo.yaml` that needs a program from another folder must name it in full.
  `ORCARGO_DATA`, `DOCKER_HOST` and `DOCKER_CONTEXT` are written into the file too, when they are set as you install.
- **After an upgrade of Orcargo,** start the new one: `systemctl restart orcargo` (the port stays held), or on a Mac
  `launchctl kickstart -k gui/$(id -u)/io.github.faridlab.orcargo`. With Homebrew the file names the link in `bin`, which an
  upgrade keeps.

### The passphrase of stored secrets

`install` never writes `ORCARGO_SECRET` into a file it makes. When you use one, give it to the system service yourself:
`systemctl edit orcargo.service`, and add

```ini
[Service]
EnvironmentFile=/etc/orcargo/secret.env
```

with `ORCARGO_SECRET=...` in that file, which belongs to root with rights `600`. Your addition stays through a new install and a
`remove`. systemd's `LoadCredential` does not work, as Orcargo reads the passphrase from the variable only. On a Mac there is no
safe way to give it to the `LaunchAgent`.
