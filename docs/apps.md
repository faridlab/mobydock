# Apps made by Orcargo

The image, Compose and catalogue sources make the same kind of stack. The panel seals the
generated documents in its store and writes `compose.yaml`, `.env` and `orcargo.yaml` in a private
folder under its data folder. The folder receives a fresh name, independent of the name shown in
the list. The stack appears in the list and activity once the three files have been written.

Copy the three files together to a private folder on another Docker host. From that folder,
`docker compose up` starts the app. Copy any attached data separately. Keep the files private
because both Compose and dotenv can hold secrets.

Orcargo uses its ordinary stack commands for the generated files. Adopting a stack registers its
existing folder and leaves its files and data there.

Creating an image or catalogue app in the panel requires a freshly confirmed owner session.
A pasted Compose file is reviewed and approved in the terminal, where Orcargo will show its host
access and published ports before it runs. The removal flow takes a final backup first and keeps
the files, backups and volumes.
