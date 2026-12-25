//! The socket that the system hands `serve`.
//!
//! A `.socket` unit of systemd opens the port and keeps it; the program it starts gets the socket as
//! file number 3, and `LISTEN_PID` and `LISTEN_FDS` say so.

use std::io;
use std::net::{Ipv4Addr, SocketAddr, TcpListener};

use thiserror::Error;

/// The variables that tell of an inherited socket. No program that Orcargo starts gets them.
pub const VARIABLES: [&str; 3] = ["LISTEN_PID", "LISTEN_FDS", "LISTEN_FDNAMES"];

/// Why an inherited socket cannot be used.
#[derive(Debug, Error)]
pub enum InheritError {
    /// Not exactly one was handed over.
    #[error("the system handed over {0} sockets; `serve` takes one")]
    Count(String),
    /// It is not a TCP socket.
    #[error("cannot use the socket that the system handed over: {0}")]
    Socket(#[from] io::Error),
    /// Others than this machine can reach it.
    #[error(
        "the socket that the system handed over listens on {0}; `serve` only takes one that listens \
         on 127.0.0.1"
    )]
    Address(SocketAddr),
    /// It is not open for connections.
    #[error("the socket that the system handed over does not listen")]
    Silent,
}

/// The socket the system handed this program, if it did. A socket meant for another program, such as
/// the one that started this one, is left alone.
///
/// # Errors
/// When one was handed to this program and it cannot be served.
pub fn listener() -> Result<Option<TcpListener>, InheritError> {
    let ours =
        std::env::var("LISTEN_PID").is_ok_and(|pid| pid.parse::<u32>() == Ok(std::process::id()));
    if !ours {
        return Ok(None);
    }
    let count = std::env::var("LISTEN_FDS").unwrap_or_else(|_| "no".to_owned());
    if count != "1" {
        return Err(InheritError::Count(count));
    }
    // Also marks it so that no program that is started later keeps it open.
    let Some(listener) = listenfd::ListenFd::from_env().take_tcp_listener(0)? else {
        return Err(InheritError::Count("no".to_owned()));
    };
    check(listener).map(Some)
}

fn check(listener: TcpListener) -> Result<TcpListener, InheritError> {
    let address = listener.local_addr()?;
    if address.ip() != Ipv4Addr::LOCALHOST {
        return Err(InheritError::Address(address));
    }
    // Apple's systems cannot be asked; they do not hand sockets over in this way.
    #[cfg(not(target_vendor = "apple"))]
    if !rustix::net::sockopt::socket_acceptconn(&listener).map_err(io::Error::from)? {
        return Err(InheritError::Silent);
    }
    Ok(listener)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_socket_of_this_machine_is_taken() {
        let local = TcpListener::bind("127.0.0.1:0").unwrap();
        check(local).unwrap();
        let open = TcpListener::bind("0.0.0.0:0").unwrap();
        assert!(matches!(check(open), Err(InheritError::Address(_))));
    }
}
