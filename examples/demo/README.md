# A demo stack

A tiny notes application, PostgreSQL, a migration, a real backup and a real restore. Four versions:

| Version | Migration |
|---|---|
| 1.0.0 | Makes the table of notes |
| 1.1.0 | Adds an author column |
| 1.1.1 | **Broken on purpose:** the migration works, but the application cannot read the table any more |
| 1.2.0 | **Broken on purpose:** it deletes the notes, then fails |

You need Docker with the Compose plugin, `curl` and [Orcargo](../../README.md#install). Nothing needs an
account; the only image to download is PostgreSQL. The application listens on `127.0.0.1:18737`.

Work in a copy, so your `.env` and dumps stay out of the repository:

```sh
cp -R examples/demo ~/orcargo-demo && cd ~/orcargo-demo
rm -rf .env .orcargo backups       # only there if you used the demo in the source folder
cp env.example .env
```

## 1. The first start

```sh
orcargo install 1.0.0              # type yes; ends with "1.0.0 runs."
orcargo status                     # the backup shows "no backup yet": the first update makes one
docker compose exec db psql -U demo -d demo -c "INSERT INTO notes (body) VALUES ('buy milk')"
curl http://127.0.0.1:18737/       # Notes, version 1.0.0 ... buy milk
```

## 2. A good update

```sh
orcargo update 1.1.0               # builds, stops the app, backs up, migrates, starts, waits
curl http://127.0.0.1:18737/       # version 1.1.0, the note is still there
```

## 3. An update that fails halfway

```sh
orcargo update 1.2.0               # the migration fails; Orcargo keeps the app stopped
orcargo status                     # says what happened
docker compose exec db psql -U demo -d demo -c "SELECT * FROM notes"   # the notes are gone
```

Orcargo does not decide about your database. Choose:

```sh
orcargo rollback --database restore    # asks first: what was written since the backup is lost
curl http://127.0.0.1:18737/           # version 1.1.0, buy milk is back
orcargo history
```

After a good update you can also go back and keep the database, with `orcargo rollback --database keep`.

## 4. A version that starts but does not work

```sh
orcargo update 1.1.1               # the migration works; after one minute Orcargo gives up on the application
orcargo rollback --database restore
```

## 5. A failure before the database is touched

Make the backup fail, by putting a file where its folder belongs:

```sh
mv backups backups.kept && touch backups
orcargo update 1.2.0               # "The database was not changed. Version 1.1.0 runs again."
rm backups && mv backups.kept backups
```

## Remove it

```sh
docker compose down --volumes      # this deletes the notes
docker image rm orcargo-demo-app:1.0.0 orcargo-demo-app:1.1.0 orcargo-demo-app:1.1.1 orcargo-demo-app:1.2.0
cd .. && rm -rf ~/orcargo-demo
```

[`scripts/demo.sh`](../../scripts/demo.sh) does all of this by itself and checks every result.
