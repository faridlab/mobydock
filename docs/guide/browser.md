# In a browser

![The page of a stack: its services, the machine, and the buttons to update, stop and restart](../images/page.png)


```sh
orcargo web --open                                     # the stack in this folder
orcargo web shop blog --env dev --open                 # several stacks on one page
orcargo web shop:production blog:dev --open            # each with its own environment
```

Without folders, in a place with no `orcargo.yaml`, the page shows [the list of stacks](stacks.md).

One page for daily work with your stacks, on phone and desktop. [`orcargo serve`](serve.md) shows the same for a stack, to
people who sign in, and only what their role may do; the key below is for `web`.

| On the page | What it does |
|---|---|
| Start, Stop, Restart | One service, or start or stop the whole stack |
| Log | The last 500 lines of a service, followed while the window is open; show only the lines with some words |
| `:8080` | Opens the port a service has on this machine |
| Check | The same as `orcargo check` |
| Update, Go back | The same as `orcargo update` and `rollback`: every line they print, and their questions, in the page. Of a very long output it shows the newest part and says where all of it is |
| Activity | Which version ran when and how each update ended, also from a terminal, and what was ordered from the page: who did it, how it ended and what it showed. The newest 50 changes of version, and older ones when asked |

It asks before it stops, updates or goes back. While an update is unfinished it starts nothing by hand: the database may be
halfway. One change at a time runs on a stack, whether it comes from the page or a terminal.

**The key.** The page wants a key, because a change here is a change on the machine. Orcargo makes a new one at every start and
keeps it in `~/.config/orcargo/web.key`, readable by you only. `--open` opens the browser with it; without `--open` the terminal
shows a link that holds it. The browser remembers it until Orcargo stops; after a new start, open the new link. Everyone who has
the key can do everything in the table and read the logs. To end a key, stop `orcargo web`.

It answers on `127.0.0.1` only. To use it on a server from your computer, open an SSH tunnel, and then the link that
Orcargo shows on the server:

```sh
ssh -L 127.0.0.1:7410:127.0.0.1:7410 shop-production
```

- **A change does not need the page.** It goes on when you close the browser, stop `orcargo web` or lose the SSH connection. Open the
  page again and it shows the change, its questions too. A restart of the machine does stop it; the page then says "interrupted".
- **A question without an answer for ten minutes counts as no.**
- **Do not put it behind your reverse proxy.** It answers to no other name than `127.0.0.1`, not even `localhost`, so that
  another website or program cannot get between you and the page.
- **Logs can hold data of your customers.** Only the values of the env file are hidden in them.
- **On a machine that others use too,** someone else could answer on that port while Orcargo does not run, and the browser would
  show them its key. That key opens nothing after the next start.
- **When Orcargo stops, the page says so,** marks what it still shows as old, and offers no buttons on it.
- `--port` takes another port. A change in `orcargo.yaml` or in the list needs a restart.
