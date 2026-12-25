//! The configuration of Caddy, as JSON built from checked values. No effects here.

use std::num::NonZeroU16;

use serde_json::{json, Value};

use super::name::Name;
use super::plan::Upstream;

/// Where Caddy takes new configurations: a socket inside its container, not a port.
pub const ADMIN: &str = "unix//run/caddy-admin.sock";
/// The header that says an answer is the gateway's own, not the app's.
pub const OWN: &str = "Orcargo-Gateway";

/// One name and where it leads.
#[derive(Debug)]
pub struct Route<'a> {
    /// The name.
    pub name: &'a Name,
    /// The containers that take its visitors.
    pub upstreams: &'a [Upstream],
    /// The port inside them.
    pub port: NonZeroU16,
    /// While a change of its stack runs: the moment, in seconds since 1970, after which the gateway
    /// stops saying so by itself.
    pub updating_until: Option<u64>,
}

/// A small page. It names no stack, service or address. The styles are on the elements: braces in a
/// body could be read by Caddy as a value to fill in.
fn page(sentence: &str) -> String {
    format!(
        "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\">\
         <meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">\
         <title>Not available</title></head>\
         <body style=\"font:1.1rem/1.5 system-ui,sans-serif;max-width:32rem;margin:20vh auto;padding:0 1rem\">\
         <p>{sentence}</p></body></html>"
    )
}

fn own_answer(status: u16, sentence: &str) -> Value {
    let mut headers = json!({
        "Content-Type": ["text/html; charset=utf-8"],
        "Cache-Control": ["no-store"],
    });
    if let Some(headers) = headers.as_object_mut() {
        headers.insert(OWN.to_owned(), json!(["unavailable"]));
        if status == 503 {
            headers.insert("Retry-After".to_owned(), json!(["60"]));
        }
    }
    json!({
        "handler": "static_response",
        "status_code": status,
        "headers": headers,
        "body": page(sentence),
    })
}

const UNAVAILABLE: &str =
    "This page is not available at the moment. Please try again in a few minutes.";
const UPDATING: &str = "This app is being updated and will be back soon.";

fn handle(route: &Route<'_>) -> Value {
    let handler = if route.upstreams.is_empty() {
        own_answer(503, UNAVAILABLE)
    } else {
        let dial: Vec<Value> = route
            .upstreams
            .iter()
            .map(|up| json!({"dial": format!("{}:{}", up.container.as_str(), route.port)}))
            .collect();
        // Only a connection that could not be made is tried again, so no request is sent twice.
        let retries = dial.len() - 1;
        json!({
            "handler": "reverse_proxy",
            "upstreams": dial,
            "load_balancing": {"selection_policy": {"policy": "round_robin"}, "retries": retries},
            "transport": {"protocol": "http", "dial_timeout": "3s"},
            // A new configuration does not end the open WebSockets at once.
            "stream_close_delay": "1h",
        })
    };
    json!({"match": [{"host": [route.name]}], "handle": [handler], "terminal": true})
}

/// The whole configuration.
#[must_use]
pub fn config(routes: &[Route<'_>]) -> String {
    let mut all: Vec<Value> = routes.iter().map(handle).collect();
    all.push(json!({"handle": [own_answer(404, "There is nothing at this address.")]}));
    // What answers when the gateway itself could not get an answer. An error that the app sends is
    // no such error, and is passed on as it is.
    let failed = "{http.error.status_code} >= 502";
    let mut errors: Vec<Value> = routes
        .iter()
        .filter_map(|route| {
            let until = route.updating_until?;
            let expression = format!("{failed} && {{time.now.unix}} < {until}");
            Some(json!({
                "match": [{"host": [route.name], "expression": expression}],
                "handle": [own_answer(503, UPDATING)],
                "terminal": true,
            }))
        })
        .collect();
    errors.push(json!({
        "match": [{"expression": failed}],
        "handle": [own_answer(503, UNAVAILABLE)],
    }));
    json!({
        "admin": {"listen": ADMIN},
        "apps": {"http": {"servers": {"web": {
            "listen": [":80"],
            "automatic_https": {"disable": true},
            "routes": all,
            "errors": {"routes": errors},
        }}}},
    })
    .to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::gateway::plan::DockerName;

    fn up(container: &str) -> Upstream {
        Upstream {
            container: DockerName::parse(container).unwrap(),
            network: DockerName::parse("n").unwrap(),
        }
    }

    fn read(routes: &[Route<'_>]) -> Value {
        serde_json::from_str(&config(routes)).unwrap()
    }

    #[test]
    fn a_name_leads_to_its_containers_and_nowhere_else() {
        let (shop, blog) = (
            Name::parse("shop.localhost").unwrap(),
            Name::parse("blog.localhost").unwrap(),
        );
        let ups = [up("a-web-1"), up("a-web-2")];
        let port = NonZeroU16::new(8080).unwrap();
        let config = read(&[
            Route {
                name: &shop,
                upstreams: &ups,
                port,
                updating_until: Some(900),
            },
            Route {
                name: &blog,
                upstreams: &[],
                port,
                updating_until: None,
            },
        ]);
        assert_eq!(config["admin"]["listen"], ADMIN);
        let server = &config["apps"]["http"]["servers"]["web"];
        let proxy = &server["routes"][0]["handle"][0];
        assert_eq!(server["routes"][0]["match"][0]["host"][0], "shop.localhost");
        assert_eq!(proxy["upstreams"][0]["dial"], "a-web-1:8080");
        assert_eq!(proxy["upstreams"][1]["dial"], "a-web-2:8080");
        assert_eq!(proxy["load_balancing"]["retries"], 1);
        // A name without a container answers by itself, and so does a name nobody has.
        assert_eq!(server["routes"][1]["handle"][0]["status_code"], 503);
        assert_eq!(server["routes"][2]["handle"][0]["status_code"], 404);
    }

    #[test]
    fn an_app_that_does_not_answer_gets_a_page_that_ends_by_itself() {
        let shop = Name::parse("shop.localhost").unwrap();
        let port = NonZeroU16::new(80).unwrap();
        let ups = [up("a-web-1")];
        let config = read(&[Route {
            name: &shop,
            upstreams: &ups,
            port,
            updating_until: Some(900),
        }]);
        let errors = &config["apps"]["http"]["servers"]["web"]["errors"]["routes"];
        let updating = errors[0]["match"][0]["expression"].as_str().unwrap();
        assert!(updating.ends_with("{time.now.unix} < 900"), "{updating}");
        for one in [&errors[0]["handle"][0], &errors[1]["handle"][0]] {
            assert_eq!(one["status_code"], 503);
            assert_eq!(one["headers"]["Retry-After"][0], "60");
            let body = one["body"].as_str().unwrap();
            assert!(!body.contains(['{', '}']), "{body}");
            for inside in ["shop", "a-web", "8080", "localhost"] {
                assert!(!body.contains(inside), "{body}");
            }
        }
        assert!(errors[1]["handle"][0]["body"]
            .as_str()
            .unwrap()
            .contains("try again"));
        // Without a change that runs, only the plain page is there.
        let plain = read(&[Route {
            name: &shop,
            upstreams: &ups,
            port,
            updating_until: None,
        }]);
        let errors = &plain["apps"]["http"]["servers"]["web"]["errors"]["routes"];
        assert_eq!(errors.as_array().unwrap().len(), 1);
    }
}
