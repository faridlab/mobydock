# Apps made by Orcargo

The image, Compose and catalogue sources make the same kind of stack. The panel seals the
generated documents in its store and writes `compose.yaml`, `.env` and `orcargo.yaml` in a private
folder under its data folder. The folder receives a fresh name, independent of the name shown in
the list. The stack appears in the list and activity once the three files have been written.

Copy the three files together to a private folder on another Docker host. From that folder,
`docker compose up` starts the app. Copy any attached data separately. Keep the files private
because both Compose and dotenv can hold secrets.

## Start from an image

In `orcargo serve`, sign in as an owner and choose **New app from an image** on the **Stacks**
page. Enter an app name and a Docker image reference, such as `nginx:1.28`. After the app appears
in the list, open it and choose **Start**. Orcargo runs the normal Compose start job. To give a web
app an address, choose the service and its container port in **Addresses**.

For a private image, use the full reference, such as `registry.example.com/team/app:1`. Sign into
the registry with `docker login registry.example.com` as the system account that runs `orcargo serve`,
with its Docker context and credential store. Compose uses that sign-in when it pulls the image.

## Import Compose in the terminal

Run `orcargo stacks compose site compose.yaml` to import a self-contained file. Read the preview
of published ports, host mounts and other host access, then approve the import. To paste from a
pipe, use `-` as the file and give `--yes` to approve the host access shown in the preview.
Once registered, open the app in the panel and choose **Start**, or run `docker compose up -d`
in its folder.

Use the adoption flow for projects that use includes, separate env or configuration files,
or local builds.

## Start from the catalogue

Choose **New app from the catalogue** and select PostgreSQL, MariaDB, Valkey, Uptime Kuma, or
Gitea. Each app uses a named data volume. Database passwords are generated per app and kept in
the private dotenv file. For Uptime Kuma and Gitea, use the app's own first-user setup screen.
Choose SQLite in the Gitea setup to keep its database with the rest of the app's data.

`orcargo backup` pauses the catalogue app, archives its data volume, and resumes it if it was
running. Updates take a snapshot before the new container starts. Use tags in the same supported
series as the original image. On an approved rollback with a restore, the volume is restored
from the snapshot of that update. Keep the backup folder alongside the app's files when copying
the app for recovery.

## Set app variables

On a managed app, an owner can add, replace or remove variables. The panel shows variable names
and marks the secret ones. It saves the value to the app's private `.env` and seals it in the
store. The activity records the variable name. Start or update the app to apply the change.

An image app passes these variables to its service. In an imported Compose file, reference
them for interpolation or give a service `env_file: .env`. Keep ordinary Compose variable
precedence in mind when setting variables in the host shell.

## Adopt or remove a stack

Orcargo uses its ordinary stack commands for the generated files. Adopting a stack registers its
existing folder and leaves its files and data there.

Creating an image or catalogue app in the panel requires a freshly confirmed owner session.
A pasted Compose file is reviewed and approved in the terminal, where Orcargo shows its host
access and published ports.

To remove a managed app, choose **Remove app** and type its name. The background job must verify
a final backup before it removes the containers. A failed backup ends the job and leaves the
containers in place. The active stack list drops the app after successful removal, and the activity
still links to the job. Its files, backups and volumes stay on the host.
