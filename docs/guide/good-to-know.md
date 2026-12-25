# Good to know


- **Exit codes:** 0 when all is well, 1 when something must be fixed or a change failed, 2 when Orcargo could not
  run or changed nothing.
- **Your settings stay private.** Orcargo shows the names of settings, not their values, except the version. In messages
  of other programs it replaces the values of the env file by `[hidden]`. Not replaced: values shorter than four
  characters, and plain lowercase words such as `redis`, unless the name of the setting sounds secret (`KEY`, `PASSWORD`,
  `TOKEN` and the like). Without an `env_file` it uses the `.env` beside the Compose file.
- **An override file counts.** `compose.override.yaml` beside a Compose file with a standard name is used, as Compose
  itself does.
- **Services without a health check** show as `no check`. Add a `healthcheck` in your Compose file to do better.
- **A machine cannot report its own death.** Keep a monitor somewhere else as well.
