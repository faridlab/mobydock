//! The text of the files that `service install` writes, and reading them back. No effects here.

use std::path::{Path, PathBuf};

use super::ServiceError;

/// What every file of ours holds. A file without it is somebody else's and is left alone.
pub(super) const MARK: &str = "made by `orcargo service install`";
/// The name of the socket unit.
pub(super) const SOCKET: &str = "orcargo.socket";
/// The name of the service unit.
pub(super) const SERVICE: &str = "orcargo.service";
/// The name launchd knows it by.
pub(super) const LABEL: &str = "io.github.faridlab.orcargo";

/// What the files say.
pub(super) struct Contents<'a> {
    /// The program, by a path that stays after an upgrade.
    pub program: &'a Path,
    /// The port on 127.0.0.1.
    pub port: u16,
    /// The variables the panel starts with: `PATH`, and the few that say where things are.
    pub variables: &'a [(&'static str, String)],
}

/// A path or value that can be written into a file of the system without changing its meaning.
fn plain<'a>(text: &'a str, what: &'static str) -> Result<&'a str, ServiceError> {
    if text.chars().any(|c| c.is_control() || "\"\\$".contains(c)) {
        return Err(ServiceError::Unwritable(what));
    }
    Ok(text)
}

fn utf8<'a>(path: &'a Path, what: &'static str) -> Result<&'a str, ServiceError> {
    path.to_str().ok_or(ServiceError::Unwritable(what))
}

/// The socket unit.
pub(super) fn socket(port: u16) -> String {
    format!(
        "# {MARK}. `orcargo service remove` removes it.\n\
         # Changes here are lost at the next install; add your own with `systemctl edit`.\n\
         [Unit]\n\
         Description=The port of the Orcargo panel\n\
         \n\
         [Socket]\n\
         ListenStream=127.0.0.1:{port}\n\
         \n\
         [Install]\n\
         WantedBy=sockets.target\n"
    )
}

/// The service unit: of the whole system, or of one user.
pub(super) fn service(contents: &Contents<'_>, system: bool) -> Result<String, ServiceError> {
    // `%` would name something of systemd.
    let quoted = |text: &str, what| -> Result<String, ServiceError> {
        Ok(plain(text, what)?.replace('%', "%%"))
    };
    let program = quoted(utf8(contents.program, "the program")?, "the program")?;
    let variables = contents
        .variables
        .iter()
        .map(|(name, value)| {
            let value = quoted(value, name)?;
            Ok(format!("Environment=\"{name}={value}\"\n"))
        })
        .collect::<Result<String, ServiceError>>()?;
    let after = if system {
        "Wants=network-online.target\n\
         After=orcargo.socket network-online.target docker.service\n"
    } else {
        "After=orcargo.socket docker.service\n"
    };
    let user = if system { "User=root\n" } else { "" };
    let target = if system {
        "multi-user.target"
    } else {
        "default.target"
    };
    Ok(format!(
        "# {MARK}. `orcargo service remove` removes it.\n\
         # Changes here are lost at the next install; add your own with `systemctl edit`.\n\
         [Unit]\n\
         Description=Orcargo panel and alerts\n\
         Requires=orcargo.socket\n\
         {after}\
         # Never give up restarting: systemd closes the port of a service that it gave up on.\n\
         StartLimitIntervalSec=0\n\
         \n\
         [Service]\n\
         {user}\
         ExecStart=\"{program}\" serve --port {port}\n\
         {variables}\
         # At most one start in five seconds.\n\
         Restart=always\n\
         RestartSec=5\n\
         # A change that runs is left alone when the panel stops.\n\
         KillMode=process\n\
         # No restrictions: the commands of your settings files run from here, and do what they do in a terminal.\n\
         \n\
         [Install]\n\
         WantedBy={target}\n",
        port = contents.port,
    ))
}

const ESCAPES: [(char, &str); 3] = [('&', "&amp;"), ('<', "&lt;"), ('>', "&gt;")];

fn escape(text: &str) -> String {
    ESCAPES
        .iter()
        .fold(text.to_owned(), |text, (c, code)| text.replace(*c, code))
}

fn unescape(text: &str) -> String {
    // `&amp;` last, or `&amp;lt;` would become `<`.
    ESCAPES
        .iter()
        .rev()
        .fold(text.to_owned(), |text, (c, code)| {
            text.replace(code, &c.to_string())
        })
}

/// The file of a Mac's `LaunchAgent`.
pub(super) fn agent(contents: &Contents<'_>, log: &Path) -> Result<String, ServiceError> {
    let text = |value: &str, what| -> Result<String, ServiceError> {
        if value.chars().any(char::is_control) {
            return Err(ServiceError::Unwritable(what));
        }
        Ok(escape(value))
    };
    let program = text(utf8(contents.program, "the program")?, "the program")?;
    let log = text(utf8(log, "the log")?, "the log")?;
    let variables = contents
        .variables
        .iter()
        .map(|(name, value)| {
            let value = text(value, name)?;
            Ok(format!(
                "        <key>{name}</key>\n        <string>{value}</string>\n"
            ))
        })
        .collect::<Result<String, ServiceError>>()?;
    Ok(format!(
        r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<!-- {MARK}. `orcargo service remove` removes it. Changes here are lost at the next install. -->
<plist version="1.0">
<dict>
    <key>Label</key>
    <string>{LABEL}</string>
    <key>ProgramArguments</key>
    <array>
        <string>{program}</string>
        <string>serve</string>
        <string>--port</string>
        <string>{port}</string>
    </array>
    <key>EnvironmentVariables</key>
    <dict>
{variables}    </dict>
    <key>RunAtLoad</key>
    <true/>
    <key>KeepAlive</key>
    <true/>
    <key>ThrottleInterval</key>
    <integer>5</integer>
    <!-- A change that runs is left alone when the panel stops. -->
    <key>AbandonProcessGroup</key>
    <true/>
    <key>StandardOutPath</key>
    <string>{log}</string>
    <key>StandardErrorPath</key>
    <string>{log}</string>
</dict>
</plist>
"#,
        port = contents.port,
    ))
}

/// The port that a file of ours names.
pub(super) fn port_of(text: &str) -> Option<u16> {
    if let Some(port) = text
        .lines()
        .find_map(|line| line.strip_prefix("ListenStream=127.0.0.1:"))
    {
        return port.parse().ok();
    }
    let (_, after) = text.split_once("<string>--port</string>")?;
    let (_, value) = after.split_once("<string>")?;
    value.split_once("</string>")?.0.parse().ok()
}

/// The value that a service unit or an agent of ours gives a variable.
pub(super) fn variable_of(text: &str, name: &str) -> Option<String> {
    let unit = format!("Environment=\"{name}=");
    if let Some(line) = text.lines().find_map(|line| line.strip_prefix(&unit)) {
        return Some(line.strip_suffix('"')?.replace("%%", "%"));
    }
    let (_, after) = text.split_once(&format!("<key>{name}</key>"))?;
    let (_, value) = after.split_once("<string>")?;
    Some(unescape(value.split_once("</string>")?.0))
}

/// The program that a service unit or an agent of ours starts.
pub(super) fn program_of(text: &str) -> Option<PathBuf> {
    if let Some(line) = text
        .lines()
        .find_map(|line| line.strip_prefix("ExecStart=\""))
    {
        return Some(line.split_once('"')?.0.replace("%%", "%").into());
    }
    let (_, after) = text.split_once("<key>ProgramArguments</key>")?;
    let (_, value) = after.split_once("<string>")?;
    Some(unescape(value.split_once("</string>")?.0).into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_is_written_is_read_back() {
        let program = Path::new("/opt/my tools/a&b <%>/orcargo");
        let contents = Contents {
            program,
            port: 8123,
            variables: &[("PATH", "/usr/bin".to_owned())],
        };
        let unit = service(&contents, true).unwrap();
        assert_eq!(program_of(&unit).unwrap(), program);
        assert_eq!(variable_of(&unit, "PATH").unwrap(), "/usr/bin");
        assert_eq!(port_of(&socket(8123)), Some(8123));
        let agent = agent(&contents, Path::new("/tmp/log")).unwrap();
        assert_eq!(program_of(&agent).unwrap(), program);
        assert_eq!(port_of(&agent), Some(8123));
        assert_eq!(variable_of(&agent, "PATH").unwrap(), "/usr/bin");
    }

    #[test]
    fn what_would_change_the_meaning_of_a_unit_is_refused() {
        for bad in ["/a\nExecStart=/bin/x", "/a\"b", "/a$b", "/a\\b"] {
            let contents = Contents {
                program: Path::new(bad),
                port: 1,
                variables: &[],
            };
            assert!(service(&contents, true).is_err(), "{bad:?}");
        }
    }
}
