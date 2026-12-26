//! Built-in app definitions. Each keeps its data on a named Compose volume. The backup service
//! mounts it only when a backup or restore is run.

use std::fmt::Write as _;

use data_encoding::{BASE64URL_NOPAD, HEXLOWER};
use serde::Deserialize;

use crate::apps::Draft;
use crate::secret::{random, SealError};
use crate::settings::REDACT;

const BACKUP: &str = r#"set -eu
umask 077
mkdir -p backups
test "$(docker compose ps -a --services app)" = app
docker compose pull snapshot
if [ -n "${ORCARGO_UPDATE:-}" ]; then
  archive="backups/update-$ORCARGO_UPDATE.tar"
  if [ -s "$archive" ]; then
    printf '%s\n' "$ORCARGO_UPDATE" > backups/latest
    exit
  fi
else
  archive="$(mktemp backups/manual.XXXXXXXX)"
fi
staged="$(mktemp backups/.partial.XXXXXXXX)"
resume=false
if [ -z "${ORCARGO_UPDATE:-}" ] && [ "$(docker compose ps --status running --services app)" = app ]; then
  resume=true
fi
trap 'if "$resume"; then docker compose start app; fi' EXIT
docker compose stop app
docker compose run --rm -T --no-deps snapshot tar -C /data -cf - . > "$staged"
test -s "$staged"
mv "$staged" "$archive"
date +%s > backups/latest
if [ "${ORCARGO_FINAL_BACKUP:-0}" = 1 ]; then
  resume=false
fi
"#;

const RESTORE: &str = r#"set -eu
archive="backups/update-${ORCARGO_UPDATE:?}.tar"
test -s "$archive"
docker compose pull snapshot
docker compose run --rm -T --no-deps snapshot tar -tf - < "$archive" > /dev/null
docker compose stop app
docker compose run --rm -T --no-deps snapshot sh -ec 'find /data -mindepth 1 -maxdepth 1 -exec rm -rf -- {} +; tar -C /data -xpf -' < "$archive"
"#;

const VALKEY: &str = r#"
    entrypoint: [sh, -ec, 'umask 077; printf "appendonly yes\nrequirepass %s\n" "$$REDISCLI_AUTH" > /tmp/orcargo-valkey.conf; chown valkey /tmp/orcargo-valkey.conf; exec docker-entrypoint.sh valkey-server /tmp/orcargo-valkey.conf']
    healthcheck:
      test: [CMD-SHELL, 'test "$$(valkey-cli --raw ping)" = PONG']
      interval: 5s
"#;

#[derive(Deserialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum Recipe {
    Postgresql,
    Mariadb,
    Valkey,
    UptimeKuma,
    Gitea,
}

impl Recipe {
    pub(crate) fn generate(self) -> Result<Draft, SealError> {
        let (image, version, path, series, service, env) = match self {
            Self::Postgresql => (
                "postgres", "17.12-alpine", "/var/lib/postgresql/data", "17.*-alpine|17-alpine",
                r#"    healthcheck:
      test: [CMD-SHELL, 'pg_isready -U "$$POSTGRES_USER" -d "$$POSTGRES_DB"']
      interval: 5s
"#,
                format!("POSTGRES_USER=app\nPOSTGRES_DB=app\n{}", password("POSTGRES_PASSWORD")?),
            ),
            Self::Mariadb => (
                "mariadb", "11.4.14", "/var/lib/mysql", "11.4.*|11.4",
                "    healthcheck:\n      test: [CMD, healthcheck.sh, --connect, --innodb_initialized]\n      interval: 5s\n",
                format!("MARIADB_DATABASE=app\nMARIADB_USER=app\n{}{}",
                    password("MARIADB_PASSWORD")?, password("MARIADB_ROOT_PASSWORD")?),
            ),
            Self::Valkey => (
                "valkey/valkey", "8.0.14-alpine", "/data", "8.0.*-alpine|8.0-alpine",
                VALKEY, password("REDISCLI_AUTH")?,
            ),
            Self::UptimeKuma => (
                "louislam/uptime-kuma", "2-slim", "/app/data", "2.*-slim|2-slim",
                "    expose: [3001]\n", String::new(),
            ),
            Self::Gitea => (
                "gitea/gitea", "1.26.4", "/data", "1.26.*|1.26",
                "    expose: [3000]\n", "GITEA__server__DISABLE_SSH=true\n".into(),
            ),
        };
        let compose = format!(
            "services:\n  app:\n    image: {image}:${{APP_VERSION:?}}\n    env_file: .env\n    volumes: [data:{path}]\n{service}\n  snapshot:\n    image: busybox:1.37\n    profiles: [backup]\n    network_mode: none\n    volumes: [data:/data]\nvolumes:\n  data: {{}}\n"
        );
        let env = format!("APP_VERSION={version}\n{env}");
        Ok(Draft {
            compose,
            env,
            settings: settings(series),
        })
    }
}

fn settings(series: &str) -> String {
    let guard = format!(
        "case \"$ORCARGO_VERSION\" in {series}) ;; *) echo 'this catalogue app needs a version from the same series'; exit 1;; esac"
    );
    let start = "docker compose up -d app";
    let install = serde_json::json!([guard, start]);
    let before = serde_json::json!([guard, "docker compose pull app", BACKUP]);
    let after = serde_json::json!([start]);
    let backup = serde_json::json!(BACKUP);
    let restore = serde_json::json!([RESTORE]);
    format!(
        "    version_setting: APP_VERSION\n    install: {install}\n    update:\n      before_migrate: {before}\n      after_migrate: {after}\n    backup:\n      command: {backup}\n      last_backup_command: cat backups/latest\n      max_age: 7d\n    rollback:\n      restore_database: {restore}\n"
    )
}

fn password(name: &str) -> Result<String, SealError> {
    let value = HEXLOWER.encode(&random::<24>()?);
    let mut setting = format!("{name}={value}\n");
    let _: std::fmt::Result = writeln!(
        setting,
        "{REDACT}{}",
        BASE64URL_NOPAD.encode(value.as_bytes())
    );
    Ok(setting)
}
