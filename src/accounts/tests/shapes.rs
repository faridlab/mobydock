//! `docs/api.md` is true: every request it shows is taken, and every answer has the shape it shows.

use std::collections::BTreeSet;

use serde_json::{json, Map, Value};

use super::{Member, World, OTHER, PASSWORD};
use crate::asker::Role::{Operator, Viewer};
use crate::http::ADDRESSES;

const DOC: &str = include_str!("../../../docs/api.md");

#[derive(Default)]
struct Shown {
    requests: Vec<Map<String, Value>>,
    answers: Vec<Value>,
}

/// What the page says about one address, such as `GET me`.
fn shown(address: &str) -> Shown {
    let heading = format!("### `{address}`\n");
    let (_, rest) = DOC
        .split_once(&heading)
        .unwrap_or_else(|| panic!("docs/api.md does not show {address}"));
    let section = rest.split("\n## ").next().unwrap();
    let section = section.split("\n### ").next().unwrap();
    let mut shown = Shown::default();
    for block in section.split("```json ").skip(1) {
        let (kind, rest) = block.split_once('\n').unwrap();
        let (text, _) = rest.split_once("```").unwrap();
        let value: Value = serde_json::from_str(text).unwrap_or_else(|e| panic!("{address}: {e}"));
        match kind {
            "request" => shown.requests.push(value.as_object().unwrap().clone()),
            "answer" => shown.answers.push(value),
            other => panic!("{address}: {other}"),
        }
    }
    shown
}

/// Whether two values have the same shape: the same kinds and the same fields. Each element of a
/// list is like one that is shown, and each shown one is like one that came.
fn fits(shown: &Value, came: &Value) -> bool {
    match (shown, came) {
        (Value::Object(a), Value::Object(b)) => {
            a.len() == b.len()
                && a.iter()
                    .all(|(key, value)| b.get(key).is_some_and(|other| fits(value, other)))
        }
        (Value::Array(a), Value::Array(b)) => {
            b.iter().all(|came| a.iter().any(|shown| fits(shown, came)))
                && a.iter().all(|shown| b.iter().any(|came| fits(shown, came)))
        }
        (Value::Null, Value::Null)
        | (Value::Bool(_), Value::Bool(_))
        | (Value::Number(_), Value::Number(_))
        | (Value::String(_), Value::String(_)) => true,
        _ => false,
    }
}

struct Page {
    world: World,
    seen: BTreeSet<String>,
}

impl Page {
    /// Sends the request that the page shows, with these values, and checks the answer.
    fn ask(&mut self, address: &str, path: &str, who: Option<&str>, values: &Value) -> Value {
        let shown = shown(address);
        let body = if values.is_null() {
            assert!(shown.requests.is_empty(), "{address} shows a request");
            String::new()
        } else {
            let fields = |map: &Map<String, Value>| map.keys().cloned().collect::<BTreeSet<_>>();
            let sent = fields(values.as_object().unwrap());
            assert!(
                shown.requests.iter().any(|one| fields(one) == sent),
                "{address}: the page shows other fields than {sent:?}"
            );
            values.to_string()
        };
        let method = address.split(' ').next().unwrap();
        let reply = self.world.send(method, path, who, &body);
        assert_eq!(reply.status, 200, "{address}: {}", reply.body);
        let answer = reply.json();
        assert!(
            shown.answers.iter().any(|one| fits(one, &answer)),
            "{address}: the page does not show the shape of {answer}"
        );
        self.seen.insert(address.to_owned());
        answer
    }

    fn of(&mut self, address: &str, path: &str, who: &Member, values: &Value) -> Value {
        self.ask(address, path, Some(&who.token), values)
    }

    fn member(&self, answer: &Value) -> Member {
        self.world.member(answer["token"].as_str().unwrap())
    }

    /// The first owner, invitations, and what is done about people.
    fn people(&mut self) -> Member {
        let null = Value::Null;
        self.ask("GET hello", "hello", None, &null);
        let link = self.world.accounts.first_link(None).unwrap().unwrap();
        let (_, code) = link.expose().split_once("#setup=").unwrap();
        self.ask(
            "POST link/look",
            "link/look",
            None,
            &json!({ "code": code }),
        );
        let body = json!({ "code": code, "name": "ann", "password": PASSWORD });
        let answer = self.ask("POST setup", "setup", None, &body);
        let ann = self.member(&answer);

        let invite = json!({ "name": "vic", "role": "viewer" });
        let invited = self.of("POST people", "people", &ann, &invite);
        let code = json!({ "code": invited["code"] });
        self.ask("POST link/look", "link/look", None, &code);
        let body = json!({ "code": invited["code"], "password": PASSWORD });
        let answer = self.ask("POST link", "link", None, &body);
        let vic = self.member(&answer);
        let waiting = json!({ "name": "new.one", "role": "viewer" });
        self.of("POST people", "people", &ann, &waiting);
        self.of("GET people", "people", &ann, &null);
        let path = format!("people/{}", vic.id);
        let role = json!({ "role": "operator" });
        self.of("PATCH people/<id>", &path, &ann, &role);
        let link = format!("{path}/link");
        self.of("POST people/<id>/link", &link, &ann, &null);
        let out = format!("{path}/shut-out");
        self.of("POST people/<id>/shut-out", &out, &ann, &null);
        self.of("DELETE people/<id>", &path, &ann, &null);
        ann
    }

    /// Keys, and what happened.
    fn keys_and_activity(&mut self, ann: &Member) {
        let body = json!({ "name": "ci", "role": "viewer", "days": 30 });
        self.of("POST keys", "keys", ann, &body);
        let body = json!({ "old": PASSWORD, "new": OTHER, "code": null });
        self.of("POST me/password", "me/password", ann, &body);
        let (used, number) = self.world.key(ann, Operator);
        let act = json!({ "do": "start_all" }).to_string();
        self.world.send("POST", "stacks/0/act", Some(&used), &act);
        std::fs::write(
            self.world.folder.0.join(".orcargo/dev/history.jsonl"),
            concat!(
                r#"{"event":"started","time":100,"kind":"update","from":"1.0","to":"1.1","first":100,"before":null}"#,
                "\n",
                r#"{"event":"finished","time":101,"ending":"failed","message":"no"}"#,
                "\n"
            ),
        )
        .unwrap();
        self.of("GET keys", "keys", ann, &Value::Null);
        self.of("GET activity", "activity", ann, &Value::Null);
        let path = format!("keys/{number}");
        self.of("DELETE keys/<id>", &path, ann, &Value::Null);
    }

    /// The account of the one who is signed in, with and without an authenticator app.
    fn own_account(&mut self, ann: &Member) {
        let null = Value::Null;
        self.of("GET me", "me", ann, &null);
        let confirm = json!({ "password": OTHER, "code": null });
        self.of("POST me/confirm", "me/confirm", ann, &confirm);
        let address = "POST me/authenticator";
        let begun = self.of(address, "me/authenticator", ann, &json!({}));
        let secret = begun["secret"].as_str().unwrap().to_owned();
        let code = json!({ "code": self.world.code(&secret) });
        self.of(address, "me/authenticator", ann, &code);
        self.of("POST me/confirm", "me/confirm", ann, &confirm);
        let body = json!({ "old": OTHER, "new": PASSWORD, "code": null });
        self.of("POST me/password", "me/password", ann, &body);
        let body = json!({ "name": "ann", "password": OTHER, "code": null, "device": null });
        self.ask("POST session", "session", None, &body);
        self.world.pass(30);
        let code = self.world.code(&secret);
        let body = json!({ "name": "ann", "password": OTHER, "code": code, "device": "none" });
        let answer = self.ask("POST session", "session", None, &body);
        let again = self.member(&answer);
        self.of("DELETE session", "session", &again, &null);
    }

    /// The settings of the panel, and what is left.
    fn settings(&mut self, ann: &Member) {
        let null = Value::Null;
        // Somebody without an authenticator app, with a key: what requiring one would stop.
        let bob = self.world.add(ann, "bob", Operator);
        self.world.key(&bob, Viewer);
        self.of("GET settings", "settings", ann, &null);
        for required in [true, false] {
            let body = json!({ "authenticator_required": required });
            self.of("PATCH settings", "settings", ann, &body);
        }
        self.of("DELETE me/authenticator", "me/authenticator", ann, &null);
        self.of("DELETE me/sessions", "me/sessions", ann, &null);
        let stack = format!("stacks/{}", self.world.listed_stack());
        self.of("DELETE stacks/<id>", &stack, ann, &null);
    }

    /// The names of the stacks: added, looked at, given and removed.
    fn addresses(&mut self, ann: &Member) {
        let null = Value::Null;
        let stack = self.world.stack_with_addresses();
        let body =
            json!({ "stack": stack, "name": "shop.localhost", "service": "web", "port": 8080 });
        let added = self.of("POST addresses", "addresses", ann, &body);
        self.of("GET addresses", "addresses", ann, &null);
        let path = format!("addresses/{}", added["id"]);
        let look = format!("{path}/look");
        self.of("POST addresses/<id>/look", &look, ann, &null);
        self.world.free_name(stack, "free.localhost");
        let gift = json!({ "stack": stack, "name": "free.localhost" });
        self.of("POST addresses/give", "addresses/give", ann, &gift);
        self.of("DELETE addresses/<id>", &path, ann, &null);
    }
}

#[test]
fn the_page_of_the_api_shows_what_is_taken_and_answered() {
    let mut page = Page {
        world: World::empty(),
        seen: BTreeSet::new(),
    };
    let ann = page.people();
    page.keys_and_activity(&ann);
    page.own_account(&ann);
    let app = page.of(
        "POST apps/image",
        "apps/image",
        &ann,
        &json!({
            "name": "site", "image": "nginx:1.28"
        }),
    );
    let path = format!("stacks/{}/variables", app["number"]);
    page.of(
        "POST stacks/<id>/variables",
        &path,
        &ann,
        &json!({
            "name": "KEY", "value": "synthetic-secret", "secret": true
        }),
    );
    let listed = page.of("GET stacks/<id>/variables", &path, &ann, &json!(null));
    assert_eq!(listed, json!([{ "name": "KEY", "secret": true }]));
    page.of(
        "DELETE stacks/<id>/variables",
        &path,
        &ann,
        &json!({"name": "KEY"}),
    );
    page.addresses(&ann);
    page.settings(&ann);
    page.of(
        "POST apps/catalogue",
        "apps/catalogue",
        &ann,
        &json!({"name":"database","recipe":"postgresql"}),
    );
    // Every address that is not about looking at a stack or changing one is shown and was checked.
    let all: BTreeSet<String> = ADDRESSES
        .iter()
        .filter(|(method, pattern, ..)| {
            method == axum::http::Method::DELETE
                || pattern.ends_with("/variables")
                || !(pattern.starts_with("stacks") || *pattern == "problems")
        })
        .map(|(method, pattern, ..)| format!("{method} {}", pattern.replace('*', "<id>")))
        .collect();
    assert_eq!(page.seen, all);
}
