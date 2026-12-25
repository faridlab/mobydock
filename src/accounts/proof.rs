//! How a command in the terminal knows that the panel itself, and no other program, listens on a
//! port before it shows a link that lets somebody in.
//!
//! At every start `serve` writes a new random key into the data folder, which only its owner reads.
//! The command sends a random challenge, and the panel answers with HMAC-SHA-256, under that key,
//! of its own port and the challenge. Another program on the port does not have the key. It cannot
//! pass the question on to a panel that listens elsewhere either, because that one signs its own
//! port, not the one that was asked.

use std::io::{Read as _, Write as _};
use std::net::{Ipv4Addr, SocketAddr, TcpStream};
use std::path::{Path, PathBuf};
use std::time::Duration;

use data_encoding::BASE64URL_NOPAD;
use hmac::{Hmac, KeyInit as _, Mac as _};
use serde::{Deserialize, Serialize};
use sha2::Sha256;

use crate::http::{Key, KeyError};
use crate::secret;

/// The random bytes of a challenge.
const CHALLENGE: usize = 32;
/// How long the panel may take.
const PATIENCE: Duration = Duration::from_secs(5);
/// The most that is read of an answer.
const LARGEST: u64 = 4 * 1024;

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Challenge {
    pub(super) challenge: String,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Proof {
    pub(super) proof: String,
}

fn file(data: &Path, port: u16) -> PathBuf {
    data.join(format!("panel-{port}.key"))
}

fn signed(key: &str, port: u16, challenge: &[u8]) -> Option<Hmac<Sha256>> {
    let mut mac = Hmac::<Sha256>::new_from_slice(key.as_bytes()).ok()?;
    mac.update(b"orcargo panel on port ");
    mac.update(port.to_string().as_bytes());
    mac.update(b"\0");
    mac.update(challenge);
    Some(mac)
}

/// The side of the panel.
pub(super) struct Prover {
    key: Key,
    port: u16,
}

impl Prover {
    pub(super) fn fresh(data: &Path, port: u16) -> Result<Self, KeyError> {
        Ok(Self {
            key: Key::fresh(&file(data, port))?,
            port,
        })
    }

    pub(super) fn port(&self) -> u16 {
        self.port
    }

    /// The answer to a challenge; nothing when that is not one.
    pub(super) fn answer(&self, asked: &Challenge) -> Option<Proof> {
        let challenge = BASE64URL_NOPAD.decode(asked.challenge.as_bytes()).ok()?;
        if challenge.len() != CHALLENGE {
            return None;
        }
        let mac = signed(self.key.text(), self.port, &challenge)?;
        Some(Proof {
            proof: BASE64URL_NOPAD.encode(&mac.finalize().into_bytes()),
        })
    }
}

/// Whether the panel of this data folder listens on this port of this machine.
#[must_use]
pub fn answers(data: &Path, port: u16) -> bool {
    ask(data, port).is_some()
}

fn ask(data: &Path, port: u16) -> Option<()> {
    let key = std::fs::read_to_string(file(data, port)).ok()?;
    let challenge = secret::random::<CHALLENGE>().ok()?;
    let body = serde_json::to_string(&Challenge {
        challenge: BASE64URL_NOPAD.encode(&challenge),
    })
    .ok()?;
    let address = SocketAddr::from((Ipv4Addr::LOCALHOST, port));
    let mut stream = TcpStream::connect_timeout(&address, PATIENCE).ok()?;
    stream.set_read_timeout(Some(PATIENCE)).ok()?;
    stream.set_write_timeout(Some(PATIENCE)).ok()?;
    write!(
        stream,
        "POST /api/v1/proof HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nContent-Type: application/json\r\n\
         Content-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    )
    .ok()?;
    let mut answer = String::new();
    stream.take(LARGEST).read_to_string(&mut answer).ok()?;
    let (head, body) = answer.split_once("\r\n\r\n")?;
    if !head.starts_with("HTTP/1.1 200 ") {
        return None;
    }
    let proof: Proof = serde_json::from_str(body).ok()?;
    let proof = BASE64URL_NOPAD.decode(proof.proof.as_bytes()).ok()?;
    signed(key.trim(), port, &challenge)?
        .verify_slice(&proof)
        .ok()
}
