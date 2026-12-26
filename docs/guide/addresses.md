# Names for stacks

On a laptop, every stack can have a name of its own, such as `http://shop.localhost`, instead of a port number. One Caddy
container for the machine, the gateway, takes the visitors and passes them on. Orcargo only writes its configuration: nothing
in your Compose files changes, and no port needs to be published.

This is for this machine only. Every name ends in `.localhost`; public names with certificates come later.

## Start

Give the stack its name in `orcargo.yaml`:

```yaml
environments:
  development:
    compose_file: compose.yaml
    routes:
      - name: shop.localhost
        service: web      # a service of the Compose file
        port: 8080        # the port inside its containers
```

Then put the stack on [the list](stacks.md) and make the gateway, once:

```sh
orcargo stacks add .
orcargo gateway install      # shows what it will make, and asks
orcargo gateway status
```

```text
The gateway runs, on 127.0.0.1 and ::1, port 80.

  http://shop.localhost  1 shop (development) web:8080  works
```

Run `orcargo serve` to have changes applied by themselves: a new stack, a changed name, a container that was made again.
Without it, run `orcargo gateway apply` after such a change. The names keep answering when Orcargo is stopped, until a
container is made again.

A stack that cannot have the settings file changed gets a name from the terminal instead:

```sh
orcargo gateway add shop blog.localhost --service blog --port 3000
orcargo gateway remove-address blog.localhost
```

## In the panel

The screen **Addresses** of [`orcargo serve`](serve.md) lists every name with its link, its stack and how it stands, and says
what can be done about one that does not work. Everybody who signs in sees it. A page of a stack has its names at the top, and
the list of stacks shows the first one.

- **Add an address** (admins and owners): choose a stack and one of its services, give the port the app listens on inside
  the container, and the name. The panel asks for your password again when it is a while since you gave it.
- **Remove** takes away a name that was added. Nothing of the stack is touched. A name of a settings file is changed there.
- **Give it to …** appears on a name that became free, for each stack that waits for it.
- The panel does not install the gateway, as that opens ports of the machine. When there is none, it shows the command.

A change is applied by `serve` within a few seconds. An operator can look at an address again without waiting.

## Port 80 is taken

Then nothing is started, and the message says which container or program has the port. Stop it, or take another port; the
addresses then have it, such as `http://shop.localhost:8080`:

```sh
orcargo gateway install --http-port 8080
```

## Browsers and `.localhost`

Chrome, Firefox, Edge and `curl` send every name that ends in `.localhost` to this machine by themselves. Some programs ask
the system instead, which does not always know such a name. Where one does not, add a line to `/etc/hosts`.

## One name, one stack

The stack that has a name keeps it. A second one that asks for it is shown as "name taken", and `orcargo check` says who has
it. When the holder gives the name up, or is taken off the list, the name is free and waits: nobody gets it by itself.

```sh
orcargo gateway give shop.localhost 2    # 2 is the number in `orcargo stacks`
```

A settings file that cannot be read gives nothing up. A stack has at most 20 names and the machine 100.

## What a visitor sees when the app does not answer

A small page of the gateway: "This page is not available at the moment. It should be back soon; please try again in a few
minutes", with status 503 (504 when the app does not begin its answer within 60 seconds). It comes while no container takes
the connection, such as during an update, and is gone with the first that does. It does not say that an update runs. An error
the app itself sends is passed on as it is.

A name nobody has gets status 421 and no text.

## Networks, and `docker compose`

The gateway joins the network of each stack that has a name.

- `docker compose down` says that the network "Resource is still in use", leaves it, and ends well. The next `up` uses it
  again.
- **When you changed `networks:` in the Compose file**, `docker compose up` stops the app, cannot make the network anew and
  ends with "has active endpoints": the app stays stopped. So leave the network first:

  ```sh
  orcargo gateway leave shop
  docker compose up -d
  ```

  `orcargo gateway status` says when this is so. `orcargo update`, `rollback` and the start button of the page do it by
  themselves. The gateway joins the new network when `up` has made it.

  If `up` failed already, the containers are cut off from their network, and a second `up` fails with "is not connected to
  network". Run `docker compose down`, then `docker compose up -d`.

- **Keep fetching and starting in two steps.** `update` asks before each step whether the next `up` would make the network anew.
  A single line such as `git pull && docker compose up -d` leaves no moment to ask: the gateway can then be in the way, and
  the failure says how to repair it.

## What to know

- An app sees every visitor come from a private address. A rule such as "trust the internal network" lets everybody in.
  Headers in which a visitor could claim another address are removed.
- A change of the configuration ends open WebSockets after at most an hour, not at once.
- The gateway listens in a network of its own only, and stacks cannot reach each other through it. A container can still
  reach ports that are open on this machine's own loopback address where Docker lets it, such as through
  `host.docker.internal` on a Mac, and the gateway's port is one of them.
- A service with several containers gets the visitors spread over them.
- A service on the network of the host cannot have a name.
- Ending `orcargo serve` with `kill -9` leaves its `docker events` running until the next event of Docker.
- Orcargo keeps no log of visitors.

## Moving from a proxy of your own

A stack with its own proxy keeps it. To move to the gateway: give the stack its `routes`, stop publishing the ports of the
proxy, and install the gateway.

## Taking it away

```sh
orcargo gateway remove
```

This stops the gateway, leaves all networks and removes the gateway's own. The volume `orcargo-gateway` with its last
configuration stays; `docker volume rm orcargo-gateway` removes it. Who holds which name is kept for the next time.
