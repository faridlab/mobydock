# The list of stacks, and the data folder

Orcargo can keep a list of the stacks of a machine:

```sh
orcargo stacks add shop                # the folder with its orcargo.yaml
orcargo stacks add blog:production     # with the environment, needed when the file has more than one
orcargo stacks                         # the list, and what is wrong with a stack
orcargo stacks remove blog             # by name, or by number
```

```text
  1  shop  dev         /srv/shop
  2  blog  production  /srv/blog
     FAIL  the folder is not there
```

- **Each stack has a number that stays.** A removed number is never given to another stack.
- **Adding and removing change the list only.** Nothing of the stack is touched.
- **A stack that cannot be read stays in the list,** with why: a folder that moved, a settings file with a mistake.
  `orcargo stacks` then exits with 1.
- **`orcargo web`** without folders shows the stack of the folder you are in. When there is no `orcargo.yaml` there, it shows the
  stacks of the list; one that cannot be used is shown with why.
- **[`orcargo serve`](serve.md)** watches every stack of the list, and reads the list again while it runs.

## Adopt a running Compose stack

Use the same folder and Docker context as the running stack. If the stack used a custom
Compose project name, keep that name in `COMPOSE_PROJECT_NAME` in the stack's dotenv file.
If it has no `orcargo.yaml` yet, run `orcargo init` in that folder and review the settings
it wrote. Then run `orcargo stacks add .` from the folder. Give the environment when the
settings file has more than one, for example `orcargo stacks add .:production`.

The panel picks up the entry as it refreshes the list. The same containers, files and
volumes continue to serve the app from their existing locations.

## Who may write a settings file

The commands in `orcargo.yaml` run as whoever runs Orcargo. So a stack of the list is refused, when it is added and every time it is
read, unless its settings file and **every folder above it** belong to you or to root, and neither the group nor others can write them.
A link is followed, and what it leads to is checked the same way. A folder such as `/tmp`, where everybody writes, is refused
wherever it is on the way, as `sshd` does with its own files.

`chmod go-w <path>` mends the usual case. Some systems make new folders writable by your group (`umask 002`); they need it too.
Only the settings file and its folders are checked, not the files it names, such as your Compose file and scripts: keep those just as
safe. A folder you name yourself, as in `orcargo web ./shop`, is not checked.

## The data folder

The list is kept in one SQLite file, `orcargo.db`, in the data folder:

| Who | Where |
|---|---|
| With `ORCARGO_DATA` set | That folder |
| root on Linux | `/var/lib/orcargo` |
| Everybody else | `~/.local/share/orcargo` |

The folder is made with rights for you only (0700, files 0600). Orcargo refuses to use one that others can read, and says which
`chmod` mends it.

**Updating and watching a stack never needs it.** `check`, `status`, `history`, `install`, `update`, `rollback`, `deploy` and `watch`
do not open it, so they work when it is missing or broken.

## Stored secrets and their key

The data folder is ready to keep secrets sealed. Nothing stores one yet; the next version of the panel will, for sign-in. The key is
made when the first one is stored:

- by default a file, `secret.key`, in the data folder, made once and never written over;
- or a passphrase in the variable `ORCARGO_SECRET`, turned into the key with Argon2id. No program that Orcargo starts gets the
  variable. Choose before the first secret is stored: it cannot be changed later.

A wrong key or passphrase is told at once, and nothing is written.

## What to back up

- `orcargo.db`, the list and what the panel owns. While Orcargo runs, part of it can be in `orcargo.db-wal`: stop Orcargo first and
  copy the whole folder, or use `sqlite3 orcargo.db ".backup copy.db"`.
- `secret.key`, or your passphrase. Keep it somewhere else than the copy of the database: together they open every stored secret.

**When the key or the passphrase is lost,** the stored secrets cannot be opened by anybody. Orcargo says so and does not make a new
key in its place. The list of stacks is not sealed and still reads. Today nothing else is lost; later, the secrets have to be made again.
Stacks, their data and their history are not in the data folder and are not touched.
