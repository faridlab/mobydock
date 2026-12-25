//! The program itself takes over a socket that another program opened, as systemd does.

#![allow(clippy::unwrap_used, reason = "a panic here is the failure report")]

use std::io::{BufRead as _, BufReader, Read as _, Write as _};
use std::net::{TcpListener, TcpStream};
use std::os::fd::OwnedFd;
use std::process::{Command, Stdio};

fn data(name: &str) -> std::path::PathBuf {
    std::env::temp_dir().join(format!("orcargo-inherit-{}-{name}", std::process::id()))
}

/// Starts `serve` with `socket` as file number 3, told as systemd tells it. The shell keeps its
/// process number when it becomes the program.
fn serve(socket: &TcpListener, name: &str) -> std::process::Child {
    Command::new("sh")
        .args([
            "-c",
            "exec 3<&0 </dev/null; LISTEN_PID=$$ LISTEN_FDS=1 exec \"$0\" serve --port 1",
            env!("CARGO_BIN_EXE_orcargo"),
        ])
        .env("ORCARGO_DATA", data(name))
        .stdin(Stdio::from(OwnedFd::from(socket.try_clone().unwrap())))
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap()
}

#[test]
fn serve_answers_on_the_socket_it_was_handed() {
    let socket = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = socket.local_addr().unwrap().port();
    let mut child = serve(&socket, "answers");
    let mut said = String::new();
    BufReader::new(child.stdout.take().unwrap())
        .read_line(&mut said)
        .unwrap();
    assert!(
        said.starts_with(&format!("http://127.0.0.1:{port},")),
        "{said}"
    );
    let mut stream = TcpStream::connect(("127.0.0.1", port)).unwrap();
    write!(
        stream,
        "GET /api/v1/stacks HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n"
    )
    .unwrap();
    let mut answer = String::new();
    stream.read_to_string(&mut answer).unwrap();
    child.kill().unwrap();
    child.wait().unwrap();
    drop(std::fs::remove_dir_all(data("answers")));
    assert!(answer.starts_with("HTTP/1.1 401 "), "{answer}");
}

#[test]
fn serve_refuses_a_socket_that_others_can_reach() {
    let socket = TcpListener::bind("0.0.0.0:0").unwrap();
    let output = serve(&socket, "refuses").wait_with_output().unwrap();
    assert_eq!(output.status.code(), Some(2));
    let said = String::from_utf8(output.stderr).unwrap();
    assert!(
        said.contains("only takes one that listens on 127.0.0.1"),
        "{said}"
    );
}
