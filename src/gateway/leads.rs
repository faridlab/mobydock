//! Whether a public name leads here. A certificate authority is asked for a certificate only then:
//! asking too early fails, and it refuses more tries after a few failures.
//!
//! A name leads here when every address it has, `A` and `AAAA`, is public and leads here: a request
//! sent to it on port 80 comes back with what only our gateway knows, or it is an address of this
//! machine and the gateway holds port 80 there.

use std::fmt;
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr};
use std::time::Duration;

use serde::Serialize;

use super::file::Question;
use super::name::Name;
use crate::machine::Machine;

/// Where the question is asked: under this path, then a part that only Orcargo knows.
pub const PATH: &str = "/.well-known/orcargo/";
const LIMIT: Duration = Duration::from_secs(8);
/// Addresses of the public internet, to ask which address this machine sends from. Nothing is sent
/// to them.
const OUTSIDE: [IpAddr; 2] = [
    IpAddr::V4(Ipv4Addr::new(192, 0, 2, 1)),
    IpAddr::V6(Ipv6Addr::new(0x2001, 0x4860, 0x4860, 0, 0, 0, 0, 0x8888)),
];

/// A DNS record that leads a name to this machine.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Record {
    /// `A` or `AAAA`.
    #[serde(rename = "type")]
    pub kind: &'static str,
    /// The name of the record.
    pub name: String,
    /// What it holds; nothing when the machine does not know its public address.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub value: Option<IpAddr>,
}

/// One line, for the terminal.
impl fmt::Display for Record {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{} {} → ", self.kind, self.name)?;
        match self.value {
            Some(address) => write!(f, "{address}"),
            None => f.write_str("the public address of this machine, or of its router"),
        }
    }
}

/// The answer about one name.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Leads {
    /// It leads here.
    Here,
    /// It does not, yet.
    NotYet {
        /// Why.
        why: String,
        /// The records to make.
        records: Vec<Record>,
    },
    /// It could not be told. A person may say that it does.
    NotKnown {
        /// Why.
        why: String,
        /// The records it needs.
        records: Vec<Record>,
    },
}

/// What a request to one address said.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Asked {
    Ours,
    SomebodyElse,
    Nothing,
}

/// Whether an address is one of the public internet, as far as its range says.
#[must_use]
pub fn is_public(address: IpAddr) -> bool {
    match address {
        IpAddr::V4(address) => {
            let [first, second, third, _] = address.octets();
            !(address.is_private()
                || address.is_loopback()
                || address.is_link_local()
                || address.is_broadcast()
                || address.is_documentation()
                || address.is_multicast()
                || first == 0
                // Relays of 6to4 (RFC 7526).
                || (first == 192 && second == 88 && third == 99)
                || first >= 240
                // Shared by providers (RFC 6598), for protocols (RFC 6890), for tests (RFC 2544).
                || (first == 100 && (64..128).contains(&second))
                || (first == 192 && second == 0 && third == 0)
                || (first == 198 && (18..20).contains(&second)))
        }
        // Global unicast is 2000::/3; 2001:db8::/32 and 3fff::/20 are for documentation. 6to4 and
        // Teredo (2002::/16, 2001::/32) lead to an IPv4 address that was not judged.
        IpAddr::V6(address) => {
            let [first, second, ..] = address.segments();
            first & 0xe000 == 0x2000
                && !(first == 0x2001 && (second == 0x0db8 || second == 0))
                && first != 0x2002
                && !(first == 0x3fff && second & 0xf000 == 0)
        }
    }
}

/// The records that lead a name to this machine, as far as the machine knows its own address.
fn records(machine: &dyn Machine, name: &Name) -> Vec<Record> {
    let [v4, v6] = OUTSIDE.map(|to| machine.source_address(to).filter(|from| is_public(*from)));
    let record = |kind, value| Record {
        kind,
        name: name.to_string(),
        value,
    };
    let mut records = vec![record("A", v4)];
    if v6.is_some() {
        records.push(record("AAAA", v6));
    }
    records
}

/// Asks one address, and no other: no redirect is followed, and little is read.
fn ask(machine: &dyn Machine, name: &Name, address: IpAddr, question: &Question) -> Asked {
    let to = match address {
        IpAddr::V4(address) => format!("{name}:80:{address}"),
        IpAddr::V6(address) => format!("{name}:80:[{address}]"),
    };
    let url = format!("http://{name}{PATH}{}", question.path);
    // `--disable` must be first: no .curlrc may turn on redirects or a proxy.
    let args = [
        "--disable",
        "--silent",
        "--show-error",
        "--noproxy",
        "*",
        "--proto",
        "=http",
        "--max-time",
        "5",
        "--max-filesize",
        "1024",
        "--resolve",
        &to,
        "--url",
        &url,
    ];
    match machine.run("curl", &args, LIMIT) {
        Ok(output) if output.success && output.stdout == question.answer => Asked::Ours,
        Ok(output) if output.success => Asked::SomebodyElse,
        // 63 is an answer that is too long.
        Ok(output) if output.stderr.contains("(63)") => Asked::SomebodyElse,
        _ => Asked::Nothing,
    }
}

/// Where the gateway takes its visitors.
#[derive(Debug, Clone, Copy)]
pub struct Listens {
    /// Over IPv6 too.
    pub ipv6: bool,
    /// On port 80 of this machine, where certificate authorities look.
    pub on_80: bool,
}

/// Looks up a name and judges its addresses.
#[must_use]
pub fn look(
    machine: &dyn Machine,
    name: &Name,
    question: Option<&Question>,
    gateway: Listens,
) -> Leads {
    let records = records(machine, name);
    let addresses = match machine.resolve(name.as_str()) {
        Ok(addresses) if !addresses.is_empty() => addresses,
        Ok(_) => return not_yet("the name has no address yet".to_owned(), records),
        Err(why) => return not_yet(format!("the name has no address: {why}"), records),
    };
    // A line in /etc/hosts for the machine's own name hides what DNS says to everybody else.
    if addresses.iter().all(IpAddr::is_loopback) {
        return Leads::NotKnown {
            why: "this machine answers the name itself, with a loopback address (a line in /etc/hosts?), so what \
                  the internet sees cannot be told from here"
                .to_owned(),
            records,
        };
    }
    if let Some(address) = addresses.iter().find(|address| !is_public(**address)) {
        return not_yet(
            format!("it has the address {address}, which the internet cannot reach"),
            records,
        );
    }
    let mut unknown = None;
    for address in addresses {
        let own = machine.source_address(address) == Some(address);
        if own {
            if address.is_ipv6() && !gateway.ipv6 {
                return not_yet(
                    format!(
                        "it has the address {address}, and the gateway does not listen on IPv6"
                    ),
                    records,
                );
            }
            // Elsewhere than on port 80, another program may have it: that is asked like any
            // other address.
            if gateway.on_80 {
                continue;
            }
        }
        let asked = question.map_or(Asked::Nothing, |question| {
            ask(machine, name, address, question)
        });
        match asked {
            Asked::Ours => {}
            Asked::SomebodyElse => {
                let why = if own {
                    format!(
                        "it has the address {address} of this machine, where something else answers: the gateway is \
                         not on port 80 there"
                    )
                } else {
                    format!("it has the address {address}, where something else answers")
                };
                return not_yet(why, records);
            }
            Asked::Nothing => unknown = Some(address),
        }
    }
    match unknown {
        None => Leads::Here,
        Some(address) => Leads::NotKnown {
            why: format!(
                "it has the address {address}, which gave no answer of this gateway on port 80"
            ),
            records,
        },
    }
}

fn not_yet(why: String, records: Vec<Record>) -> Leads {
    Leads::NotYet { why, records }
}

#[cfg(test)]
mod tests {
    use std::sync::Mutex;

    use super::*;
    use crate::machine::{Output, RunError};

    #[test]
    fn only_addresses_of_the_internet_are_public() {
        for address in ["93.184.216.34", "1.1.1.1", "2606:4700::1111"] {
            assert!(is_public(address.parse().unwrap()), "{address}");
        }
        for address in [
            "10.0.0.1",
            "172.16.0.1",
            "192.168.1.1",
            "127.0.1.1",
            "169.254.169.254",
            "100.64.0.1",
            "192.0.0.8",
            "203.0.113.7",
            "198.18.0.1",
            "0.0.0.0",
            "224.0.0.1",
            "255.255.255.255",
            "::1",
            "::",
            "fe80::1",
            "fd00::1",
            "2001:db8::1",
            "::ffff:93.184.216.34",
            // Ways to carry one kind of address in the other (6to4, Teredo and the 6to4 relays).
            "2002:c0a8:101::1",
            "2001::1",
            "192.88.99.1",
        ] {
            assert!(!is_public(address.parse().unwrap()), "{address}");
        }
    }

    /// DNS, the addresses of the machine and what answers on port 80, all made up.
    struct Net {
        addresses: Vec<&'static str>,
        mine: &'static str,
        /// What `curl` says: an answer, or nothing.
        answer: Option<&'static str>,
        asked: Mutex<Vec<String>>,
        /// Whether the gateway holds port 80.
        on_80: bool,
    }

    impl Net {
        fn new(
            addresses: &[&'static str],
            mine: &'static str,
            answer: Option<&'static str>,
        ) -> Self {
            Self {
                addresses: addresses.to_vec(),
                mine,
                answer,
                asked: Mutex::default(),
                on_80: true,
            }
        }

        fn elsewhere(mut self) -> Self {
            self.on_80 = false;
            self
        }

        fn look(&self, ipv6: bool) -> Leads {
            let question = Question {
                path: "abc".to_owned(),
                answer: "ours".to_owned(),
            };
            let name = Name::parse("shop.example.com").unwrap();
            let gateway = Listens {
                ipv6,
                on_80: self.on_80,
            };
            look(self, &name, Some(&question), gateway)
        }
    }

    impl Machine for Net {
        fn run(&self, _: &str, args: &[&str], _: Duration) -> Result<Output, RunError> {
            self.asked.lock().unwrap().push(args.join(" "));
            Ok(Output {
                success: self.answer.is_some(),
                stdout: self.answer.unwrap_or_default().to_owned(),
                stderr: String::new(),
            })
        }
        fn resolve(&self, _: &str) -> Result<Vec<IpAddr>, String> {
            Ok(self
                .addresses
                .iter()
                .map(|one| one.parse().unwrap())
                .collect())
        }
        fn source_address(&self, to: IpAddr) -> Option<IpAddr> {
            let mine: IpAddr = self.mine.parse().unwrap();
            (mine.is_ipv4() == to.is_ipv4()).then_some(mine)
        }
        fn feed(&self, _: &str, _: &[&str], _: &str, _: Duration) -> Result<Output, RunError> {
            unreachable!()
        }
        fn step(
            &self,
            _: &str,
            _: &[(&str, &str)],
            _: &mut dyn FnMut(&str),
        ) -> Result<bool, RunError> {
            unreachable!()
        }
        fn read(&self, _: &std::path::Path) -> std::io::Result<String> {
            unreachable!()
        }
        fn replace(&self, _: &std::path::Path, _: &str) -> std::io::Result<()> {
            unreachable!()
        }
        fn create(&self, _: &std::path::Path, _: &str) -> std::io::Result<()> {
            unreachable!()
        }
        fn list(&self, _: &std::path::Path) -> std::io::Result<Vec<String>> {
            unreachable!()
        }
        fn append(&self, _: &std::path::Path, _: &str) -> std::io::Result<()> {
            unreachable!()
        }
        fn has_variable(&self, _: &str) -> bool {
            false
        }
        fn locked(&self, _: &std::path::Path) -> bool {
            false
        }
        fn wait(&self, _: Duration) {}
        fn exists(&self, _: &std::path::Path) -> bool {
            false
        }
        fn port_in_use(&self, _: &str, _: u16) -> bool {
            false
        }
        fn now(&self) -> u64 {
            0
        }
    }

    #[test]
    fn a_name_leads_here_only_when_each_of_its_addresses_does() {
        // An address of the machine itself needs no question.
        let net = Net::new(&["93.184.216.34"], "93.184.216.34", None);
        assert_eq!(net.look(true), Leads::Here);
        assert!(net.asked.lock().unwrap().is_empty());
        // Behind a router: asked at that address and no other, without following anything.
        let net = Net::new(&["93.184.216.34"], "192.168.1.2", Some("ours"));
        assert_eq!(net.look(true), Leads::Here);
        let asked = net.asked.lock().unwrap().join("\n");
        // No file of the person's own for curl: it could turn on redirects or a proxy.
        assert!(asked.starts_with("--disable "), "{asked}");
        assert!(
            asked.contains("--resolve shop.example.com:80:93.184.216.34"),
            "{asked}"
        );
        assert!(
            asked.contains("--max-time 5 --max-filesize 1024"),
            "{asked}"
        );
        assert!(!asked.contains("--location"), "{asked}");
        assert!(
            asked.ends_with("http://shop.example.com/.well-known/orcargo/abc"),
            "{asked}"
        );
        // A second address somewhere else, such as a forgotten `AAAA`, is enough to say no.
        let net = Net::new(
            &["93.184.216.34", "2606:4700::1111"],
            "93.184.216.34",
            Some("theirs"),
        );
        assert!(
            matches!(net.look(true), Leads::NotYet { why, .. } if why.contains("2606:4700::1111"))
        );
        // No answer is not a no.
        let net = Net::new(&["93.184.216.34"], "192.168.1.2", None);
        assert!(matches!(net.look(true), Leads::NotKnown { .. }));
        // An `AAAA` of this machine does not help when the gateway is not there.
        let net = Net::new(&["2606:4700::1111"], "2606:4700::1111", None);
        assert_eq!(net.look(true), Leads::Here);
        assert!(matches!(net.look(false), Leads::NotYet { .. }));
    }

    #[test]
    fn an_own_address_is_asked_when_the_gateway_is_not_on_port_80_there() {
        let own = "93.184.216.34";
        // Another proxy holds port 80: no certificate is asked for.
        let net = Net::new(&[own], own, Some("theirs")).elsewhere();
        assert!(
            matches!(net.look(true), Leads::NotYet { why, .. } if why.contains("not on port 80")),
        );
        // Something passes port 80 on to the gateway.
        let net = Net::new(&[own], own, Some("ours")).elsewhere();
        assert_eq!(net.look(true), Leads::Here);
        let asked = net.asked.lock().unwrap().join("\n");
        assert!(asked.contains(":80:93.184.216.34"), "{asked}");
        // Nothing answers: a person may still say that the name leads here.
        let net = Net::new(&[own], own, None).elsewhere();
        assert!(matches!(net.look(true), Leads::NotKnown { .. }));
    }

    #[test]
    fn an_address_of_the_inside_is_never_asked() {
        for address in ["10.0.0.5", "169.254.169.254", "fd00::1"] {
            let net = Net::new(&["93.184.216.34", address], "192.168.1.2", Some("ours"));
            assert!(matches!(net.look(true), Leads::NotYet { .. }), "{address}");
            assert!(net.asked.lock().unwrap().is_empty(), "{address}");
        }
        // The hosts file of a server often has its own name; that says nothing about DNS.
        let net = Net::new(&["127.0.1.1"], "192.168.1.2", None);
        assert!(
            matches!(net.look(true), Leads::NotKnown { why, .. } if why.contains("/etc/hosts"))
        );
    }

    #[test]
    fn the_record_to_make_names_the_machine_when_it_knows_its_address() {
        let net = Net::new(&[], "93.184.216.34", None);
        let Leads::NotYet { records, .. } = net.look(true) else {
            panic!("no address leads nowhere");
        };
        assert_eq!(records[0].to_string(), "A shop.example.com → 93.184.216.34");
        let net = Net::new(&[], "192.168.1.2", None);
        let Leads::NotYet { records, .. } = net.look(true) else {
            panic!("no address leads nowhere");
        };
        assert_eq!(
            records,
            [Record {
                kind: "A",
                name: "shop.example.com".to_owned(),
                value: None,
            }]
        );
        assert_eq!(
            records[0].to_string(),
            "A shop.example.com → the public address of this machine, or of its router"
        );
    }
}
