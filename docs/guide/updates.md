# Updates, and going back


Add these to an environment. The steps are yours; Orcargo runs them in order and stops at the first failure.

```yaml
    version_setting: SHOP_IMAGE      # in the env file: SHOP_IMAGE=registry.example.com/shop:1.4.0
    confirm: true                    # ask before a change; this is the default
    update:
      before_migrate:                # fetch, stop, back up
        - docker compose pull app jobs
        - docker compose stop app jobs
        - ./scripts/backup.sh
      migrate:
        - docker compose run --rm app shop migrate
      after_migrate:
        - docker compose up -d
    rollback:
      restore_database:              # optional
        - docker compose stop app jobs
        - ./scripts/restore.sh
      start:                         # optional; without it: docker compose up -d
        - docker compose up -d
```

`orcargo update 1.5.0` writes the version in the env file, runs the steps, and waits until every service, the health
address and the health command are good for ten seconds, at most `health.wait` (two minutes unless you set it).

What happens after a failure depends on where it is:

| It fails | The database | What Orcargo does |
|---|---|---|
| In the check | Unchanged | Nothing was changed |
| Before the migration | Unchanged | Starts the old version again by itself |
| From the migration on | May be changed | Changes nothing more, and shows your choices |

**Going back changes the code, not the data.** After a migration you choose:

- `orcargo rollback --database keep` starts the old version on the database as it is now.
- `orcargo rollback --database restore` runs your `restore_database` steps first. Everything written since the
  migration began is lost, so Orcargo asks, also with `confirm: false`. Only `--yes` skips the question.

What your steps must get right:

- **The backup belongs to an update.** Every step gets `ORCARGO_UPDATE`, a number that names the update. Use it in the
  name of a dump or restore point, and leave that alone when it is there already: an update tried again after a failed
  migration keeps its number, and a new dump would hold the changed database.
- **Make it after the application stopped,** or what was written in between is lost in a restore. `ORCARGO_BEFORE` holds
  the moment just before the migration, such as `2026-12-25 10:00:00+00`; it is empty until then. `ORCARGO_VERSION`
  holds the version.
- **A restore must also remove what the new version added.** For PostgreSQL that means a fresh database, not
  `pg_restore --clean` over the old one.
- **Set `backup` as well.** Then Orcargo refuses to migrate when no backup was made.

Over SSH, run updates inside `tmux` or `screen`. A lost connection stops an update halfway; `orcargo status` shows that,
and you can run the update again or go back.

Orcargo keeps its history in `.orcargo/`, beside `orcargo.yaml`.
