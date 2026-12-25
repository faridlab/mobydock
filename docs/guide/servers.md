# From a laptop to the server


`orcargo deploy` sends the files over SSH and lets the Orcargo on the server do the work. Say where that is, and what a
first start does:

```yaml
    install:                         # the first start on a new server
      - docker compose up -d --wait db
      - docker compose run --rm app shop migrate
      - docker compose up -d
    server:
      address: shop-production       # user@host, or a name from ~/.ssh/config; or give --server
      folder: /srv/shop
      tag_prefix: v                  # version 1.5.0 has the git tag v1.5.0
```

```sh
orcargo deploy 1.4.0 --env production --first --program ./orcargo-linux    # a new server
orcargo deploy 1.5.0 --env production                                       # every version after it
orcargo deploy --follow --env production                                    # what is it doing, or did it do?
```

It looks at the server, says what it will do, and asks. Then:

1. It sends the files of the git tag, from the folder that holds `orcargo.yaml`. Edits you did not commit do not go along.
   A file you removed from git stays on the server.
2. When the server has no env file, it sends yours, readable for its owner only. One that is there is never replaced.
3. It runs `install` or `update` there, **apart from your connection:** when that breaks, the server goes on, and `--follow`
   shows the rest.

- **Prepare the server first:** Docker, SSH with a key, the firewall, DNS, and `docker login` for a private registry. The user needs
  to write in `folder` and to use Docker. Images come from your registry; Orcargo does not build or send them.
- **`--program` sends Orcargo itself,** to `.orcargo/` on the server. It must be built for the server; without it, the server needs
  `orcargo` on its `PATH`. Take it from the [releases](https://github.com/faridlab/orcargo/releases) and unpack it; `--program` wants the
  program, not the `.tar.gz`.
- **`install` never runs on a stack that exists:** a container, a volume or an earlier update stops it. Only a first start that
  failed can be tried again.
- **The new files are there before the update starts.** When it fails early, the old version starts again with the new
  Compose file.
- **A failed update shows its choices.** Run those commands on the server, in `folder`; an Orcargo that came with `--program` is
  `./.orcargo/orcargo` there.
