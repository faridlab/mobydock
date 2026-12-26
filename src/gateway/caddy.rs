//! The configuration of Caddy, as JSON built from checked values. No effects here.

use std::net::Ipv4Addr;
use std::num::NonZeroU16;

use serde_json::{json, Value};

use super::name::Name;
use super::plan::Upstream;

/// Where Caddy takes new configurations: a socket inside its container, not a port.
pub const SOCKET: &str = "/run/caddy-admin.sock";
/// The header that says an answer is the gateway's own, not the app's.
pub const OWN: &str = "Orcargo-Gateway";
/// Headers in which a visitor could claim to come from somewhere else. Caddy writes
/// `X-Forwarded-For` itself and takes none from a visitor.
const CLAIMED: [&str; 9] = [
    "Forwarded",
    "X-Real-IP",
    "True-Client-IP",
    "X-Client-IP",
    "CF-Connecting-IP",
    "X-Original-URL",
    "X-Rewrite-URL",
    "X-Forwarded-Prefix",
    "X-Forwarded-Port",
];

/// One name and where it leads.
#[derive(Debug)]
pub struct Route<'a> {
    /// The name.
    pub name: &'a Name,
    /// The containers that take its visitors.
    pub upstreams: &'a [Upstream],
    /// The port inside them.
    pub port: NonZeroU16,
}

/// The one page of the gateway. It names no stack, service or address. The styles are on the
/// elements: braces in a body could be read by Caddy as a value to fill in.
const PAGE: &str = "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\">\
    <meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">\
    <title>Not available</title></head>\
    <body style=\"font:1.1rem/1.5 system-ui,sans-serif;max-width:32rem;margin:20vh auto;padding:0 1rem\">\
    <p>This page is not available at the moment. It should be back soon; please try again in a few minutes.</p>\
    </body></html>";

fn unavailable(status: u16) -> Value {
    let mut headers = json!({
        "Content-Type": ["text/html; charset=utf-8"],
        "Cache-Control": ["no-store"],
        "Retry-After": ["60"],
    });
    if let Some(headers) = headers.as_object_mut() {
        headers.insert(OWN.to_owned(), json!(["unavailable"]));
    }
    json!({"handler": "static_response", "status_code": status, "headers": headers, "body": PAGE})
}

fn handle(route: &Route<'_>) -> Value {
    let handler = if route.upstreams.is_empty() {
        unavailable(503)
    } else {
        let dial: Vec<Value> = route
            .upstreams
            .iter()
            .map(|up| json!({"dial": format!("{}:{}", up.address, route.port)}))
            .collect();
        let others = dial.len() - 1;
        json!({
            "handler": "reverse_proxy",
            "upstreams": dial,
            // A connection that could not be made is tried on another container. A request that was
            // sent is never sent again: no method is one that may be.
            "load_balancing": {
                "selection_policy": {"policy": "round_robin"},
                "retries": others,
                "retry_match": [{"method": ["NEVER"]}],
            },
            "headers": {"request": {"delete": CLAIMED}},
            "transport": {"protocol": "http", "dial_timeout": "3s", "response_header_timeout": "60s"},
            // A new configuration does not end the open WebSockets at once.
            "stream_close_delay": "1h",
        })
    };
    let name = route.name.as_str();
    // Browsers may send a name with a dot at its end.
    let hosts = [name.to_owned(), format!("{name}.")];
    json!({"match": [{"host": hosts}], "handle": [handler], "terminal": true})
}

/// Ends a request that did not come in through a published port. Visitors arrive from the first
/// address of the gateway's own network; a container of a stack that routes to the gateway through
/// a network they share arrives from its own, and would get the app of another stack.
fn from_outside_only(listen: Ipv4Addr) -> Value {
    let first = Ipv4Addr::from(u32::from(listen).saturating_sub(1));
    json!({
        "match": [{"not": [{"remote_ip": {"ranges": [format!("{first}/32")]}}]}],
        "handle": [{"handler": "static_response", "abort": true}],
        "terminal": true,
    })
}

/// The whole configuration of a gateway for this machine only, listening on the one address where
/// visitors come in.
#[must_use]
pub fn config(listen: Ipv4Addr, routes: &[Route<'_>]) -> Value {
    let mut all = vec![from_outside_only(listen)];
    all.extend(routes.iter().map(handle));
    // A name nobody has: without this Caddy answers 200, and a wrong name looks healthy.
    all.push(json!({"handle": [{"handler": "static_response", "status_code": 421}]}));
    // What answers when the gateway could get no answer. An error that the app sends is no such
    // error, and is passed on as it is.
    let errors = json!([
        {"match": [{"expression": "{http.error.status_code} == 504"}], "handle": [unavailable(504)], "terminal": true},
        {"match": [{"expression": "{http.error.status_code} >= 502"}], "handle": [unavailable(503)]},
    ]);
    json!({
        "admin": {"listen": format!("unix/{SOCKET}")},
        // What Caddy would write about a request holds the address of the visitor.
        "logging": {"logs": {"default": {"exclude": ["http.log.access", "http.log.error"]}}},
        "apps": {"http": {"servers": {"web": {
            "listen": [format!("{listen}:80")],
            // Certificates are never made by a rule of Caddy's own: it would make a root
            // certificate for local names.
            "automatic_https": {"disable": true},
            "routes": all,
            "errors": {"routes": errors},
        }}}},
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn up(last: u8) -> Upstream {
        Upstream {
            container: "id".to_owned(),
            address: Ipv4Addr::new(172, 20, 0, last),
            network: "n".to_owned(),
        }
    }

    #[test]
    fn a_local_gateway_takes_visitors_from_its_own_network_only() {
        let config = config(Ipv4Addr::new(10, 0, 0, 2), &[]);
        let first = &config["apps"]["http"]["servers"]["web"]["routes"][0];
        assert_eq!(
            first["match"],
            json!([{"not": [{"remote_ip": {"ranges": ["10.0.0.1/32"]}}]}])
        );
        assert_eq!(first["handle"][0]["abort"], json!(true));
        assert_eq!(first["terminal"], json!(true));
    }

    #[test]
    fn what_a_visitor_claims_about_the_way_it_came_is_removed() {
        for header in [
            "Forwarded",
            "X-Real-IP",
            "True-Client-IP",
            "X-Original-URL",
            "X-Rewrite-URL",
            "X-Forwarded-Prefix",
            "X-Forwarded-Port",
            "X-Client-IP",
            "CF-Connecting-IP",
        ] {
            assert!(CLAIMED.contains(&header), "{header}");
        }
    }

    #[test]
    fn a_name_leads_to_addresses_and_nowhere_else() {
        let shop = Name::parse("shop.localhost").unwrap();
        let blog = Name::parse("blog.localhost").unwrap();
        let ups = [up(2), up(3)];
        let port = NonZeroU16::new(8080).unwrap();
        let config = config(
            Ipv4Addr::new(10, 0, 0, 2),
            &[
                Route {
                    name: &shop,
                    upstreams: &ups,
                    port,
                },
                Route {
                    name: &blog,
                    upstreams: &[],
                    port,
                },
            ],
        );
        assert_eq!(config["admin"]["listen"], "unix//run/caddy-admin.sock");
        let server = &config["apps"]["http"]["servers"]["web"];
        assert_eq!(server["listen"], json!(["10.0.0.2:80"]));
        assert_eq!(server["automatic_https"]["disable"], true);
        assert_eq!(
            server["routes"][1]["match"][0]["host"],
            json!(["shop.localhost", "shop.localhost."])
        );
        let proxy = &server["routes"][1]["handle"][0];
        assert_eq!(proxy["upstreams"][0]["dial"], "172.20.0.2:8080");
        assert_eq!(proxy["upstreams"][1]["dial"], "172.20.0.3:8080");
        assert_eq!(proxy["load_balancing"]["retries"], 1);
        assert_eq!(proxy["transport"]["response_header_timeout"], "60s");
        assert!(proxy["headers"]["request"]["delete"]
            .as_array()
            .unwrap()
            .contains(&json!("X-Real-IP")));
        assert_eq!(proxy["stream_close_delay"], "1h");
        // A name without a container answers by itself; a name nobody has gets no text.
        assert_eq!(server["routes"][2]["handle"][0]["status_code"], 503);
        assert_eq!(
            server["routes"][3]["handle"][0],
            json!({"handler": "static_response", "status_code": 421})
        );
        for (at, status) in [(0, 504), (1, 503)] {
            let page = &server["errors"]["routes"][at]["handle"][0];
            assert_eq!(page["status_code"], status);
            assert_eq!(page["headers"]["Cache-Control"][0], "no-store");
            let body = page["body"].as_str().unwrap();
            assert!(!body.contains(['{', '}']), "{body}");
        }
    }
}
