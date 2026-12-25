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
configuration and never carries traffic itself:** when Orcargo is stopped or removed, the names go on working.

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
  who has it. It moves only when the first one gives it up. *Proof:* two stacks that want one name, added in both orders, with a
  restart in between.
- **Names** are lower case, up to 253 characters, with parts of `a-z 0-9 -`. Other letters are written as `xn--`. No `*`, no number
  address, not `localhost` itself, and not `orcargo.localhost`, which is kept for later.
- A name that ends in `.localhost` is for this machine and has no certificate. Every other name is public and needs `--public`.

## How the gateway reaches a stack

**The gateway joins the network of the stack.** Nothing in the files of the stack changes, no port is published, and stacks still
cannot see each other. Tried with Docker 27 and Compose 5 on 2026-12-26:

- Two stacks that both have a service `web` answer to that name on two networks, and the gateway then always got the first one. So
  the configuration names the **container**, whose name is there once on a machine, never the service.
- A container that is made again keeps its name, and the gateway finds it without a change.
- `docker compose down` says that the network "is still in use", leaves it, and ends well; the next `up` uses it again. The guide says
  so. A network that was made anew is joined again.
- A service with several containers gets the visitors spread over them. One on the network of the host cannot have an address, and
  `gateway status` says so.

## How a change is applied

One function does it, for `serve` and for the commands, under one lock:

1. Read what is wanted: the list, the settings files that can be trusted, and the database.
2. Look at the containers and their networks. A stack that is stopped keeps its address.
3. Write the new configuration beside the old one, and have the Caddy that runs check it.
4. Join missing networks, load it, and only then put it in the place of the old one.
5. Leave networks that no address needs any more.

- **A configuration that Caddy refuses changes nothing.** Visitors keep the last good one, also after a restart of the gateway. `gateway
  status` says what was refused. *Proof:* a broken one is refused while requests go on, and the gateway starts again with the good one.
- **Loading drops no visitor.** Tried: 150 requests during three reloads, all answered.
- **One bad stack does not hold up the others:** its addresses are left as they were, and it is reported.
- `serve` applies a change within seconds. Without `serve`, `orcargo gateway apply` does.
- Nothing is loaded when nothing changed.

## When the app does not answer

The gateway then gives a small page of its own: "This page is not available at the moment. Please try again in a few minutes", with
status `503` and `Retry-After`. During an update of the stack it says that the app is being updated and will be back soon.

**Nothing is switched on or off for this,** so nothing can be left on after a failed update: the page is what a visitor gets
while no container takes the connection, and it is gone with the first that does. An error that the app itself sends is passed on as
it is. The page names no stack, service or address of the inside. *Proof:* a stream of requests through an update that works and one that
fails, with no `502` and no broken connection.

## Certificates

- Caddy gets and renews them, from Let's Encrypt or ZeroSSL. They are in a volume of the gateway, which `gateway remove` keeps.
- **A name is given to Caddy only when it leads here.** Asking too early fails, and Let's Encrypt then refuses more tries for an hour. Until
  then the address "waits for DNS", and the page and `gateway status` show which record to make: `A shop.example.com → 203.0.113.7`.
- Whether a name leads here: what the name resolves to is an address of this machine; or, behind a router, a request to
  `http://<name>/.well-known/orcargo/<random>` comes back with what only our gateway knows. If neither can be told, it says "not
  known" and a person may say "it does", with `gateway add --leads-here`.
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
- What a visitor sends as `X-Forwarded-For` is not believed.
- Caddy has no access log at first: it would hold addresses of visitors.

## Commands

| Command | What it does |
|---|---|
| `gateway install [--public] [--http-port N] [--https-port N] [--email …]` | Shows what it will make, asks, starts it. Again: applies a change, or a newer Caddy |
| `gateway status [--json]` | The gateway, and each address: works, waits for DNS, waits for a certificate, name taken, stack stopped. Changes nothing |
| `gateway add <stack> <name> --service web --port 8080` | An address that is not in the settings file |
| `gateway remove-address <name>` | Takes that one away |
| `gateway apply` | What `serve` does by itself |
| `gateway remove` | Stops it, leaves all networks. The volume with the certificates stays, and it says its name |

`check` tells when a route names a service that the Compose file does not have, and when another stack has the name. It reads that from a
plain file that the gateway leaves in the data folder, not from the database, so `check` still works without one.

## On the page

| Address of the API | Lowest role | With a key |
|---|---|---|
| `GET addresses`: every address and its state; the gateway itself | viewer | yes |
| `POST addresses`, `DELETE addresses/<id>` | admin | no |
| `POST addresses/<id>/look`: ask DNS now | operator | yes |

- Installing and removing the gateway is done in the terminal only: it opens ports of the machine.
- An admin who adds an address decides what the internet can reach. So it is one of the acts that ask for the password again, and it is in
  the activity with its name.
- A viewer sees the addresses and their states, not the text of other programs.
- The page of a stack has its addresses at the top, as links.

## A stack that has a proxy of its own

It keeps it. The gateway needs ports 80 and 443, so on one machine there is one or the other: the message at `install` says which stack has
the ports. The guide says how to move: give the stack its `routes`, stop publishing the two ports, and install the gateway.

## What is not in 0.6.0

Names with `*`; paths (`example.com/blog`); a password in front of an app; the panel under a public name; certificates through DNS;
ports other than web; and more than one gateway on a machine.
