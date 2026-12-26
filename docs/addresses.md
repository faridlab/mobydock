# Addresses: names for stacks

- **Status:** the plan for 0.6.0. The [roadmap](roadmap.md) says which pieces are done.
- The tests named here are the proof. When code and this page differ, one of them is wrong: do not just change the page.

## What a person gets

| | On a laptop | On a server |
|---|---|---|
| Name | `http://shop.localhost` | `https://shop.example.com` |
| Set up once | `orcargo gateway install` | `orcargo gateway install --public` |
| Who can reach it | Only this machine | Everybody |
| Certificate | None is needed | Made and renewed by itself |

One Caddy container for the machine, named `orcargo-gateway`, takes the visitors and passes them on. **Orcargo writes its
configuration and never carries traffic itself:** when Orcargo is stopped or removed, the names go on working until a container is
made again, because that gives it a new address inside Docker.

## Where an address comes from

```yaml
environments:
  production:
    compose_file: compose.yaml
    routes:
      - name: shop.example.com
        service: web        # a service of the Compose file
        port: 8080          # the port inside the container; it need not be published
```

- **From the settings file,** for a stack that brings its own names. The page shows them and cannot change them.
- **From the page or `orcargo gateway add`,** kept in the database of the data folder. Orcargo never edits an `orcargo.yaml`.
- Only stacks of the list of `orcargo stacks` get an address.
- **One name belongs to one stack.** Who has it keeps it: a second stack that asks for the same name does not get it, and is told
  who has it. The holder is kept in the database by the number of the stack. A name that becomes free goes to a waiting stack only when
  a person says so, with `gateway give <name> <stack>`. A settings file that cannot be read or trusted gives nothing up. A stack
  that is taken off the list and added again asks again. *Proof:* two stacks that want one name, added in both orders, with a restart in
  between, and a holder whose file is broken, loses the name, or is removed.
- **Names** are up to 253 characters of `a-z 0-9 - .`; capital letters count as small ones. A part has 1 to 63 characters and no hyphen
  at either end, and the last part is not a number. Other letters are written as `xn--`, and shown decoded beside it, so that a
  look-alike is noticed. No `*`, not `localhost` itself, and not `orcargo.localhost`, which is kept for later. A name also works
  with a dot at its end, as browsers may send it.
- A name that ends in `.localhost` is for this machine and has no certificate. Every other name is public and needs `--public`.
- **A public gateway serves no `.localhost` names,** and says so: a visitor can write any name in a request, so on a public port they
  would not be local.
- At most 20 names for a stack and 100 for the machine.

## How the gateway reaches a stack

**The gateway joins the network of the stack.** Nothing in the files of the stack changes, and no port is published. Tried with
Docker 27, Compose 5 and Caddy 2.11 on 2026-12-26; what follows comes from that.

- **The configuration holds the address of a container inside the network of its own stack, never a name.** Docker answers for a name
  across all networks the gateway is in, and any container can give itself the name of another. With names, a stack got the visitors
  of another one whose container was stopped, and a container named `host.docker.internal` led to programs of the host.
  - The address is read from Docker together with the id of the container. It must lie inside the subnet of a network of that stack;
    anything else is refused. A container belongs to a stack by the labels of Compose for the project **and** its folder, so a second
    project of the same name is refused.
  - `serve` follows the events of Docker and loads the new address when a container is made again. Without `serve`, visitors see the
    page below until `gateway apply`.
  - *Proof:* a container in one stack that takes the names of another, also while that one is stopped, never gets its visitors.
- **Stacks cannot reach each other through the gateway.** It has a network of its own with a fixed address, where the visitors come
  in, and listens on that address only. Passing on packets is off in its container. A container that may change its routes can
  still send a request to that address through a network it shares with the gateway, so a gateway for this machine ends every
  request that does not come from the first address of its own network, which is where a published port leads in from. On a public
  gateway there is no such rule: its names are open to everybody anyway. *Proof:* a container of one stack asks the
  gateway for the name of another, on every address the gateway has, and gets no answer. Docker Desktop and the like let a
  container reach what listens on the loopback address of the computer (`host.docker.internal`), the gateway's port included: on
  such a computer the stacks are not kept apart from each other in this way.
- A service with several containers gets the visitors spread over them. One on the network of the host cannot have an address, and
  `gateway status` says so.
- A network that several stacks share is left only when no address needs it any more.
- **A joined network can be in the way of a stack.** `docker compose down` says that the network "is still in use", leaves it, and ends
  well; the next `up` uses it again. But when the `networks:` of the Compose file changed, `up` stops the app, cannot make the network
  anew, and ends with an error: **the app stays stopped.** So an update, a rollback and a start by Orcargo leave the network first when
  the file asks for another one than there is, and `serve` joins it again. For a person's own `docker compose`, the guide and `gateway
  status` name the error and `gateway leave <stack>`. An `up` that failed that way has already cut the containers off their network,
  and every later `up` fails too: `docker compose down`, then `up`, repairs it. Before joining a network, the gateway asks Compose
  (a dry run of `up`) whether it is about to make it anew, so `serve` does not join it again in between. A step of an update can
  change the Compose file, so Orcargo asks again before each step and before each `up` of its own. From that question until the step
  is over it holds a file of the stack (`.orcargo/<environment>/step.lock`), and the gateway joins no network of a stack whose file is
  held: else it could join between the question and the `up`. Between two steps, and while Orcargo waits for health, it may join, so
  `health.url` can be a name that the gateway serves. One line of a step that fetches
  and starts at once stays open: its failure then names the repair. *Proof:* an update that changes the network works, also when
  the change arrives with a step, and while `serve` and other `gateway` commands run without a pause.

## How a change is applied

One function does it, for `serve` and for the commands, under one lock:

1. Read what is wanted: the list, the settings files that can be trusted, and the database.
2. Look at the containers and their networks. A stack that is stopped keeps its name.
3. Join missing networks.
4. Compare with what **Caddy says it runs**, not with a file: a program that was killed in between leaves nothing behind that way.
   When it differs, give Caddy the new one, which checks it first.
5. Look at the containers once more, and start again when they changed.
6. Leave networks that no address needs any more.

- **A configuration that Caddy refuses changes nothing.** Visitors keep the last good one, also after a restart of the gateway. `gateway
  status` says what was refused. *Proof:* a broken one is refused while requests go on, and the gateway starts again with the good one.
- **Nothing of the data folder is mounted.** The configuration goes in through the input of a program in the container, and the last good
  one is kept in a volume of the gateway. A container without rights over files cannot read the files of another user on Linux; on
  a Mac it can, so a test there does not show it.
- **Loading drops no request.** Tried: 150 requests during three reloads, all answered. **Open WebSockets are cut by a load**; they
  get time to end by themselves first, and the guide says so. *Proof:* one is held open during a load that adds another name.
- **One bad stack does not hold up the others:** its addresses are left as they were, and it is reported.
- `serve` applies a change within seconds. Without `serve`, `orcargo gateway apply` does.

## When the app does not answer

The gateway then gives a small page of its own: "This page is not available at the moment. It should be back soon; please try again in
a few minutes", with status `503`, `Retry-After` and `Cache-Control: no-store`. An app that takes the connection and does not begin its answer
within 60 seconds gets the same page with `504`.

**Nothing is switched on or off for this,** so nothing can be left on after a failed or killed update. For the same reason the page
does not say that an update runs. It is what a visitor gets while no container takes the connection, and it is gone with the first
that does. An error that the app itself sends is passed on as it is, and a request with a body is never sent a second time. The page names
no stack, service or address of the inside.

An app, or a proxy of the stack's own, that answers with a redirect to the very https address that was asked for is not "works" in
`status` either: behind a gateway that ends https a browser goes round in a circle, and a gateway for this machine has no https at all.
Only the front page is asked, and only a redirect to the same name and path counts.

A request that is in work when its container stops is cut off; nobody in front can prevent that. *Proof:* a stream of new requests through
an update that works and one that fails gets answers of the app or this page, and nothing else.

## Certificates

- Caddy gets and renews them, from Let's Encrypt or ZeroSSL. They and their private keys are in a volume of the gateway, which `gateway
  remove` keeps and the next `install` uses again. The guide says that it does not belong in a backup that others can read.
- They are switched on for each public name by Orcargo, never by Caddy's own rule, which also makes a root certificate for local names.
- **A name is given to Caddy only when it leads here.** Asking too early fails, and Let's Encrypt refuses more tries after 5
  failures for a name in an hour (one more every 12 minutes); after 1152 failures in a row it pauses the name until a person
  lifts that. It also gives the same set of names 5 certificates in 7 days and a registered domain 50 ([its limits](https://letsencrypt.org/docs/rate-limits/),
  read on 2026-12-26). Until then the address "waits for DNS", and the page and `gateway status` show which record to make: `A shop.example.com → 203.0.113.7`.
- **It leads here when every address the name has, `A` and `AAAA`, is public and leads here:** a request to
  `http://<name>/.well-known/orcargo/<random>` at that address comes back with what only our gateway knows, or it is an address of this
  machine and the gateway holds port 80 there. With another http port, an address of the machine is asked like any other, because
  another program may hold port 80. If neither can be told, it says "not known", and a person may say "it does" with `gateway add --leads-here`, in the terminal only. If that is
  wrong, it costs failed tries for that name.
- **The question cannot be turned on the inside of a network.** It goes to exactly the public address that was judged, follows no redirect,
  takes at most 5 seconds and 1 KB, and only yes or no is shown. One question for each name in a minute.
- **No stack answers for a certificate authority.** A public gateway does not newly join a network where a container answers
  to the name of an authority it uses (its name, an alias or its host name), since Docker's DNS would send the requests there.
  One that it is in already it stays in, and says which container it is in `apply`, `status` and `check`: leaving could take a
  running site down, of another stack too, for a certificate that may not be due for weeks.
- **An order is not broken off by the next change:** in the minutes after a name is new, `serve` leaves 20 seconds between two
  loads while Caddy has no certificate for it yet.
- **One stack cannot use up the certificates of all:** at most 10 names that have none yet are given to Caddy in an hour. The rest wait and
  say so.
- Orcargo asks no service on the internet for its own address.
- `status` and `watch` look at the certificate, as for `health.certificate` today.
- *Proof:* a certificate authority for tests (Pebble) in a container gives one, refuses one, and renews one. A real name on a real server is
  the last proof, and is said to be missing until it is done.

## Safety

- **The gateway gets as little as it can:** a read-only file system, no rights but binding a low port, no Docker socket, a fixed version of
  Caddy by its digest, and its control address as a socket inside the container, not a port.
- **On a laptop it listens on `127.0.0.1` and `::1` only.** `--public` is needed for more, and says before it asks that Docker opens
  the ports past a firewall such as `ufw`.
- **When port 80 or 443 is taken, nothing is started.** The message names the container or program that has it. `--http-port` takes another
  one, and the addresses then have it: `http://shop.localhost:8080`.
- **It never takes over a gateway of somebody else:** a container or volume of the same name without our mark is left alone.
- **The panel is never reachable through it.** It is not an address that can be chosen: an address leads to a container of a stack in the
  list, and the panel is none. *Proof:* no input of an address, from the file, the page or the terminal, ends in the panel, the host or the
  control socket.
- **Text in the configuration is never put together as text.** It is JSON, built from types that were read before. *Proof:* a test tries
  names and services with quotes, braces, newlines and `{env.…}`, which Caddy would replace.
- **A name that nobody has gets status `421` and no text.** By itself Caddy answers `200`, so a wrong name would look healthy.
- What a visitor sends as `X-Forwarded-For`, `Forwarded`, `X-Real-IP`, `True-Client-IP`, `X-Client-IP`, `CF-Connecting-IP`,
  `X-Original-URL`, `X-Rewrite-URL`, `X-Forwarded-Prefix` or `X-Forwarded-Port` is not passed on. The guide warns that the
  connection an app gets always comes from a private address, so a rule such as "trust the internal network" lets everybody in.
- Caddy has no access log at first: it would hold addresses of visitors.

## Commands

| Command | What it does |
|---|---|
| `gateway install [--public] [--http-port N] [--https-port N] [--email …]` | Shows what it will make, asks, starts it. Again: applies a change, or a newer Caddy |
| `gateway status [--json]` | The gateway, and each address: works, waits for DNS, waits for a certificate, name taken, stack stopped. Changes nothing |
| `gateway add <stack> <name> --service web --port 8080 [--leads-here]` | An address that is not in the settings file. `--leads-here`: a person says that the name leads here |
| `gateway remove-address <name>` | Takes that one away |
| `gateway give <name> <stack>` | Gives a free name to a stack that waits for it |
| `gateway leave <stack>` | Leaves the networks of a stack until the next `apply`, so that Compose can change them |
| `gateway apply` | What `serve` does by itself |
| `gateway remove` | Stops it, leaves all networks. The volume with the certificates stays, and it says its name |

`check` tells when a route names a service that the Compose file does not have, and when another stack has the name. It reads that from a
plain file that the gateway leaves in the data folder, not from the database, so `check` still works without one.

## On the page

| Address of the API | Lowest role | With a key |
|---|---|---|
| `GET addresses`: every address and its state; the gateway itself | viewer | yes |
| `POST addresses`, `DELETE addresses/<id>` | admin | no |
| `POST addresses/give`: a free name to a stack that waits for it | admin | no |
| `POST addresses/<id>/look`: ask DNS now; for a name of this machine, look at its state again | operator | yes |
| `GET stacks/<id>/services`: the services of a stack and their ports, to add an address | admin | no |

- Installing and removing the gateway is done in the terminal only: it opens ports of the machine.
- An admin who adds an address decides what the internet can reach. So it is one of the acts that ask for the password again, and it is in
  the activity with its name.
- A viewer sees the addresses and their states, not the text of other programs. The activity of adding, removing and giving
  is shown to everybody who is signed in, as that of the list of stacks is.
- The page only keeps a change; `serve` applies it within seconds, as `gateway apply` does. The right to it is asked again in
  the transaction that keeps it.
- The page's list asks eight names at once, for 15 seconds in all; a name that was not reached by then is `unknown`, never
  good. `serve` remembers the order: the next look asks first those that answered, which costs little, then those it did not
  reach, then those that gave no answer. So names that do not answer cannot keep the others from being asked. `orcargo gateway
  status` asks every name, for up to two minutes.
- Only one look runs at a time. While it does, the page gets the last list at once, with its age; a change does not wait for it,
  and a list from before a change says so.
- DNS is asked about a public name once a minute at most, whoever looks and however often, so looking again cannot make the
  server send requests at will. `look` says when it was too soon. The page waits 5 seconds for DNS, then says "not known" and
  shows the answer at a later look.
- A record to make is given as its type, name and value, as the form of a DNS provider asks for them. The value is left out
  when the machine does not know its public address; then it is the machine's, or its router's.
- The page takes the names this gateway serves: `.localhost` names on one for this machine, the others on a public one. Before
  a public name is added it says that the name must lead here and becomes public in the logs of certificates. `--leads-here` is
  not on the page: it shows the command for the terminal.
- `orcargo web` shows the addresses of the list and changes none; a page of folders has none.
- The page of a stack has its addresses at the top, as links.

## A stack that has a proxy of its own

It keeps it. The gateway needs ports 80 and 443, so on one machine there is one or the other: the message at `install` says which stack has
the ports. The guide says how to move: give the stack its `routes`, stop publishing the two ports, and install the gateway.

## What is not in 0.6.0

Names with `*`; paths (`example.com/blog`); a password in front of an app; the panel under a public name; certificates through DNS;
ports other than web; and more than one gateway on a machine.
