//! Every address, as every kind of caller. What is expected is written here by hand from
//! `docs/panel.md`, not taken from the table of the server; an address of the server that is missing
//! here fails.

use std::collections::{BTreeMap, BTreeSet};
use std::sync::Arc;

use serde_json::{json, Value};

use super::{Folder, Member, Server, World, OTHER, PASSWORD};
use crate::asker::Role;
use crate::asker::Role::{Admin, Operator, Owner, Viewer};
use crate::http::{Key, ADDRESSES};

/// Who `panel.md` lets call an address.
#[derive(Clone, Copy)]
enum Who {
    /// Nobody needs to be known.
    Anybody,
    /// The lowest role, and whether a key may.
    From(Role, bool),
}
use Who::{Anybody, From};

struct Line {
    method: &'static str,
    /// As in the table of the server.
    pattern: &'static str,
    who: Who,
    /// Whether it is also for somebody who still has to set up an authenticator app.
    setting_up: bool,
}

const fn line(method: &'static str, pattern: &'static str, who: Who) -> Line {
    Line {
        method,
        pattern,
        who,
        setting_up: false,
    }
}

const fn also_setting_up(method: &'static str, pattern: &'static str) -> Line {
    Line {
        method,
        pattern,
        who: From(Viewer, false),
        setting_up: true,
    }
}

/// The table of `docs/panel.md`, "The API".
const TABLE: &[Line] = &[
    line("GET", "hello", Anybody),
    line("POST", "setup", Anybody),
    line("POST", "session", Anybody),
    line("POST", "link/look", Anybody),
    line("POST", "link", Anybody),
    also_setting_up("DELETE", "session"),
    also_setting_up("GET", "me"),
    line("POST", "me/password", From(Viewer, false)),
    also_setting_up("POST", "me/confirm"),
    also_setting_up("POST", "me/authenticator"),
    line("DELETE", "me/authenticator", From(Viewer, false)),
    line("DELETE", "me/sessions", From(Viewer, false)),
    line("GET", "people", From(Admin, false)),
    line("POST", "people", From(Admin, false)),
    line("PATCH", "people/*", From(Admin, false)),
    line("DELETE", "people/*", From(Admin, false)),
    line("POST", "people/*/link", From(Admin, false)),
    line("POST", "people/*/shut-out", From(Admin, false)),
    line("GET", "keys", From(Viewer, false)),
    line("DELETE", "keys/*", From(Viewer, false)),
    line("POST", "keys", From(Operator, false)),
    line("GET", "activity", From(Viewer, true)),
    line("GET", "settings", From(Admin, false)),
    line("PATCH", "settings", From(Owner, false)),
    line("DELETE", "stacks/*", From(Admin, false)),
    line("POST", "apps/image", From(Owner, false)),
    line("POST", "apps/catalogue", From(Owner, false)),
    line("GET", "stacks/*/variables", From(Owner, false)),
    line("POST", "stacks/*/variables", From(Owner, false)),
    line("DELETE", "stacks/*/variables", From(Owner, false)),
    line("POST", "stacks/*/remove", From(Owner, false)),
    line("GET", "addresses", From(Viewer, true)),
    line("POST", "addresses", From(Admin, false)),
    line("POST", "addresses/give", From(Admin, false)),
    line("DELETE", "addresses/*", From(Admin, false)),
    line("POST", "addresses/*/look", From(Operator, true)),
    line("GET", "stacks", From(Viewer, true)),
    line("GET", "stacks/*/services", From(Admin, false)),
    line("GET", "problems", From(Viewer, true)),
    line("GET", "stacks/*/status", From(Viewer, true)),
    line("GET", "stacks/*/history", From(Viewer, true)),
    line("GET", "stacks/*/jobs", From(Viewer, true)),
    line("GET", "stacks/*/usage", From(Viewer, true)),
    line("GET", "stacks/*/check", From(Operator, true)),
    line("GET", "stacks/*/logs", From(Operator, true)),
    line("GET", "stacks/*/job", From(Operator, true)),
    line("POST", "stacks/*/act", From(Operator, true)),
    line("POST", "stacks/*/reply", From(Operator, true)),
];

#[test]
fn every_address_of_the_server_is_in_the_table_here() {
    let server: BTreeSet<_> = ADDRESSES
        .iter()
        .map(|(method, pattern, ..)| (method.to_string(), (*pattern).to_owned()))
        .collect();
    let here: BTreeSet<_> = TABLE
        .iter()
        .map(|line| (line.method.to_owned(), line.pattern.to_owned()))
        .collect();
    assert_eq!(server, here);
    assert_eq!(TABLE.len(), ADDRESSES.len(), "one line for each");
}

/// Everybody there is: an owner, and one more person of each role, each with their keys.
struct Cast {
    world: World,
    owner: Member,
    /// One more of each role, who is nobody's caller elsewhere.
    people: BTreeMap<Role, Member>,
    /// A key for each role of its person and each role of the key: its text and number.
    keys: BTreeMap<(Role, Role), (String, i64)>,
}

impl Cast {
    fn new() -> Self {
        let world = World::empty();
        let owner = world.owner("root");
        let mut people = BTreeMap::new();
        let mut keys = BTreeMap::new();
        for role in Role::ALL {
            let name = format!("{role}.one");
            // A viewer cannot make a key: theirs is one they made before their role was lowered.
            let person = world.add(&owner, &name, role.max(Operator));
            keys.insert((role, Viewer), world.key(&person, Viewer));
            if role > Viewer {
                keys.insert((role, Operator), world.key(&person, Operator));
            } else {
                let path = format!("people/{}", person.id);
                world.ok("PATCH", &path, &owner, &json!({ "role": "viewer" }));
            }
            people.insert(role, person);
        }
        Self {
            world,
            owner,
            people,
            keys,
        }
    }

    /// The same, after an authenticator app was made required: the owner has one, and nobody else.
    fn required() -> Self {
        let cast = Self::new();
        cast.world.authenticator(&cast.owner);
        let body = json!({ "authenticator_required": true });
        cast.world.ok("PATCH", "settings", &cast.owner, &body);
        cast
    }

    fn of(&self, role: Role) -> &Member {
        &self.people[&role]
    }

    /// A body that the address takes, and the path with a number in it. `by` is the role of the one
    /// who will ask.
    fn valid(&self, line: &Line, by: Role) -> (String, String) {
        let spare = |role: Role| {
            let name = format!("spare.{role}");
            self.world.add(&self.owner, &name, role)
        };
        let number = match (line.method, line.pattern) {
            ("PATCH" | "DELETE", "people/*") | ("POST", "people/*/link" | "people/*/shut-out") => {
                Some(spare(Viewer).id)
            }
            // Their own: whose keys they may end besides has a test of its own.
            ("DELETE", "keys/*") => Some(self.keys[&(by, Viewer)].1),
            ("DELETE", "stacks/*") => Some(self.world.listed_stack()),
            ("DELETE", "addresses/*") | ("POST", "addresses/*/look") => {
                let stack = self.world.stack_with_addresses();
                Some(self.world.added_address(stack, "old.localhost"))
            }
            _ => None,
        };
        // The pretend stack of the page has number 0.
        let path = line.pattern.replace('*', &number.unwrap_or(0).to_string());
        let body = match (line.method, line.pattern) {
            ("POST", "setup") => {
                json!({ "code": "nothing", "name": "eve", "password": PASSWORD })
            }
            ("POST", "session") => json!({ "name": "root", "password": PASSWORD }),
            ("POST", "link/look" | "link") => {
                let invited = self.world.ok(
                    "POST",
                    "people",
                    &self.owner,
                    &json!({ "name": "new.one", "role": "viewer" }),
                );
                if line.pattern == "link" {
                    json!({ "code": invited["code"], "password": PASSWORD })
                } else {
                    json!({ "code": invited["code"] })
                }
            }
            ("POST", "me/password") => json!({ "old": PASSWORD, "new": OTHER }),
            ("POST", "me/confirm") => json!({ "password": PASSWORD }),
            ("POST", "me/authenticator") => json!({}),
            ("POST", "people") => json!({ "name": "new.one", "role": "viewer" }),
            ("PATCH", "people/*") => json!({ "role": "operator" }),
            ("POST", "keys") => json!({ "name": "new", "role": "viewer" }),
            ("PATCH", "settings") => json!({ "authenticator_required": false }),
            ("POST", "apps/image") => json!({ "name": "site", "image": "nginx:1.28" }),
            ("POST", "apps/catalogue") => json!({ "name": "database", "recipe": "postgresql" }),
            ("POST", "addresses") => {
                let stack = self.world.stack_with_addresses();
                json!({ "stack": stack, "name": "new.localhost", "service": "web", "port": 8080 })
            }
            ("POST", "addresses/give") => {
                let stack = self.world.stack_with_addresses();
                self.world.free_name(stack, "free.localhost");
                json!({ "stack": stack, "name": "free.localhost" })
            }
            ("POST", "stacks/*/act") => json!({ "do": "start_all" }),
            ("POST", "stacks/*/reply") => json!({ "job": 1, "question": 1, "yes": true }),
            _ => Value::Null,
        };
        let path = match line.pattern {
            "stacks/*/logs" => format!("{path}?name=none"),
            _ => path,
        };
        let body = if body.is_null() {
            String::new()
        } else {
            body.to_string()
        };
        (path, body)
    }
}

/// Whether the one who asks was let through to what the address does.
fn let_in(line: &Line, status: u16) {
    let what = format!("{} {}", line.method, line.pattern);
    match (line.who, line.pattern) {
        // The stack is a pretend one: what it answers is not the point.
        (_, pattern) if pattern.starts_with("stacks/*/") => {
            assert!(status != 401 && status != 403, "{what}: {status}");
        }
        // The setup link works only while there are no people.
        (Anybody, "setup") => assert_eq!(status, 410, "{what}"),
        _ => assert_eq!(status, 200, "{what}"),
    }
}

/// The path of a line with a number that need not exist: a refusal comes before it is looked at.
fn some_path(line: &Line) -> String {
    line.pattern.replace('*', "1")
}

#[test]
fn nobody_and_a_wrong_bearer_get_the_addresses_for_nobody_only() {
    let cast = Cast::new();
    for line in TABLE {
        for bearer in [None, Some("nonsense"), Some("orc_nonsense")] {
            if let Anybody = line.who {
                let cast = Cast::new();
                let (path, body) = cast.valid(line, Owner);
                let reply = cast.world.send(line.method, &path, bearer, &body);
                let_in(line, reply.status);
            } else {
                let path = some_path(line);
                let reply = cast.world.send(line.method, &path, bearer, "");
                assert_eq!(reply.status, 401, "{} {path}", line.method);
            }
        }
    }
}

#[test]
fn every_address_as_every_role_and_every_kind_of_key() {
    let shared = Cast::new();
    let listed = |cast: &Cast| cast.world.ok("GET", "people", &cast.owner, &Value::Null);
    let before = listed(&shared);
    for line in TABLE {
        let path = some_path(line);
        let what = format!("{} {path}", line.method);
        // A person of each role.
        for role in Role::ALL {
            let allowed = match line.who {
                Anybody => true,
                From(lowest, _) => role >= lowest,
            };
            if allowed {
                let cast = Cast::new();
                let by = cast.of(role).clone();
                let (path, body) = cast.valid(line, role);
                let reply = cast.world.send(line.method, &path, Some(&by.token), &body);
                // What it is about is a viewer, whom both an admin and an owner may manage.
                let_in(line, reply.status);
            } else {
                let token = &shared.of(role).token;
                let reply = shared.world.send(line.method, &path, Some(token), "");
                assert_eq!(reply.status, 403, "{what} as {role}: {}", reply.body);
            }
        }
        // A key of each role, of a person of each role.
        for ((person, key), (token, _)) in &shared.keys {
            let allowed = match line.who {
                Anybody => true,
                From(lowest, keys) => keys && *key >= lowest,
            };
            if allowed {
                let cast = Cast::new();
                let token = &cast.keys[&(*person, *key)].0;
                let (path, body) = cast.valid(line, Owner);
                let reply = cast.world.send(line.method, &path, Some(token), &body);
                let_in(line, reply.status);
            } else {
                let reply = shared.world.send(line.method, &path, Some(token), "");
                assert_eq!(reply.status, 403, "{what} as a {key} key of a {person}");
            }
        }
    }
    assert_eq!(listed(&shared), before, "a refused request changes nothing");
}

#[test]
fn who_has_to_set_up_an_authenticator_can_do_nothing_else() {
    let shared = Cast::required();
    let needs = r#"{"needs":"authenticator"}"#;
    for line in TABLE {
        let path = some_path(line);
        for role in Role::ALL {
            let token = &shared.of(role).token;
            let what = format!("{} {path} as {role}", line.method);
            if line.setting_up || matches!(line.who, Anybody) {
                continue;
            }
            let reply = shared.world.send(line.method, &path, Some(token), "");
            assert_eq!((reply.status, reply.body.as_str()), (403, needs), "{what}");
        }
        // Their keys get no answer at all.
        for (token, _) in shared.keys.values() {
            if !matches!(line.who, Anybody) {
                let reply = shared.world.send(line.method, &path, Some(token), "");
                assert_eq!(reply.status, 401, "{} {path} with a key", line.method);
            }
        }
    }
    // What they may do, each role on a world of its own.
    for line in TABLE.iter().filter(|line| line.setting_up) {
        for role in Role::ALL {
            let cast = Cast::required();
            let by = cast.of(role);
            let body = match line.pattern {
                "me/confirm" => json!({ "password": PASSWORD }).to_string(),
                "me/authenticator" => "{}".to_owned(),
                _ => String::new(),
            };
            let reply = cast
                .world
                .send(line.method, line.pattern, Some(&by.token), &body);
            assert_eq!(reply.status, 200, "{}: {}", line.pattern, reply.body);
        }
    }
    // And once it is set up, everything of their role is theirs again.
    let cast = Cast::required();
    let admin = cast.of(Admin);
    assert_eq!(
        cast.world.ok("GET", "me", admin, &Value::Null)["must_set_up"],
        true
    );
    cast.world.authenticator(admin);
    cast.world.ok("GET", "people", admin, &Value::Null);
}

/// The roles that somebody of this role manages, as the first table of `panel.md` says.
fn manages(actor: Role, other: Role) -> bool {
    match actor {
        Owner => true,
        Admin => matches!(other, Viewer | Operator),
        Operator | Viewer => false,
    }
}

/// Whom an address about a person is asked about.
#[derive(Debug, Clone, Copy)]
enum About {
    Somebody(Role),
    Themselves,
    Nobody,
}

const ABOUT: [About; 6] = [
    About::Somebody(Viewer),
    About::Somebody(Operator),
    About::Somebody(Admin),
    About::Somebody(Owner),
    About::Themselves,
    About::Nobody,
];

/// What `panel.md` answers somebody of this role about this person.
fn about_status(actor: Role, about: About) -> u16 {
    if actor < Admin {
        return 403;
    }
    match about {
        About::Somebody(other) if manages(actor, other) => 200,
        About::Somebody(_) | About::Themselves => 403,
        About::Nobody => 404,
    }
}

/// A world, the one who asks, and the number of whom it is about.
fn pair(actor: Role, about: About) -> (World, Member, i64) {
    let world = World::empty();
    let owner = world.owner("root");
    let by = world.add(&owner, "actor", actor);
    let number = match about {
        About::Somebody(role) => world.add(&owner, "other", role).id,
        About::Themselves => by.id,
        About::Nobody => 999,
    };
    (world, by, number)
}

#[test]
fn an_address_about_a_person_is_only_for_who_manages_them() {
    for actor in Role::ALL {
        for about in ABOUT {
            for (method, rest) in [("DELETE", ""), ("POST", "/link"), ("POST", "/shut-out")] {
                let (world, by, number) = pair(actor, about);
                let path = format!("people/{number}{rest}");
                let reply = world.send(method, &path, Some(&by.token), "");
                let what = format!("{method} {path}: {actor} about {about:?}: {}", reply.body);
                assert_eq!(reply.status, about_status(actor, about), "{what}");
            }
            // A new role, with the old one and the new one.
            for new in Role::ALL {
                let (world, by, number) = pair(actor, about);
                let path = format!("people/{number}");
                let body = json!({ "role": new }).to_string();
                let reply = world.send("PATCH", &path, Some(&by.token), &body);
                let mut expected = about_status(actor, about);
                if expected == 200 && !manages(actor, new) {
                    expected = 403;
                }
                let what = format!("{actor} about {about:?} to {new}: {}", reply.body);
                assert_eq!(reply.status, expected, "{what}");
            }
        }
        // Who is invited, and what key is made.
        for new in Role::ALL {
            let (world, by, _) = pair(actor, About::Nobody);
            let body = json!({ "name": "new.one", "role": new }).to_string();
            let reply = world.send("POST", "people", Some(&by.token), &body);
            let expected = if actor >= Admin && manages(actor, new) {
                200
            } else {
                403
            };
            assert_eq!(reply.status, expected, "{actor} invites a {new}");
            let body = json!({ "name": "ci", "role": new }).to_string();
            let reply = world.send("POST", "keys", Some(&by.token), &body);
            let expected = match (actor, new) {
                (Viewer, _) => 403,
                (_, Viewer) | (Operator | Admin | Owner, Operator) if new <= actor => 200,
                _ => 400,
            };
            assert_eq!(reply.status, expected, "{actor} makes a {new} key");
        }
    }
}

#[test]
fn a_key_is_seen_and_ended_by_its_person_and_by_who_manages_them() {
    for actor in Role::ALL {
        let cast = Cast::new();
        let by = cast.world.add(&cast.owner, "actor", actor);
        let listed = cast.world.ok("GET", "keys", &by, &Value::Null);
        let seen: BTreeSet<i64> = listed
            .as_array()
            .unwrap()
            .iter()
            .map(|key| key["id"].as_i64().unwrap())
            .collect();
        for ((person, key), (_, number)) in &cast.keys {
            let may = actor == Owner || (actor == Admin && manages(actor, *person));
            let what = format!("{actor} about the {key} key of a {person}");
            assert_eq!(seen.contains(number), may, "{what}");
            let path = format!("keys/{number}");
            let reply = cast.world.send("DELETE", &path, Some(&by.token), "");
            // A key that is not to be seen is answered as one that is not there.
            assert_eq!(reply.status, if may { 200 } else { 404 }, "{what}");
            if !may {
                let none = cast.world.send("DELETE", "keys/999", Some(&by.token), "");
                assert_eq!((none.status, none.body), (404, reply.body), "{what}");
            }
        }
        if actor >= Operator {
            let (_, own) = cast.world.key(&by, Viewer);
            let path = format!("keys/{own}");
            cast.world.ok("DELETE", &path, &by, &Value::Null);
        }
    }
}

#[test]
fn an_important_act_asks_for_the_password_again_after_10_minutes() {
    let cast = Cast::new();
    let owner = &cast.owner;
    let other = cast.of(Operator).id;
    let (_, key) = &cast.keys[&(Operator, Viewer)];
    let stack = cast.world.listed_stack();
    cast.world.pass(10 * 60);
    let address = cast.world.stack_with_addresses();
    let acts = [
        (
            "POST",
            "apps/image".to_owned(),
            json!({ "name": "site", "image": "nginx:1.28" }),
        ),
        (
            "POST",
            "addresses".to_owned(),
            json!({ "stack": address, "name": "new.localhost", "service": "web", "port": 8080 }),
        ),
        (
            "POST",
            "addresses/give".to_owned(),
            json!({ "stack": address, "name": "free.localhost" }),
        ),
        ("DELETE", "addresses/1".to_owned(), Value::Null),
        (
            "POST",
            "people".to_owned(),
            json!({ "name": "n", "role": "viewer" }),
        ),
        (
            "PATCH",
            format!("people/{other}"),
            json!({ "role": "viewer" }),
        ),
        ("DELETE", format!("people/{other}"), Value::Null),
        ("POST", format!("people/{other}/link"), Value::Null),
        ("POST", format!("people/{other}/shut-out"), Value::Null),
        (
            "POST",
            "keys".to_owned(),
            json!({ "name": "k", "role": "viewer" }),
        ),
        ("DELETE", format!("keys/{key}"), Value::Null),
        ("POST", "me/authenticator".to_owned(), json!({})),
        ("DELETE", "me/authenticator".to_owned(), Value::Null),
        (
            "PATCH",
            "settings".to_owned(),
            json!({ "authenticator_required": false }),
        ),
        ("DELETE", format!("stacks/{stack}"), Value::Null),
    ];
    let send = |method: &str, path: &str, body: &Value| {
        let body = if body.is_null() {
            String::new()
        } else {
            body.to_string()
        };
        cast.world.send(method, path, Some(&owner.token), &body)
    };
    for (method, path, body) in &acts {
        let reply = send(method, path, body);
        let needs = r#"{"needs":"confirm"}"#;
        assert_eq!(
            (reply.status, reply.body.as_str()),
            (403, needs),
            "{method} {path}"
        );
    }
    let body = json!({ "password": PASSWORD });
    cast.world.ok("POST", "me/confirm", owner, &body);
    let reply = send("POST", "people", &json!({ "name": "n", "role": "viewer" }));
    assert_eq!(reply.status, 200, "{}", reply.body);
}

#[test]
fn web_with_its_key_is_an_operator_of_the_stacks_and_of_nothing_else() {
    let folder = Folder::new();
    let key = Key::fresh(&folder.0.join("web.key")).unwrap();
    let link = key.link(1);
    let (_, given) = link.split_once("key=").unwrap();
    let (server, _) = Server::start(&folder, |_| None, |_| Box::new(key));
    let server = Arc::new(server);
    for line in TABLE {
        let path = some_path(line);
        let what = format!("{} {path}", line.method);
        let body = if line.method == "GET" { "" } else { "{}" };
        let with = server.send(line.method, &path, Some(given), body).status;
        match (line.who, line.pattern) {
            (Anybody, "hello") => assert_eq!(with, 200, "{what}"),
            // There is nothing to sign in to.
            (Anybody, _) => assert_eq!(with, 404, "{what}"),
            (From(lowest, true), _) if lowest <= Operator => {
                assert!(with != 401 && with != 403, "{what}: {with}");
            }
            _ => assert_eq!(with, 403, "{what}"),
        }
        if !matches!(line.who, Anybody) {
            let without = server.send(line.method, &path, None, body);
            assert_eq!(without.status, 401, "{what}");
        }
    }
    let hello = server.send("GET", "hello", None, "").json();
    assert_eq!(hello, json!({ "mode": "key", "setup": false }));
}
