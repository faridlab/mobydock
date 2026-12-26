//! Signing in and what follows, the start of the panel, the activity, and a flood of strangers.

use std::io::{Read as _, Write as _};
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, Arc, Barrier};
use std::time::Duration;

use serde_json::{json, Value};

use super::{send, Folder, Member, World, OTHER, PASSWORD, T};
use crate::accounts::Accounts;
use crate::asker::Asker;
use crate::asker::Role::{Admin, Operator, Viewer};
use crate::job::Jobs;
use crate::people::Gate;
use crate::{serve, store};

const WRONG: &str = "not the password at all";

/// A sign-in as it is sent.
fn sign_in(world: &World, body: &Value) -> super::Reply {
    world.send("POST", "session", None, &body.to_string())
}

fn status(world: &World, who: &Member) -> u16 {
    world.send("GET", "me", Some(&who.token), "").status
}

#[test]
fn a_sign_in_with_and_without_a_code_and_a_sign_out() {
    let world = World::empty();
    let hello = |world: &World| world.send("GET", "hello", None, "").json();
    assert_eq!(hello(&world), json!({ "mode": "people", "setup": true }));
    let ann = world.owner("ann");
    assert_eq!(hello(&world), json!({ "mode": "people", "setup": false }));
    let ask = json!({ "name": "Ann", "password": PASSWORD });
    let signed = sign_in(&world, &ask);
    assert_eq!(signed.status, 200, "{}", signed.body);
    let again = world.member(signed.json()["token"].as_str().unwrap());
    let secret = world.authenticator(&ann);
    // Setting it up ended the other session.
    assert_eq!(status(&world, &again), 401);
    let needs = sign_in(&world, &ask);
    assert_eq!(needs.json(), json!({ "needs": "code" }));
    // Only a later step counts than the one that set it up.
    world.pass(30);
    let device = signed.json()["device"].clone();
    let code = world.code(&secret);
    let ask = json!({ "name": "ann", "password": PASSWORD, "code": code, "device": device });
    let signed = sign_in(&world, &ask);
    assert_eq!(signed.status, 200, "{}", signed.body);
    let used = sign_in(&world, &ask);
    assert_eq!(used.status, 401, "a code counts once");
    let other = world.member(signed.json()["token"].as_str().unwrap());
    world.ok("DELETE", "session", &other, &Value::Null);
    assert_eq!(status(&world, &other), 401);
    assert_eq!(status(&world, &ann), 200);
}

#[test]
fn wrong_passwords_wait_and_retry_after_says_how_long() {
    let world = World::empty();
    world.owner("ann");
    // A name that nobody has waits in the same way.
    for name in ["ann", "nobody"] {
        let wrong = json!({ "name": name, "password": WRONG });
        for _ in 0..5 {
            assert_eq!(sign_in(&world, &wrong).status, 401);
        }
        for wait in [1, 2, 4] {
            let early = sign_in(&world, &wrong);
            assert_eq!((early.status, early.retry_after()), (429, Some(wait)));
            world.pass(wait - 1);
            assert_eq!(sign_in(&world, &wrong).retry_after(), Some(1));
            world.pass(1);
            assert_eq!(sign_in(&world, &wrong).status, 401, "it was true");
        }
    }
}

#[test]
fn a_change_of_the_password_ends_the_other_sessions() {
    let world = World::empty();
    let ann = world.owner("ann");
    let signed = sign_in(&world, &json!({ "name": "ann", "password": PASSWORD }));
    let other = world.member(signed.json()["token"].as_str().unwrap());
    let body = json!({ "old": WRONG, "new": OTHER }).to_string();
    let wrong = world.send("POST", "me/password", Some(&ann.token), &body);
    assert_eq!(wrong.status, 403, "who is signed in keeps the session");
    let (key, _) = world.key(&ann, Viewer);
    let body = json!({ "old": PASSWORD, "new": OTHER });
    let changed = world.ok("POST", "me/password", &ann, &body);
    assert_eq!(changed["keys"].as_array().unwrap().len(), 1);
    assert_eq!(status(&world, &other), 401);
    assert_eq!(status(&world, &ann), 200);
    let stacks = world.send("GET", "stacks", Some(&key), "");
    assert_eq!(stacks.status, 200);
    let old = sign_in(&world, &json!({ "name": "ann", "password": PASSWORD }));
    assert_eq!(old.status, 401);
}

#[test]
fn the_setup_link_used_twice_at_the_same_moment_makes_one_owner() {
    let world = World::empty();
    let link = world.accounts.first_link(None).unwrap().unwrap();
    let (_, code) = link.expose().split_once("#setup=").unwrap();
    let barrier = Barrier::new(2);
    let port = world.server.port;
    let statuses: Vec<u16> = std::thread::scope(|scope| {
        let threads: Vec<_> = ["ann", "bob"]
            .map(|name| {
                let barrier = &barrier;
                scope.spawn(move || {
                    let body = json!({ "code": code, "name": name, "password": PASSWORD });
                    barrier.wait();
                    send(port, "POST", "setup", None, &body.to_string()).status
                })
            })
            .into_iter()
            .collect();
        threads.into_iter().map(|t| t.join().unwrap()).collect()
    });
    let mut sorted = statuses.clone();
    sorted.sort_unstable();
    assert_eq!(sorted, [200, 410], "{statuses:?}");
    assert!(world.accounts.first_link(None).unwrap().is_none());
}

#[test]
fn an_owner_without_an_authenticator_cannot_require_one() {
    let world = World::empty();
    let ann = world.owner("ann");
    let bob = world.add(&ann, "bob", Operator);
    world.key(&bob, Viewer);
    let body = json!({ "authenticator_required": true });
    let refused = world.send("PATCH", "settings", Some(&ann.token), &body.to_string());
    assert_eq!(refused.status, 409);
    assert!(refused.body.contains("of your own"), "{}", refused.body);
    world.authenticator(&ann);
    assert_eq!(
        world.ok("GET", "settings", &ann, &Value::Null),
        json!({ "authenticator_required": false, "would_stop": { "people": 1, "keys": 1 } })
    );
    assert_eq!(
        world.ok("PATCH", "settings", &ann, &body),
        json!({ "stopped": { "people": 1, "keys": 1 } })
    );
}

fn says_hello(port: u16) -> bool {
    let Ok(mut stream) = TcpStream::connect(("127.0.0.1", port)) else {
        return false;
    };
    let _ = stream.set_read_timeout(Some(Duration::from_millis(100)));
    let mut answer = String::new();
    write!(
        stream,
        "GET /api/v1/hello HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n"
    )
    .is_ok()
        && stream.read_to_string(&mut answer).is_ok()
        && answer.starts_with("HTTP/1.1 200 ")
}

/// The whole `serve`, on a new socket over the data folder of the world. It goes on until the tests
/// end.
fn serve_again(world: &World, port: serve::Port) -> Result<u16, String> {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let number = listener.local_addr().unwrap().port();
    let data = world.folder.data();
    let accounts = Arc::new(Accounts::with_gate(&data, number, Gate::cheap(), || T).unwrap());
    let options = serve::Options {
        addresses: None,
        gateway: None,
        data,
        reread: Duration::from_secs(1),
        launch: Box::new(|_, _, _, _| unreachable!()),
        port,
        stopping: Box::new(|| {}),
        accounts: Some(accounts.clone()),
    };
    let (ended, end) = mpsc::channel();
    std::thread::spawn(move || {
        let done = serve::run(listener, accounts, options, |_| super::Pretend::default());
        drop(ended.send(done.map_err(|error| error.to_string())));
    });
    // A start that fails ends at once; one that serves answers, and does not end.
    for _ in 0..100 {
        if let Ok(done) = end.recv_timeout(Duration::from_millis(20)) {
            return Err(done.expect_err("the panel ended by itself"));
        }
        if says_hello(number) {
            return Ok(number);
        }
    }
    panic!("the panel neither served nor ended");
}

#[test]
fn a_panel_that_opened_its_own_port_ends_every_session_before_it_answers() {
    let world = World::empty();
    let ann = world.owner("ann");
    let asked = |port| send(port, "GET", "me", Some(&ann.token), "").status;
    let held = serve_again(&world, serve::Port::System).unwrap();
    assert_eq!(asked(held), 200);
    let own = serve_again(&world, serve::Port::Own).unwrap();
    assert_eq!(asked(own), 401);
}

#[test]
fn a_panel_that_cannot_end_the_sessions_does_not_start() {
    let world = World::empty();
    let ann = world.owner("ann");
    let database = rusqlite::Connection::open(world.folder.data().join(store::DATABASE)).unwrap();
    database
        .execute_batch(
            "CREATE TRIGGER kept BEFORE DELETE ON sessions BEGIN SELECT RAISE(ABORT, 'no'); END;",
        )
        .unwrap();
    serve_again(&world, serve::Port::Own).unwrap_err();
    // The system held the port: nothing has to be ended, so it serves.
    let held = serve_again(&world, serve::Port::System).unwrap();
    assert_eq!(send(held, "GET", "me", Some(&ann.token), "").status, 200);
}

#[test]
fn what_was_being_tried_when_the_panel_ended_is_over_at_the_next_start() {
    let world = World::empty();
    let ann = world.owner("ann");
    let database = rusqlite::Connection::open(world.folder.data().join(store::DATABASE)).unwrap();
    // As a panel leaves it that is ended while it checks passwords.
    database
        .execute_batch("UPDATE sessions SET trying = 5")
        .unwrap();
    let body = json!({ "password": PASSWORD }).to_string();
    let confirm = |port| send(port, "POST", "me/confirm", Some(&ann.token), &body).status;
    assert_eq!(confirm(world.server.port), 503);
    let next = serve_again(&world, serve::Port::System).unwrap();
    assert_eq!(confirm(next), 200);
}

#[test]
fn accounts_whose_secrets_cannot_be_opened_do_not_open() {
    let folder = Folder::new();
    let data = folder.data();
    drop(Accounts::open(&data, 1, || T).unwrap());
    std::fs::remove_file(data.join("secret.key")).unwrap();
    let error = Accounts::open(&data, 1, || T).err().unwrap().to_string();
    assert!(error.contains("is gone"), "{error}");
}

#[test]
fn the_activity_names_who_did_it_in_pages_and_hides_from_a_viewer() {
    let world = World::empty();
    let ann = world.owner("ann");
    let vic = world.add(&ann, "vic", Viewer);
    let opal = world.add(&ann, "opal", Operator);
    let (key, key_number) = world.key(&opal, Operator);
    // A change of the key is written down with the key and its person.
    let act = json!({ "do": "start_all" }).to_string();
    let begun = world.send("POST", "stacks/0/act", Some(&key), &act);
    assert_eq!(begun.status, 200, "{}", begun.body);
    let jobs = Jobs::of(&world.folder.stack());
    let by = jobs.read(1).unwrap().by.unwrap();
    assert_eq!(
        by,
        Asker::Key {
            id: key_number,
            name: "ci".to_owned(),
            person_id: opal.id,
            person: "opal".to_owned()
        }
    );
    // What a program said, which a viewer does not get.
    std::fs::write(
        world.folder.0.join(".orcargo/dev/history.jsonl"),
        format!(
            "{}\n{}\n",
            r#"{"event":"started","time":100,"kind":"update","from":"1.0","to":"1.1","first":100,"before":null}"#,
            r#"{"event":"finished","time":101,"ending":"failed","message":"MARKER"}"#
        ),
    )
    .unwrap();
    let entries = |who: &str, query: &str| {
        let reply = world.send("GET", &format!("activity{query}"), Some(who), "");
        assert_eq!(reply.status, 200, "{}", reply.body);
        reply
    };
    let all = entries(&ann.token, "");
    assert!(all.body.contains("MARKER"));
    assert!(all.body.contains(r#""what":"invited""#), "{}", all.body);
    for who in [&vic.token, &key] {
        let seen = entries(who, "").body;
        assert!(!seen.contains(r#""source":"panel""#), "{seen}");
        assert!(seen.contains(r#""source":"job""#), "{seen}");
        assert_eq!(seen.contains("MARKER"), who == &key, "{seen}");
    }
    // Sixty more, and the pages hold them all once, newest first.
    for _ in 0..60 {
        world.pass(1);
        drop(jobs.begin("Stop everything", world.now(), None).unwrap());
    }
    let first = entries(&vic.token, "").json();
    assert_eq!(first["entries"].as_array().unwrap().len(), 50);
    let next = first["next"].as_str().unwrap();
    let second = entries(&vic.token, &format!("?before={next}")).json();
    assert_eq!(second["next"], Value::Null);
    let times: Vec<u64> = first["entries"]
        .as_array()
        .unwrap()
        .iter()
        .chain(second["entries"].as_array().unwrap())
        .map(|entry| entry["at"].as_u64().unwrap())
        .collect();
    // The version of the history, and the fifty changes of the page that are kept.
    assert_eq!(times.len(), 51);
    assert!(times.is_sorted_by(|a, b| a >= b), "{times:?}");
    let bad = world.send("GET", "activity?before=x", Some(&vic.token), "");
    assert_eq!(bad.status, 400);
}

#[test]
fn a_stack_is_taken_off_and_is_gone_from_the_page() {
    let world = World::empty();
    let ann = world.owner("ann");
    let number = world.listed_stack();
    let path = format!("stacks/{number}");
    world.ok("DELETE", &path, &ann, &Value::Null);
    let again = world.send("DELETE", &path, Some(&ann.token), "");
    assert_eq!(again.status, 404);
}

#[test]
fn what_is_sent_is_not_repeated_in_a_refusal() {
    let world = World::empty();
    let ann = world.owner("ann");
    for body in [
        r#"{"name":"ann","password":"SECRETWORD12","more":1}"#,
        r#"{"name":"ann","password":["SECRETWORD12"]}"#,
        r#""SECRETWORD12""#,
        r#"{"name":"ann""#,
    ] {
        for path in ["session", "setup", "link", "me/password", "me/confirm"] {
            let reply = world.send("POST", path, Some(&ann.token), body);
            assert_eq!(reply.status, 400, "{path} {body}");
            assert!(!reply.body.contains("SECRET"), "{}", reply.body);
        }
    }
}

struct End<'a>(&'a AtomicBool);

impl Drop for End<'_> {
    fn drop(&mut self) {
        self.0.store(true, Ordering::SeqCst);
    }
}

/// Strangers try passwords at the real cost and open connections that say nothing, and who is signed
/// in is still served, also for what computes a password.
#[test]
fn a_flood_of_strangers_leaves_who_is_signed_in_served() {
    let world = World::with_gate(Gate::default());
    let ann = world.owner("ann");
    let bob = world.add(&ann, "bob", Admin);
    let port = world.server.port;
    let over = AtomicBool::new(false);
    std::thread::scope(|scope| {
        let over = &over;
        let flood: Vec<_> = (0..48)
            .map(|number| {
                scope.spawn(move || {
                    let mut turned_away = 0;
                    while !over.load(Ordering::SeqCst) {
                        let Ok(mut stream) = TcpStream::connect(("127.0.0.1", port)) else {
                            continue;
                        };
                        // Half of them only open a connection.
                        if number % 2 == 0 {
                            let body = json!({ "name": "ann", "password": WRONG }).to_string();
                            drop(write!(
                                stream,
                                "POST /api/v1/session HTTP/1.1\r\nHost: 127.0.0.1\r\n\
                                 Content-Type: application/json\r\nContent-Length: {}\r\n\r\n{body}",
                                body.len()
                            ));
                        }
                        let mut answer = String::new();
                        drop(stream.read_to_string(&mut answer));
                        turned_away += u32::from(answer.starts_with("HTTP/1.1 503 "));
                    }
                    turned_away
                })
            })
            .collect();
        // Ends the flood also when an assertion below fails, or the test would never end.
        let _end = End(over);
        std::thread::sleep(Duration::from_millis(500));
        let body = json!({ "password": PASSWORD }).to_string();
        for _ in 0..20 {
            assert_eq!(status(&world, &ann), 200);
            assert_eq!(status(&world, &bob), 200);
        }
        for who in [&ann, &bob] {
            let confirmed = world.send("POST", "me/confirm", Some(&who.token), &body);
            assert_eq!(confirmed.status, 200, "{}", confirmed.body);
        }
        over.store(true, Ordering::SeqCst);
        // Waiting connections end by themselves after five seconds.
        let turned_away: u32 = flood.into_iter().map(|t| t.join().unwrap()).sum();
        assert!(turned_away > 0, "the flood reached the limit");
    });
}

#[test]
fn a_link_of_the_terminal_that_still_works_is_told_to_its_person() {
    let world = World::empty();
    let ann = world.owner("ann");
    let bob = world.add(&ann, "bob", Admin);
    let name = crate::people::Name::parse("bob").unwrap();
    let now = crate::people::Moment(world.now());
    world
        .accounts
        .with(|store| store.change(|change| change.reset_link(None, &name, now).map(drop)))
        .unwrap();
    // The reset ended their access; a link of the page lets them in, and leaves the other.
    let path = format!("people/{}/link", bob.id);
    let link = world.ok("POST", &path, &ann, &Value::Null);
    let body = json!({ "code": link["code"], "password": OTHER }).to_string();
    let reply = world.send("POST", "link", None, &body);
    let again = world.member(reply.json()["token"].as_str().unwrap());
    let me = world.ok("GET", "me", &again, &Value::Null);
    assert_eq!(me["terminal_link_until"], world.now() + 30 * 60);
}

#[test]
fn an_address_is_added_looked_at_and_removed_and_written_down_with_who_did_it() {
    let world = World::empty();
    let owner = world.owner("ann");
    let stack = world.stack_with_addresses();
    let ask = |method: &str, path: &str, body: &Value| {
        let body = if body.is_null() {
            String::new()
        } else {
            body.to_string()
        };
        world.send(method, path, Some(&owner.token), &body)
    };
    let new = |name: &str, service: &str| json!({ "stack": stack, "name": name, "service": service, "port": 8080 });

    let services = world.ok("GET", "stacks/0/services", &owner, &Value::Null);
    assert_eq!(
        services,
        json!([{ "name": "web", "ports": [8080, 9000], "on_host": false }])
    );

    let added = world.ok("POST", "addresses", &owner, &new("Shop.LocalHost", "web"));
    assert!(
        added["next"].as_str().unwrap().contains("no gateway"),
        "{added}"
    );
    for (body, status, part) in [
        (new("shop.localhost", "web"), 409, "added already"),
        (new("other.localhost", "db"), 409, "has no service `db`"),
        (
            new("shop.example.com", "web"),
            400,
            "public names come later",
        ),
        (
            json!({ "stack": stack }),
            400,
            "not what this address takes",
        ),
        (
            json!({ "stack": 99, "name": "x.localhost", "service": "web", "port": 1 }),
            404,
            "99",
        ),
    ] {
        let reply = ask("POST", "addresses", &body);
        assert_eq!(reply.status, status, "{body}: {}", reply.body);
        assert!(reply.body.contains(part), "{body}: {}", reply.body);
    }

    let seen = world.ok("GET", "addresses", &owner, &Value::Null);
    assert_eq!(seen["gateway"]["state"], "not_installed");
    let one = &seen["addresses"][0];
    assert_eq!(one["name"], "shop.localhost");
    assert_eq!(one["from"], "added");
    assert_eq!(one["id"], added["id"]);

    for path in ["addresses/999", "addresses/999/look"] {
        let method = if path.ends_with("look") {
            "POST"
        } else {
            "DELETE"
        };
        assert_eq!(ask(method, path, &Value::Null).status, 404, "{path}");
    }
    let path = format!("addresses/{}", added["id"]);
    world.ok("DELETE", &path, &owner, &Value::Null);
    let seen = world.ok("GET", "addresses", &owner, &Value::Null);
    assert_eq!(seen["addresses"], json!([]), "what was seen before is gone");

    let viewer = world.add(&owner, "vic", Viewer);
    let activity = world.ok("GET", "activity", &viewer, &Value::Null);
    let deeds: Vec<(&str, &str, &str)> = activity["entries"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|entry| {
            Some((
                entry["what"].as_str()?,
                entry["about"].as_str()?,
                entry["by"]["name"].as_str()?,
            ))
        })
        .filter(|(what, ..)| what.starts_with("address_"))
        .collect();
    assert_eq!(
        deeds,
        [
            ("address_removed", "shop.localhost", "ann"),
            ("address_added", "shop.localhost", "ann"),
        ]
    );
}

#[test]
fn who_may_only_look_reads_no_text_of_programs_about_the_gateway() {
    let world = World::empty();
    let owner = world.owner("ann");
    let viewer = world.add(&owner, "vic", Viewer);
    let refused = json!({
        "installed": true,
        "port": 80,
        "names": [],
        "refused": { "container": "c", "config": "{}", "message": "marker of caddy", "at": 0 }
    });
    std::fs::write(
        world.folder.data().join("gateway.json"),
        refused.to_string(),
    )
    .unwrap();
    let seen = world.ok("GET", "addresses", &viewer, &Value::Null);
    assert_eq!(seen["gateway"]["state"], "missing");
    assert_eq!(seen["gateway"]["refused"], "an operator can read why");
    // The look is shared; what each reads of it is not.
    let seen = world.ok("GET", "addresses", &owner, &Value::Null);
    assert_eq!(seen["gateway"]["refused"], "marker of caddy");
}

#[test]
fn a_right_that_goes_while_a_change_of_an_address_is_under_way_stops_it() {
    let world = World::empty();
    let owner = world.owner("ann");
    let stack = world.stack_with_addresses();
    let kept = world.added_address(stack, "kept.localhost");
    world.free_name(stack, "free.localhost");
    let port = world.server.port;
    let changes: [(&str, String, String); 3] = [
        (
            "POST",
            "addresses".to_owned(),
            json!({ "stack": stack, "name": "new.localhost", "service": "web", "port": 8080 })
                .to_string(),
        ),
        ("DELETE", format!("addresses/{kept}"), String::new()),
        (
            "POST",
            "addresses/give".to_owned(),
            json!({ "stack": stack, "name": "free.localhost" }).to_string(),
        ),
    ];
    let before = world.ok("GET", "addresses", &owner, &Value::Null);
    let written = world.ok("GET", "activity", &owner, &Value::Null);

    let mut number = 0;
    for (method, path, body) in &changes {
        for signs_out in [false, true] {
            number += 1;
            let admin = world.add(&owner, &format!("bob{number}"), Admin);
            let (by, gone) = (owner.token.clone(), admin.clone());
            *world.folder.1.lock().unwrap() = Some(Box::new(move || {
                let reply = if signs_out {
                    send(port, "DELETE", "session", Some(&gone.token), "")
                } else {
                    let path = format!("people/{}", gone.id);
                    send(port, "PATCH", &path, Some(&by), r#"{"role":"viewer"}"#)
                };
                assert_eq!(reply.status, 200, "{}", reply.body);
            }));
            let reply = world.send(method, path, Some(&admin.token), body);
            let expected = if signs_out { 401 } else { 403 };
            assert_eq!(reply.status, expected, "{method} {path}: {}", reply.body);
        }
    }

    let after = world.ok("GET", "addresses", &owner, &Value::Null);
    assert_eq!(after["addresses"], before["addresses"]);
    let now = world.ok("GET", "activity", &owner, &Value::Null);
    let about_names = |all: &Value| {
        all.to_string().matches("_address").count()
            + all.to_string().matches("address_").count()
            + all.to_string().matches("name_given").count()
    };
    assert_eq!(about_names(&now), about_names(&written), "{now}");
}

#[test]
fn a_number_of_a_stack_is_never_taken_as_the_name_of_one() {
    let world = World::empty();
    let owner = world.owner("ann");
    let folder = std::fs::canonicalize(&world.folder.0).unwrap();
    let folder = folder.to_str().unwrap().to_owned();
    // A stack that is called what nobody has as a number.
    let settings = world.folder.0.join("orcargo.yaml");
    let text = std::fs::read_to_string(&settings).unwrap();
    std::fs::write(&settings, text.replace("name: shop", "name: \"77\"")).unwrap();
    let stack = world
        .accounts
        .with(|store| store.change(|change| change.add_stack(&folder, "orcargo.yaml", "dev", "77")))
        .unwrap()
        .unwrap()
        .0;
    world.free_name(stack, "free.localhost");
    for (path, body) in [
        (
            "addresses",
            json!({ "stack": 77, "name": "new.localhost", "service": "web", "port": 8080 }),
        ),
        (
            "addresses/give",
            json!({ "stack": 77, "name": "free.localhost" }),
        ),
    ] {
        let reply = world.send("POST", path, Some(&owner.token), &body.to_string());
        assert_eq!(reply.status, 404, "{path}: {}", reply.body);
    }
}

#[test]
fn a_look_that_hangs_holds_up_neither_the_list_nor_a_change() {
    let world = World::empty();
    let owner = world.owner("ann");
    let stack = world.stack_with_addresses();
    let kept = world.added_address(stack, "kept.localhost");
    let first = world.ok("GET", "addresses", &owner, &Value::Null);
    assert_eq!(first["seen_seconds_ago"], 0, "{first}");
    let released = Arc::new(AtomicBool::new(false));
    let (entered, inside) = mpsc::channel();
    let (release, wait) = mpsc::channel::<()>();
    let theirs = released.clone();
    *world.folder.1.lock().unwrap() = Some(Box::new(move || {
        entered.send(()).unwrap();
        // Not for ever, so that a server that holds the others up fails the test and ends.
        if wait.recv_timeout(Duration::from_secs(20)).is_err() {
            theirs.store(true, Ordering::SeqCst);
        }
    }));
    let (port, token) = (world.server.port, owner.token.clone());
    let look = std::thread::spawn(move || {
        let path = format!("addresses/{kept}/look");
        send(port, "POST", &path, Some(&token), "").status
    });
    inside.recv_timeout(Duration::from_secs(10)).unwrap();

    // More than the places there are for looking.
    for _ in 0..8 {
        world.ok("GET", "addresses", &owner, &Value::Null);
    }
    let new = json!({ "stack": stack, "name": "new.localhost", "service": "web", "port": 8080 });
    world.ok("POST", "addresses", &owner, &new);
    let old = world.ok("GET", "addresses", &owner, &Value::Null);
    assert_eq!(old["before_a_change"], true, "{old}");
    assert!(!old.to_string().contains("new.localhost"), "{old}");
    assert!(
        !released.load(Ordering::SeqCst),
        "somebody waited for the look"
    );

    release.send(()).unwrap();
    assert_eq!(look.join().unwrap(), 200);
    let now = world.ok("GET", "addresses", &owner, &Value::Null);
    assert_eq!(now.get("before_a_change"), None, "{now}");
    assert!(now.to_string().contains("new.localhost"), "{now}");
}
