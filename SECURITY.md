# Security

Orcargo runs commands on servers and reads their settings, so a mistake in it can matter much.

**Please do not open a public issue for a security problem.** Use
[Report a vulnerability](https://github.com/faridlab/orcargo/security/advisories/new) on GitHub: only the maintainers see it. Say
which version you use, what an attacker needs, and what they get.

You can expect a first answer within a week. We tell you when it is fixed, and name you in the release if you want that.

Only the latest release gets fixes. Before 1.0 there are no fixes for older versions.

## What counts

- The value of a setting or a secret appears in output, a log, a file others can read, or the arguments of a program.
- The web page answers or acts without its key, or for another website or another computer.
- Something in the name of a service, a log or an answer of a server makes Orcargo run a command.

`orcargo.yaml` holds commands that Orcargo runs: whoever may change that file may run commands as you. That is how it is meant to
work, just as with a Compose file.
