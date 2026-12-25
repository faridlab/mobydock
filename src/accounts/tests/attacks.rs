//! What a stranger, or somebody with a little access, tries against a running panel: to keep others
//! out, or to learn more than they may. Asked over real connections only.

use std::fmt::Write as _;
use std::io::Write as _;
use std::net::TcpStream;
use std::time::Duration;

use serde_json::{json, Value};

use super::{Member, World, PASSWORD};
use crate::asker::Role::{Admin, Operator};

/// Asks for a large answer and reads none of it, so that the server cannot finish writing it.
fn unread(world: &World, bearer: &str) -> TcpStream {
    let mut stream = TcpStream::connect(("127.0.0.1", world.server.port)).unwrap();
    // So that the system keeps little of the answer for it.
    rustix::net::sockopt::set_socket_recv_buffer_size(&stream, 4096).unwrap();
    write!(
        stream,
        "GET /api/v1/stacks/0/history HTTP/1.1\r\nHost: 127.0.0.1\r\n\
         Authorization: Bearer {bearer}\r\n\r\n"
    )
    .unwrap();
    stream
}

/// Waits until the server writes each of these answers. Their work is over then, and what still holds
/// a place is the answer that nobody reads.
fn being_written(streams: Vec<TcpStream>) -> Vec<TcpStream> {
    for stream in &streams {
        stream
            .set_read_timeout(Some(Duration::from_secs(30)))
            .unwrap();
        assert_eq!(stream.peek(&mut [0]).unwrap(), 1);
    }
    streams
}

/// A history whose newest changes are far larger together than what the system keeps for a
/// connection.
fn large_history(world: &World) {
    let message = "x".repeat(200 * 1024);
    let mut text = String::new();
    for time in 0..60 {
        writeln!(
            text,
            r#"{{"event":"started","time":{time},"kind":"update","from":"1.0","to":"1.1","first":{time},"before":null}}"#
        )
        .unwrap();
        writeln!(
            text,
            r#"{{"event":"finished","time":{time},"ending":"failed","message":"{message}"}}"#
        )
        .unwrap();
    }
    let folder = world.folder.0.join(".orcargo/dev");
    std::fs::create_dir_all(&folder).unwrap();
    std::fs::write(folder.join("history.jsonl"), text).unwrap();
}

/// Sends a whole request and does not wait for the answer.
fn sent(world: &World, path: &str, body: &str) -> TcpStream {
    let mut stream = TcpStream::connect(("127.0.0.1", world.server.port)).unwrap();
    write!(
        stream,
        "POST /api/v1/{path} HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: application/json\r\n\
         Content-Length: {}\r\n\r\n{body}",
        body.len()
    )
    .unwrap();
    stream
}

/// Holds the database for writing, so that whatever writes waits.
fn write_lock(world: &World) -> rusqlite::Connection {
    let database =
        rusqlite::Connection::open(world.folder.data().join(crate::store::DATABASE)).unwrap();
    database.execute_batch("BEGIN IMMEDIATE").unwrap();
    database
}

fn a_moment() {
    std::thread::sleep(Duration::from_millis(300));
}

#[test]
fn one_person_holds_8_places_until_the_answers_are_written_and_their_keys_4_of_them() {
    let world = World::empty();
    let ann = world.owner("ann");
    let bob = world.add(&ann, "bob", Admin);
    let (key, _) = world.key(&ann, Operator);
    let (other, _) = world.key(&ann, Operator);
    large_history(&world);
    // All keys of one person together.
    let by_keys = being_written(
        (0..4)
            .map(|number| unread(&world, if number % 2 == 0 { &key } else { &other }))
            .collect(),
    );
    let refused = world.send("GET", "stacks", Some(&other), "");
    assert_eq!(refused.status, 429, "{}", refused.body);
    assert_eq!(refused.retry_after(), Some(1));
    // Who is signed in as that person still has the rest.
    assert_eq!(world.send("GET", "me", Some(&ann.token), "").status, 200);
    let by_session = being_written((0..4).map(|_| unread(&world, &ann.token)).collect());
    let refused = world.send("GET", "me", Some(&ann.token), "");
    assert_eq!(refused.status, 429, "{}", refused.body);
    // Others are served.
    assert_eq!(world.send("GET", "me", Some(&bob.token), "").status, 200);
    drop((by_keys, by_session));
    a_moment();
    assert_eq!(world.send("GET", "me", Some(&ann.token), "").status, 200);
}

#[test]
fn the_history_and_what_a_change_showed_are_answered_in_parts() {
    let world = World::empty();
    let ann = world.owner("ann");
    large_history(&world);
    let page = world
        .send("GET", "stacks/0/history", Some(&ann.token), "")
        .json();
    let attempts = page["attempts"].as_array().unwrap();
    assert_eq!(attempts.len(), 50);
    assert_eq!(
        (
            &attempts[0]["started"],
            &attempts[49]["started"],
            &page["next"]
        ),
        (&json!(10), &json!(59), &json!(10))
    );
    let older = world
        .send("GET", "stacks/0/history?before=10", Some(&ann.token), "")
        .json();
    assert_eq!(older["attempts"].as_array().unwrap().len(), 10);
    assert_eq!(older["next"], Value::Null);

    std::fs::create_dir_all(world.folder.0.join(".orcargo/dev/jobs")).unwrap();
    let mut text = concat!(r#"{"event":"started","time":7,"title":"Restart"}"#, "\n").to_owned();
    for number in 0..100 {
        let line = format!("{number:03}{}", "x".repeat(10 * 1024));
        writeln!(text, r#"{{"event":"line","text":"{line}"}}"#).unwrap();
    }
    std::fs::write(world.folder.0.join(".orcargo/dev/jobs/1.jsonl"), text).unwrap();
    let reply = world.send("GET", "stacks/0/job?id=1", Some(&ann.token), "");
    let job = reply.json();
    let lines = job["lines"].as_array().unwrap();
    assert!(reply.body.len() < 300 * 1024, "{}", reply.body.len());
    assert_eq!(job["next"], 100);
    assert_eq!(job["left_out"].as_u64().unwrap() + lines.len() as u64, 100);
    assert!(lines.last().unwrap().as_str().unwrap().starts_with("099"));
}

#[test]
fn a_flood_of_one_address_for_nobody_stops_no_other_one() {
    let world = World::empty();
    let ann = world.owner("ann");
    let invited = world.ok(
        "POST",
        "people",
        &ann,
        &json!({ "name": "vic", "role": "viewer" }),
    );
    let lock = write_lock(&world);
    let junk = json!({ "code": "a".repeat(43) }).to_string();
    let held: Vec<TcpStream> = (0..8).map(|_| sent(&world, "link/look", &junk)).collect();
    a_moment();
    // Hello needs neither a place among them nor the database, once there are people.
    assert_eq!(world.send("GET", "hello", None, "").status, 200);
    let more = world.send("POST", "link/look", None, &junk);
    assert_eq!(more.status, 503, "{}", more.body);
    assert_eq!(more.retry_after(), Some(1));
    // Who brings a link that waits is not a stranger.
    let release = std::thread::spawn(move || {
        a_moment();
        lock.execute_batch("ROLLBACK").unwrap();
    });
    let body = json!({ "code": invited["code"], "password": PASSWORD }).to_string();
    let used = world.send("POST", "link", None, &body);
    assert_eq!(used.status, 200, "{}", used.body);
    release.join().unwrap();
    drop(held);
}

#[test]
fn who_cannot_be_looked_up_is_told_to_try_again_not_to_sign_in() {
    let world = World::empty();
    let ann = world.owner("ann");
    let database = world.folder.data().join(crate::store::DATABASE);
    let aside = world.folder.data().join("aside");
    std::fs::rename(&database, &aside).unwrap();
    let reply = world.send("GET", "me", Some(&ann.token), "");
    // What has not the shape of a token is nobody's, and needs no database to say so.
    let shapeless = world.send("GET", "me", Some("orc_short"), "");
    std::fs::rename(&aside, &database).unwrap();
    assert_eq!(reply.status, 503, "{}", reply.body);
    assert_eq!(reply.retry_after(), Some(1));
    assert_eq!(shapeless.status, 401);
}

#[test]
fn a_list_in_place_of_an_object_is_refused() {
    let world = World::empty();
    let ann = world.owner("ann");
    let body = json!(["ann", PASSWORD, null, null]).to_string();
    assert_eq!(world.send("POST", "session", None, &body).status, 400);
    let body = json!([PASSWORD, null]).to_string();
    assert_eq!(
        world
            .send("POST", "me/confirm", Some(&ann.token), &body)
            .status,
        400
    );
}

#[test]
fn a_key_reads_no_name_of_anybody_but_its_own_person() {
    let world = World::empty();
    let ann: Member = world.owner("annabel");
    let opal = world.add(&ann, "opalina", Operator);
    let oto = world.add(&ann, "otokar", Operator);
    let (mine, _) = world.key(&opal, Operator);
    let start = json!({ "do": "start_all" }).to_string();
    // One change by a signed-in person, one by the key.
    for who in [&oto.token, &mine] {
        let reply = world.send("POST", "stacks/0/act", Some(who), &start);
        assert_eq!(reply.status, 200, "{}", reply.body);
        a_moment();
    }
    std::fs::write(
        world.folder.0.join(".orcargo/dev/history.jsonl"),
        concat!(
            r#"{"event":"started","time":100,"kind":"update","from":"1.0","to":"1.1","first":100,"#,
            r#""before":null,"by":{"kind":"terminal","user":"rootuser"}}"#,
            "\n"
        ),
    )
    .unwrap();
    for path in [
        "activity",
        "stacks",
        "stacks/0/jobs",
        "stacks/0/job?id=1",
        "stacks/0/history",
        "stacks/0/status",
        "problems",
    ] {
        let reply = world.send("GET", path, Some(&mine), "");
        assert_eq!(reply.status, 200, "{path}: {}", reply.body);
        for name in ["annabel", "otokar", "rootuser"] {
            assert!(!reply.body.contains(name), "{path}: {}", reply.body);
        }
    }
    // Its own changes are still recognisable to it, and a person still reads the names.
    let activity = world.send("GET", "activity", Some(&mine), "").json();
    let by: Vec<&Value> = activity["entries"]
        .as_array()
        .unwrap()
        .iter()
        .map(|entry| &entry["by"])
        .collect();
    assert!(
        by.iter()
            .any(|by| by["kind"] == "key" && by["person"] == "opalina" && by["name"] == "ci"),
        "{activity}"
    );
    assert!(
        by.iter()
            .any(|by| by["kind"] == "person" && by["id"] == oto.id && by["name"] == ""),
        "{activity}"
    );
    let seen = world.send("GET", "activity", Some(&opal.token), "");
    assert!(seen.body.contains("otokar"), "{}", seen.body);
}

#[test]
fn a_change_that_is_over_is_read_from_its_file_once() {
    let world = World::empty();
    let ann = world.owner("ann");
    std::fs::create_dir_all(world.folder.0.join(".orcargo/dev/jobs")).unwrap();
    let file = world.folder.0.join(".orcargo/dev/jobs/1.jsonl");
    std::fs::write(
        &file,
        concat!(
            r#"{"event":"started","time":7,"title":"Restart"}"#,
            "\n",
            r#"{"event":"ended","time":8,"problem":null}"#,
            "\n"
        ),
    )
    .unwrap();
    let titles = || {
        let reply = world.send("GET", "activity", Some(&ann.token), "");
        assert_eq!(reply.status, 200, "{}", reply.body);
        reply.body.matches("Restart").count()
    };
    assert_eq!(titles(), 1);
    // Of the same size and time, so what was read once is taken; the text is not looked at again.
    let when = std::fs::metadata(&file).unwrap().modified().unwrap();
    let text = std::fs::read_to_string(&file)
        .unwrap()
        .replace("Restart", "Another");
    std::fs::write(&file, text).unwrap();
    std::fs::File::options()
        .write(true)
        .open(&file)
        .unwrap()
        .set_modified(when)
        .unwrap();
    assert_eq!(titles(), 1);
    // A file that changed is read again.
    let mut text = std::fs::read_to_string(&file).unwrap();
    text.push('\n');
    std::fs::write(&file, text).unwrap();
    assert_eq!(titles(), 0);
}
