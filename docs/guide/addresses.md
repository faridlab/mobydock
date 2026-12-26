# Names for stacks

Every stack can have a name of its own instead of a port number: `http://shop.localhost` on your laptop, or
`https://shop.example.com` on a server. One Caddy container for the machine, the gateway, takes the visitors and passes them on.
Orcargo only writes its configuration: nothing in your Compose files changes, and no port needs to be published.

The first part is for your own machine; [On a server](#on-a-server) is for names that everybody can reach.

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

## On a server

A gateway is either for this machine only (names that end in `.localhost`) or public (every other name), never both.

### What you need

- A server with a public IPv4 address, and IPv6 if you use it, with ports 80 and 443 free and open in the firewall of your
  provider. UDP 443 is opened too, for HTTP/3.
- A domain, and the right to change its DNS records.
- Docker with the Compose plugin, `curl`, and [Orcargo](../../README.md#install).

Run everything below as the same user: the list of stacks and who holds which name belong to that user.

### From a fresh machine to a working name

1. Give the stack its name in `orcargo.yaml`:

   ```yaml
   environments:
     production:
       compose_file: compose.yaml
       routes:
         - name: shop.example.com
           service: web      # a service of the Compose file
           port: 8080        # the port inside its containers
   ```

2. Start the stack and put it on [the list](stacks.md):

   ```sh
   cd /srv/shop
   docker compose up -d
   orcargo stacks add .
   ```

3. Make the public gateway. It shows what it will make, and asks:

   ```sh
   orcargo gateway install --public --email you@example.com
   ```

   **Docker opens ports 80 and 443 past a firewall such as `ufw`:** what the firewall forbids does not hold for them.
   `--email` is where the certificate authority may write to; it can be left out.

4. Ask what is missing:

   ```sh
   orcargo gateway status
   ```

   ```text
   https://shop.example.com  1 shop (production) web:8080  waits for DNS: the name has no address yet
                             make: A shop.example.com → 203.0.113.7
   ```

   The address after the arrow is the server's own. Where the server cannot tell it, such as behind a router, it says "the
   public address of this machine, or of its router".

   Make that record where the DNS of your domain is. If there is an `AAAA` record for the name, it must lead to this server
   too: remove one that does not.

5. Keep the gateway up to date, also after a restart of the machine:

   ```sh
   orcargo service install
   ```

   Once the name leads here, `serve` notices it within minutes and asks for the certificate. Without the service, run
   `orcargo gateway apply`.

6. Run `orcargo gateway status` until the address says `works`, and open `https://shop.example.com`. Who comes over http is
   sent to https.

### What an address says

| It says | What to do |
|---|---|
| waits for DNS | Make the record it shows. DNS can take a while to be seen everywhere |
| not known whether it leads here | The server could not tell; see below |
| waits for a certificate | Wait a little. Only 10 new names are asked for in an hour |
| certificate failed | Read the reason under it. Caddy tries again by itself, later each time |
| not served | A `.localhost` name on a public gateway, or a public name on a local one |

A certificate is asked for only when every address of the name, `A` and `AAAA`, is public and leads to this server: it is an
address of the machine, or a request to it on port 80 comes back with what only this gateway knows (a server behind a router
that forwards 80 and 443). If the router does not let the server reach its own public address, or a line in `/etc/hosts` gives
the name a loopback address, Orcargo cannot tell. When you are sure that the name leads here, say so:

```sh
orcargo gateway add shop shop.example.com --service web --port 8080 --leads-here
```

If it does not, the certificate authority refuses, and it allows only a few refusals: Let's Encrypt 5 for one name in an hour.

**Many names under one domain:** Let's Encrypt gives a registered domain (`example.com` with everything under it) 50 new
certificates in 7 days. The gateway asks for up to 10 new names in an hour, so a machine with many names under one domain
reaches that in five hours; the next names then wait for days. Renewals, which Caddy announces as such, are not counted.

A container that answers to the name of a certificate authority (such as `acme-v02.api.letsencrypt.org`, as its name, an
alias or its host name) gets the gateway's requests for certificates. The gateway does not join a network with such a container.
If it is in that network already, it stays, so that the sites there run on, and certificates can then not be asked for or
renewed: `gateway apply`, `gateway status` and `check` name the container. Remove the name.

### Certificates

Caddy gets them from Let's Encrypt, or from ZeroSSL, and renews them by itself. They and their private keys are in the Docker
volume `orcargo-gateway`: do not put it into a backup that others can read. `gateway remove` keeps the volume and the next
`install` uses it again, so no new certificate is needed. Do not delete the volume to "start fresh": Let's Encrypt gives the
same names only 5 certificates in 7 days.

`orcargo status`, `check` and `watch` look at the certificate of each address, and fail when it has less than 14 days left.
A name that has no certificate a day after it was asked for fails in `check` and `watch` too.
**Nothing warns you by itself:** an alert comes only from `orcargo serve` or `orcargo watch`, for a stack whose settings have a
[`watch` part](alerts.md). They also tell when the gateway no longer runs.

### Back to this machine only

```sh
orcargo gateway install      # without --public: it warns that no public name answers after this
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
- A public name that does not lead to the server shows the DNS record to make, to copy. **Look again** asks DNS anew, at most
  once a minute for a name, and says when it was too soon. Saying that a name leads here (`--leads-here`) is done in the
  terminal; where the server cannot tell, the panel shows an admin the command.
- Before you add a public name the panel reminds you that it must lead to this server, and that a certificate makes the name
  public: anybody can read the certificate logs.

A change is applied by `serve` within a few seconds. An operator can look at an address again without waiting.

## Port 80 is taken

Then nothing is started, and the message says which container or program has the port. Stop it, or take another port; the
addresses then have it, such as `http://shop.localhost:8080`:

```sh
orcargo gateway install --http-port 8080
```

For the https port of a public gateway it is `--https-port`. A stack with a proxy of its own on these ports:
[moving from it](#moving-from-a-proxy-of-your-own).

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

- The connection an app gets always comes from the gateway, a private address: a rule such as "trust the internal network"
  lets everybody in. The visitor's address is in `X-Forwarded-For`, and headers in which a visitor could claim another one are
  removed. On Linux it should be the visitor's own address, as Docker passes published ports on there (not yet proven on a real
  server). On Docker Desktop and similar it is an address of Docker's own network (seen on a Mac), so an app that limits or
  blocks by address treats all visitors as one.
- Orcargo runs `curl` for its own questions without your `~/.curlrc`. Only the check of `health.url`, your own address, reads
  it.
- A change of the configuration ends open WebSockets after at most an hour, not at once.
- The gateway listens in a network of its own only, and stacks cannot reach each other through it. A container can still
  reach ports that are open on this machine's own loopback address where Docker lets it, such as through
  `host.docker.internal` on a Mac, and the gateway's port is one of them.
- A service with several containers gets the visitors spread over them.
- A service on the network of the host cannot have a name.
- Ending `orcargo serve` with `kill -9` leaves its `docker events` running until the next event of Docker.
- Orcargo keeps no log of visitors.

## Moving from a proxy of your own

A stack that has its own Caddy, nginx or Traefik can keep it. Nothing has to change: Orcargo leaves a stack without `routes`
as it is.

The one limit is that ports 80 and 443 have one owner. While your proxy has them, `gateway install --public` starts nothing:

```text
orcargo: port 80 is taken by the container `shop-proxy-1` of the stack `shop`; nothing was started. Stop that first, or
choose another port with --http-port, or --https-port for https
```

So on a server you either stay with your proxy, or the gateway takes over every name of the proxy at once. On a laptop, a
gateway on another port runs beside your proxy.

What follows was tried on one computer, with a Caddy of the stack's own, names that end in `.localhost` and other ports in
the place of 80 and 443. Not tried: a real server, certificates, visitors during the change, nginx and Traefik.

### What your proxy may do that the gateway does not

The gateway leads a whole name to one port of one service. It does not choose a service by the path, add headers of your
own to answers, ask for a password, serve files, or set a limit for uploads. If your proxy does any of this, there are two
ways: stay with it, or let the gateway lead to it.

### Let the gateway lead to your proxy

The proxy stays a service of the stack and keeps its paths, headers, passwords and limits. Only the gateway is in front of
it, and does the certificates.

```yaml
    routes:
      - name: shop.example.com
        service: proxy    # your proxy
        port: 80          # its plain http port, inside the container
```

Change the proxy in three ways. For Caddy:

1. **Answer plain http.** Write `http://shop.example.com {`, not `shop.example.com {`. The second sends every visitor on
   to https, and behind the gateway that goes round in a circle, while `orcargo gateway status` still says `works`.
2. **Believe the gateway about the visitor,** at the top of the Caddyfile:

   ```caddyfile
   {
       servers {
           trusted_proxies static private_ranges
       }
   }
   ```

   Without this the app gets the gateway's address as the visitor's, and `http` as `X-Forwarded-Proto` also for a visitor
   who came over https. With it, `X-Forwarded-For` holds the visitor and then the gateway, and `X-Forwarded-Proto` is passed
   on. It trusts every container that reaches the proxy.
3. **Take its `ports:` away.**

nginx and Traefik need the same: plain http inside, and the `X-Forwarded-*` headers of the gateway passed on, not written
anew.

A proxy on the network of the host, or one installed on the system outside Compose, cannot be led to. Keep it, or move all
of what it does.

### One stack on a laptop

1. Write the `routes`, and run `orcargo stacks add .`
2. Try beside your proxy: `orcargo gateway install --http-port 8080`, then open `http://shop.localhost:8080`.
3. Take the `ports:` of the proxy away, and run `docker compose up -d`.
4. `orcargo gateway install --http-port 80`.

To go back: `orcargo gateway remove`, put the `ports:` back, `docker compose up -d`.

### A server with several stacks

Move all names to the gateway in one step, still leading to your proxy. After that, take stacks out of the proxy one by one.

**Before, at any time:**

1. **See that your proxy keeps its certificates in a volume.** For Caddy that is `/data`, and its image does not make one
   by itself: without a volume, making the container anew loses the certificates, and going back would ask for new ones.
   To keep them, run `docker compose cp proxy:/data ./proxy-data`, mount `./proxy-data:/data`, and `docker compose up -d`.
   That folder holds private keys: keep it out of git.
2. In the stack of the proxy, write `routes` for **every name the proxy serves**, each leading to the proxy, and run
   `orcargo stacks add .` Nothing changes yet; `orcargo check` says that there is no gateway for these names.
3. Try whether the gateway reaches an app, beside your proxy and without touching it:

   ```sh
   orcargo gateway install --http-port 8080
   orcargo gateway add shop try.localhost --service web --port 8080
   curl http://try.localhost:8080
   orcargo gateway remove-address try.localhost
   orcargo gateway remove
   ```

   The public names are listed as not served, which is expected here. This does not try a proxy that chooses by the name.
   **Do not try a public gateway on other ports on the server:** where a name already leads to it, the gateway asks for a
   certificate, the certificate authority looks on port 80 or 443, where your proxy answers, and it allows only a few
   failures.
4. Keep a copy of the Compose file and the proxy's configuration as they are, and write the new ones.

**The change,** at a quiet hour:

```sh
docker compose up -d                        # with the new files: the proxy lets go of 80 and 443
orcargo gateway install --public --email you@example.com
orcargo gateway status
```

From the first command until a name has its certificate, the name does not answer well: http shows the "not available" page
and https fails. Then run `orcargo service install`.

**To go back:** `orcargo gateway remove`, put the old files back, `docker compose up -d`. The volume of the gateway stays, with
its certificates, for another try.

**Later, one stack at a time.** To lead a name straight to its app, give that stack its own `routes`, take the name out of
the `routes` of the proxy's stack, and run:

```sh
orcargo gateway apply && orcargo gateway give blog.example.com 2    # 2 is the number in `orcargo stacks`
```

Between the two commands the name answers nothing, so run them together. Until the old stack gives the name up, it keeps
it and the new one is shown as "name taken". Going back is the same the other way round. The proxy and its stack keep running
for the names that are still theirs.

## Taking it away

```sh
orcargo gateway remove
```

This stops the gateway, leaves all networks and removes the gateway's own. The volume `orcargo-gateway` with its certificates
and last configuration stays; `docker volume rm orcargo-gateway` removes it. Who holds which name is kept for the next time.
