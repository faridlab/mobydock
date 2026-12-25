# One program for all stacks

```sh
orcargo stacks add shop:production     # once for each stack
orcargo serve                          # keeps running
```

`serve` takes every stack of [the list](stacks.md):

- it runs the [alerts](alerts.md) of each one that has a `watch` part, in place of one `orcargo watch` for each;
- it serves the page on `127.0.0.1:7410` (`--port` takes another).

Run it as the same user as `orcargo stacks add`: each user has a list of their own. A stack you add or remove counts within seconds, and so does a change in an `orcargo.yaml`. A change of the bot or the chat in the
env file needs a restart. A stack that hangs or cannot be read does not stop the others.

**What does not work yet:**

- **Nobody can sign in to the page of `serve`.** It refuses every question, and the page asks for a key that no key opens. Accounts
  come next. To look at and change stacks now, run [`orcargo web`](browser.md) beside it, on another port.
- **It does not start with the machine by itself.** Let the system do that, as for [`watch`](alerts.md), with
  `ExecStart=/usr/local/bin/orcargo serve` and `KillMode=process`, so that a stop of the service does not stop a change that runs.

`Ctrl-C` or `SIGTERM` ends it. A stack that another `orcargo watch` watches already is left to that one.
