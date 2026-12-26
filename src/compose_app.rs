//! A Compose document and the host access to review before giving it to Docker.

use std::fmt::Write as _;
use std::time::Duration;

use serde_json::{Map, Value};
use thiserror::Error;

use crate::machine::Machine;

/// The size limit for a pasted Compose document, in bytes.
pub const MAX_BYTES: u64 = 128 * 1024;

/// Why the document cannot be used to make a managed stack.
#[derive(Debug, Error)]
pub enum ImportError {
    /// The input was not a Compose document.
    #[error("give a single Compose document with a services map")]
    Document,
    /// The document uses another file or a host-side program.
    #[error(
        "the Compose document uses `{0}`; use a self-contained file or adopt the existing stack"
    )]
    Dependency(&'static str),
    /// Docker Compose did not accept the resulting document.
    #[error("Docker Compose could not validate the document")]
    Compose,
}

/// The document that will be written, and what its services ask of the host.
pub struct Preview {
    compose: String,
    effects: String,
}

impl Preview {
    /// Reads a single document. The same parsed document is used for the preview and for Compose,
    /// so YAML aliases and quoting cannot cause it to review a different mapping.
    ///
    /// # Errors
    /// When the document is malformed or needs other files.
    pub fn parse(document: &str) -> Result<Self, ImportError> {
        if u64::try_from(document.len()).map_or(true, |size| size > MAX_BYTES) {
            return Err(ImportError::Document);
        }
        let mut compose: Map<String, Value> =
            serde_saphyr::from_str(document).map_err(|_| ImportError::Document)?;
        if compose.contains_key("include") {
            return Err(ImportError::Dependency("include"));
        }
        // Compose derives the project name from the app's unique folder.
        compose.remove("name");
        let services = compose
            .get("services")
            .and_then(Value::as_object)
            .filter(|services| !services.is_empty())
            .ok_or(ImportError::Document)?;
        let mut effects = String::new();
        for (name, service) in services {
            if name.is_empty()
                || !name
                    .bytes()
                    .all(|byte| byte.is_ascii_alphanumeric() || b"_.-".contains(&byte))
            {
                return Err(ImportError::Document);
            }
            let service = service.as_object().ok_or(ImportError::Document)?;
            note_service(&mut effects, name, service)?;
        }
        for section in ["configs", "secrets", "networks", "volumes"] {
            if let Some(resources) = compose.get(section).and_then(Value::as_object) {
                note_resources(&mut effects, section, resources)?;
            }
        }
        let compose = serde_json::to_string_pretty(&compose).map_err(|_| ImportError::Document)?;
        Ok(Self { compose, effects })
    }

    /// The canonical Compose document, which can hold values of settings.
    #[must_use]
    pub fn document(&self) -> &str {
        &self.compose
    }

    /// The host access declared by the services and shared resources.
    #[must_use]
    pub fn effects(&self) -> &str {
        &self.effects
    }

    /// Lets Compose check the structure after the person has approved the preview. Program
    /// output is withheld because an error can quote the document.
    ///
    /// # Errors
    /// When Compose could not validate the document.
    pub fn verify(&self, machine: &dyn Machine) -> Result<(), ImportError> {
        let output = machine
            .feed(
                "docker",
                &[
                    "compose",
                    "--env-file",
                    "/dev/null",
                    "--project-name",
                    "orcargo-preview",
                    "-f",
                    "-",
                    "config",
                    "--quiet",
                    "--no-interpolate",
                    "--no-env-resolution",
                ],
                self.document(),
                Duration::from_secs(30),
            )
            .map_err(|_| ImportError::Compose)?;
        if output.success {
            Ok(())
        } else {
            Err(ImportError::Compose)
        }
    }
}

fn note_service(
    effects: &mut String,
    name: &str,
    service: &Map<String, Value>,
) -> Result<(), ImportError> {
    for field in ["build", "extends", "label_file", "provider"] {
        if service.contains_key(field) {
            return Err(ImportError::Dependency(field));
        }
    }
    if service
        .get("env_file")
        .is_some_and(|value| value.as_str() != Some(".env"))
    {
        return Err(ImportError::Dependency("env_file"));
    }
    if let Some(ports) = service.get("ports").and_then(Value::as_array) {
        for port in ports {
            let detail = published(port);
            let _: std::fmt::Result = writeln!(effects, "  {name}: published port {detail}");
        }
    }
    for (field, effect) in [
        ("privileged", "privileged container"),
        ("cap_add", "added capabilities"),
        ("security_opt", "container security options"),
        ("devices", "host devices"),
        ("device_cgroup_rules", "device permissions"),
        ("gpus", "host GPUs"),
        ("use_api_socket", "Docker API socket and host credentials"),
        ("credential_spec", "host credential specification"),
        ("logging", "explicit log driver"),
        ("network_mode", "explicit network namespace"),
        ("pid", "explicit process namespace"),
        ("ipc", "explicit IPC namespace"),
        ("uts", "explicit hostname namespace"),
        ("userns_mode", "explicit user namespace"),
        ("cgroup", "explicit control group namespace"),
        ("cgroup_parent", "explicit parent control group"),
        ("volumes_from", "mounts from other containers"),
        ("external_links", "links to other containers"),
        ("container_name", "explicit Docker container name"),
        ("develop", "host-side file watching"),
        ("post_start", "startup hooks"),
        ("pre_stop", "shutdown hooks"),
    ] {
        if service
            .get(field)
            .is_some_and(|value| !value.is_null() && value.as_bool() != Some(false))
        {
            let _: std::fmt::Result = writeln!(effects, "  {name}: {effect}");
        }
    }
    if service
        .get("deploy")
        .and_then(|deploy| deploy.pointer("/resources/reservations/devices"))
        .and_then(Value::as_array)
        .is_some_and(|devices| !devices.is_empty())
    {
        let _: std::fmt::Result = writeln!(effects, "  {name}: reserved host devices");
    }
    if service
        .get("volumes")
        .and_then(Value::as_array)
        .is_some_and(|mounts| mounts.iter().any(host_mount))
    {
        let _: std::fmt::Result = writeln!(
            effects,
            "  {name}: host mounts or mount sources that need review"
        );
    }
    Ok(())
}

fn published(port: &Value) -> String {
    let short = port.as_str().filter(|port| {
        port.bytes()
            .all(|byte| byte.is_ascii_hexdigit() || b":.[]/-tcpu".contains(&byte))
    });
    if let Some(short) = short {
        return short.to_owned();
    }
    if let Some(port) = port.as_u64() {
        return format!("to container port {port}, with the host port assigned by Docker");
    }
    if let Some(target) = port.get("target").and_then(Value::as_u64) {
        return format!("to container port {target}, with host settings from the document");
    }
    "with settings from the document".to_owned()
}

fn host_mount(value: &Value) -> bool {
    if let Some(short) = value.as_str() {
        return short.split_once(':').is_some_and(|(source, _)| {
            !source
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || b"_.-".contains(&byte))
                || source.starts_with('.')
        });
    }
    !matches!(
        value.get("type").and_then(Value::as_str),
        Some("volume" | "tmpfs")
    )
}

fn note_resources(
    effects: &mut String,
    section: &str,
    resources: &Map<String, Value>,
) -> Result<(), ImportError> {
    for resource in resources.values().filter_map(Value::as_object) {
        if resource.contains_key("file") {
            return Err(ImportError::Dependency("file"));
        }
        if ["external", "driver_opts", "driver", "name", "environment"]
            .iter()
            .any(|field| resource.contains_key(*field))
        {
            let _: std::fmt::Result = writeln!(
                effects,
                "  {section}: explicitly shared, named or host-provided resource"
            );
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn previews_the_docker_api_socket_and_reserved_devices() {
        let preview = Preview::parse(
            "services:\n  app:\n    image: example\n    use_api_socket: true\n    deploy:\n      resources:\n        reservations:\n          devices: [{capabilities: [gpu]}]\n  other:\n    image: example\n    use_api_socket: false\n",
        )
        .unwrap();
        assert!(preview
            .effects()
            .contains("app: Docker API socket and host credentials"));
        assert!(preview.effects().contains("app: reserved host devices"));
        assert!(!preview.effects().contains("other:"));
    }
}
