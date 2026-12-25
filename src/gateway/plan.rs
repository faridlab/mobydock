//! Who holds which name, and where each one leads. No effects here: what the stacks ask for, what
//! Docker showed and what was held before go in, and the answer comes out.

use std::collections::{BTreeMap, BTreeSet};
use std::num::NonZeroU16;
use std::path::PathBuf;

use serde::{Deserialize, Serialize};

use super::name::Name;
use crate::store::Number;

/// Networks that Docker makes itself. Containers on them are not found by their name.
const NOT_JOINED: [&str; 3] = ["bridge", "host", "none"];

/// A name of a container or a network, as Docker allows them: nothing that a configuration could
/// read as something else.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(try_from = "String", into = "String")]
pub struct DockerName(String);

impl DockerName {
    /// Reads a name; nothing when Docker could not have given it.
    #[must_use]
    pub fn parse(text: &str) -> Option<Self> {
        let good = text.starts_with(|c: char| c.is_ascii_alphanumeric())
            && text
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || "_.-".contains(c));
        good.then(|| Self(text.to_owned()))
    }

    /// The name as text.
    #[must_use]
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl TryFrom<String> for DockerName {
    type Error = &'static str;

    fn try_from(text: String) -> Result<Self, Self::Error> {
        Self::parse(&text).ok_or("not a name of Docker")
    }
}

impl From<DockerName> for String {
    fn from(name: DockerName) -> Self {
        name.0
    }
}

/// A container that takes visitors, and the network on which the gateway reaches it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Upstream {
    /// The container.
    pub container: DockerName,
    /// The network.
    pub network: DockerName,
}

/// A stack as a person knows it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct StackRef {
    /// Its number in the list.
    pub number: Number,
    /// Its name.
    pub name: String,
    /// Its environment.
    pub environment: String,
    /// Its folder.
    pub folder: PathBuf,
}

/// One address that a stack asks for.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Claim {
    /// The name.
    pub name: Name,
    /// The service of the Compose file.
    pub service: String,
    /// The port inside its containers.
    pub port: NonZeroU16,
    /// The number of the address when a person added it; nothing for one of the settings file.
    pub added: Option<i64>,
}

/// A name that a stack holds, and where it led when its containers were last seen.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Held {
    /// The name.
    pub name: Name,
    /// Who holds it.
    pub stack: Number,
    /// The service.
    pub service: String,
    /// The port inside its containers.
    pub port: NonZeroU16,
    /// The containers that take its visitors.
    pub upstreams: Vec<Upstream>,
}

/// What Compose says about a stack.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Project {
    /// The name Compose gives everything of the stack.
    pub name: String,
    /// Each service, and whether it is on the network of the host.
    pub services: BTreeMap<String, bool>,
}

/// A stack of the list, as far as it could be looked at.
#[derive(Debug, Clone)]
pub struct Stack {
    /// Which one.
    pub at: StackRef,
    /// The addresses of its settings file; nothing when that cannot be read or believed.
    pub routes: Option<Vec<Claim>>,
    /// The addresses a person added to it.
    pub added: Vec<Claim>,
    /// What Compose says; nothing while it has not answered.
    pub project: Option<Result<Project, String>>,
    /// Whether an update or another change of it runs now.
    pub updating: bool,
}

/// One container that Docker showed.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Container {
    /// Its name.
    pub name: String,
    /// The Compose project.
    pub project: String,
    /// The service.
    pub service: String,
    /// Whether it runs.
    pub running: bool,
    /// Whether it is a single command, such as a migration, and not a part of the service.
    pub one_off: bool,
    /// Its networks.
    pub networks: Vec<String>,
}

/// How an address stands, as far as the list and Docker tell.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Standing {
    /// Another stack has the name.
    Taken(StackRef),
    /// The Compose file has no such service.
    NoService,
    /// Its containers are on no network that the gateway can join.
    NotReachable,
    /// It could not be looked at, and why.
    Unknown(String),
    /// No container of the service runs.
    Stopped,
    /// A container of the service runs.
    Running,
}

/// One address that somebody asks for.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Address {
    /// The claim.
    pub claim: Claim,
    /// Who makes it.
    pub stack: StackRef,
    /// How it stands.
    pub standing: Standing,
    /// Whether a change of its stack runs.
    pub updating: bool,
}

/// The answer.
#[derive(Debug, Default, PartialEq, Eq)]
pub struct Plan {
    /// Who holds each name now, in the order of the names.
    pub held: Vec<Held>,
    /// Every address that is asked for, in the order of the names.
    pub addresses: Vec<Address>,
}

/// What a stack asks for now. One whose settings file cannot be read has not given anything up.
fn claims(stack: &Stack, held: &[Held]) -> Vec<Claim> {
    let mut claims = match &stack.routes {
        Some(routes) => routes.clone(),
        None => held
            .iter()
            .filter(|held| held.stack == stack.at.number)
            .filter(|held| !stack.added.iter().any(|claim| claim.name == held.name))
            .map(|held| Claim {
                name: held.name.clone(),
                service: held.service.clone(),
                port: held.port,
                added: None,
            })
            .collect(),
    };
    // The settings file wins over what was added for the same name.
    for added in &stack.added {
        if !claims.iter().any(|claim| claim.name == added.name) {
            claims.push(added.clone());
        }
    }
    claims
}

/// Decides. Who has a name keeps it for as long as it asks for it; a name that is free goes to the
/// stack that was added to the list first. `containers` is nothing when Docker was not asked.
#[must_use]
pub fn decide(stacks: &[Stack], containers: Option<&[Container]>, held: &[Held]) -> Plan {
    let mut order: Vec<&Stack> = stacks.iter().collect();
    order.sort_by_key(|stack| stack.at.number.0);
    let asked: Vec<(&Stack, Claim)> = order
        .iter()
        .flat_map(|stack| claims(stack, held).into_iter().map(|claim| (*stack, claim)))
        .collect();
    let mut holders: BTreeMap<&Name, (&Stack, &Claim)> = BTreeMap::new();
    for (stack, claim) in &asked {
        let had = held
            .iter()
            .any(|held| held.name == claim.name && held.stack == stack.at.number);
        if had || !holders.contains_key(&claim.name) {
            holders.insert(&claim.name, (stack, claim));
        }
    }

    let mut plan = Plan::default();
    for (stack, claim) in &asked {
        let Some((holder, _)) = holders.get(&claim.name) else {
            continue;
        };
        let standing = if holder.at.number == stack.at.number {
            let before = held.iter().find(|held| {
                held.name == claim.name
                    && held.stack == stack.at.number
                    && held.service == claim.service
            });
            let (standing, upstreams) = lead(stack, claim, containers, before);
            plan.held.push(Held {
                name: claim.name.clone(),
                stack: stack.at.number,
                service: claim.service.clone(),
                port: claim.port,
                upstreams,
            });
            standing
        } else {
            Standing::Taken(holder.at.clone())
        };
        plan.addresses.push(Address {
            claim: claim.clone(),
            stack: stack.at.clone(),
            standing,
            updating: stack.updating,
        });
    }
    plan.held.sort_by(|a, b| a.name.cmp(&b.name));
    plan.addresses
        .sort_by(|a, b| (&a.claim.name, a.stack.number.0).cmp(&(&b.claim.name, b.stack.number.0)));
    plan
}

/// A container that Compose is replacing is called `<12 hex digits>_<its name>` for a moment.
fn being_replaced(name: &str) -> bool {
    name.split_once('_').is_some_and(|(before, _)| {
        before.len() == 12 && before.chars().all(|c| c.is_ascii_hexdigit())
    })
}

/// Where the holder of a name leads now. What cannot be seen stays as it was.
fn lead(
    stack: &Stack,
    claim: &Claim,
    containers: Option<&[Container]>,
    before: Option<&Held>,
) -> (Standing, Vec<Upstream>) {
    let kept = || before.map_or_else(Vec::new, |held| held.upstreams.clone());
    let unknown = |why: &str| (Standing::Unknown(why.to_owned()), kept());
    let project = match &stack.project {
        Some(Ok(project)) => project,
        Some(Err(why)) => return unknown(why),
        None => return unknown("Docker Compose has not answered yet"),
    };
    let Some(&on_host) = project.services.get(&claim.service) else {
        return (Standing::NoService, Vec::new());
    };
    if on_host {
        return (Standing::NotReachable, Vec::new());
    }
    let Some(containers) = containers else {
        return unknown("Docker was not asked");
    };
    let mut its: Vec<&Container> = containers
        .iter()
        .filter(|container| {
            container.project == project.name
                && container.service == claim.service
                && !container.one_off
                && !being_replaced(&container.name)
        })
        .collect();
    if its.is_empty() {
        return (Standing::Stopped, kept());
    }
    its.sort_by(|a, b| a.name.cmp(&b.name));
    let upstreams: Vec<Upstream> = its
        .iter()
        .filter_map(|container| {
            let container_name = DockerName::parse(&container.name)?;
            let networks: BTreeSet<&str> = container
                .networks
                .iter()
                .map(String::as_str)
                .filter(|network| !NOT_JOINED.contains(network))
                .collect();
            // The network it was reached on stays, so that nothing changes for no reason.
            let had = before.and_then(|held| {
                held.upstreams.iter().find(|upstream| {
                    upstream.container == container_name
                        && networks.contains(upstream.network.as_str())
                })
            });
            let network = match had {
                Some(upstream) => upstream.network.clone(),
                None => DockerName::parse(networks.first()?)?,
            };
            Some(Upstream {
                container: container_name,
                network,
            })
        })
        .collect();
    let standing = if upstreams.is_empty() {
        Standing::NotReachable
    } else if its.iter().any(|container| container.running) {
        Standing::Running
    } else {
        Standing::Stopped
    };
    (standing, upstreams)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn name(text: &str) -> Name {
        Name::parse(&format!("{text}.localhost")).unwrap()
    }

    fn claim(of: &str, service: &str) -> Claim {
        Claim {
            name: name(of),
            service: service.to_owned(),
            port: NonZeroU16::new(80).unwrap(),
            added: None,
        }
    }

    fn stack(number: i64, project: &str, routes: &[Claim]) -> Stack {
        Stack {
            at: StackRef {
                number: Number(number),
                name: project.to_owned(),
                environment: "dev".to_owned(),
                folder: PathBuf::from(project),
            },
            routes: Some(routes.to_vec()),
            added: Vec::new(),
            project: Some(Ok(Project {
                name: project.to_owned(),
                services: BTreeMap::from([("web".to_owned(), false), ("near".to_owned(), true)]),
            })),
            updating: false,
        }
    }

    fn container(project: &str, number: u32, running: bool) -> Container {
        Container {
            name: format!("{project}-web-{number}"),
            project: project.to_owned(),
            service: "web".to_owned(),
            running,
            one_off: false,
            networks: vec![format!("{project}_default")],
        }
    }

    fn holder(plan: &Plan, of: &str) -> i64 {
        let held = plan.held.iter().find(|held| held.name == name(of));
        held.unwrap().stack.0
    }

    fn reached(plan: &Plan) -> Vec<&str> {
        plan.held
            .iter()
            .flat_map(|held| &held.upstreams)
            .map(|upstream| upstream.container.as_str())
            .collect()
    }

    #[test]
    fn who_has_a_name_keeps_it_and_the_other_is_told_who() {
        let one = stack(1, "one", &[claim("shop", "web")]);
        let two = stack(2, "two", &[claim("shop", "web")]);
        // The second asked first, alone, and keeps the name when the first comes.
        let first = decide(std::slice::from_ref(&two), None, &[]);
        let both = [one.clone(), two.clone()];
        let plan = decide(&both, None, &first.held);
        assert_eq!(holder(&plan, "shop"), 2);
        let refused = &plan.addresses[0];
        assert_eq!(refused.stack.number, Number(1));
        assert_eq!(refused.standing, Standing::Taken(two.at.clone()));
        // It moves only when its holder gives it up.
        let gave_up = [one.clone(), stack(2, "two", &[])];
        assert_eq!(holder(&decide(&gave_up, None, &plan.held), "shop"), 1);
        assert_eq!(holder(&decide(&[one], None, &plan.held), "shop"), 1);
        // Both new at once: the stack that was added to the list first.
        let back = [two, stack(1, "one", &[claim("shop", "web")])];
        assert_eq!(holder(&decide(&back, None, &[]), "shop"), 1);
    }

    #[test]
    fn a_stack_that_cannot_be_read_keeps_its_names_and_where_they_led() {
        let containers = [container("one", 1, true)];
        let mut one = stack(1, "one", &[claim("shop", "web")]);
        let before = decide(std::slice::from_ref(&one), Some(&containers), &[]);
        one.routes = None;
        one.project = None;
        let two = stack(2, "two", &[claim("shop", "web")]);
        let plan = decide(&[one.clone(), two], Some(&containers), &before.held);
        assert_eq!(holder(&plan, "shop"), 1);
        assert_eq!(reached(&plan), ["one-web-1"]);
        assert!(matches!(plan.addresses[0].standing, Standing::Unknown(_)));
        // The same when only Compose fails, and the reason is told.
        one.routes = Some(vec![claim("shop", "web")]);
        one.project = Some(Err("bad file".to_owned()));
        let plan = decide(&[one], Some(&containers), &before.held);
        assert_eq!(reached(&plan), ["one-web-1"]);
        assert_eq!(
            plan.addresses[0].standing,
            Standing::Unknown("bad file".to_owned())
        );
    }

    #[test]
    fn every_container_of_the_service_takes_visitors_and_no_other() {
        let mut containers = vec![
            container("one", 2, true),
            container("one", 1, false),
            container("two", 1, true),
        ];
        let mut migration = container("one", 3, true);
        migration.one_off = true;
        let mut replaced = container("one", 1, false);
        replaced.name = "0123456789ab_one-web-1".to_owned();
        containers.extend([migration, replaced]);
        let one = [stack(1, "one", &[claim("shop", "web")])];
        let plan = decide(&one, Some(&containers), &[]);
        assert_eq!(reached(&plan), ["one-web-1", "one-web-2"]);
        assert_eq!(plan.addresses[0].standing, Standing::Running);
    }

    #[test]
    fn a_stopped_stack_keeps_its_address() {
        let one = [stack(1, "one", &[claim("shop", "web")])];
        let up = decide(&one, Some(&[container("one", 1, true)]), &[]);
        for containers in [vec![], vec![container("one", 1, false)]] {
            let down = decide(&one, Some(&containers), &up.held);
            assert_eq!(down.addresses[0].standing, Standing::Stopped);
            assert_eq!(down.held, up.held);
        }
    }

    #[test]
    fn a_service_that_is_missing_or_out_of_reach_leads_nowhere() {
        let mut host = container("one", 1, true);
        host.networks = vec!["host".to_owned()];
        let mut plain = container("one", 1, true);
        plain.networks = vec!["bridge".to_owned()];
        for (service, containers, standing) in [
            ("api", container("one", 1, true), Standing::NoService),
            ("near", host.clone(), Standing::NotReachable),
            ("web", host, Standing::NotReachable),
            ("web", plain, Standing::NotReachable),
        ] {
            let one = [stack(1, "one", &[claim("shop", service)])];
            let plan = decide(&one, Some(&[containers]), &[]);
            assert_eq!(plan.addresses[0].standing, standing, "{service}");
            assert!(reached(&plan).is_empty());
        }
    }

    #[test]
    fn the_network_stays_the_one_it_was_reached_on() {
        let mut two = container("one", 1, true);
        two.networks = vec!["b".to_owned()];
        let one = [stack(1, "one", &[claim("shop", "web")])];
        let before = decide(&one, Some(std::slice::from_ref(&two)), &[]);
        two.networks = vec!["a".to_owned(), "b".to_owned()];
        let after = decide(&one, Some(&[two]), &before.held);
        assert_eq!(after.held[0].upstreams[0].network.as_str(), "b");
    }

    #[test]
    fn a_name_of_docker_holds_nothing_a_configuration_would_read() {
        for bad in [
            "",
            "{env.HOME}",
            "a\"b",
            "a b",
            "a\nb",
            "a/b",
            "-a",
            "a:80",
        ] {
            assert_eq!(DockerName::parse(bad), None, "{bad:?}");
        }
        assert!(DockerName::parse("shop-web_1.x").is_some());
    }
}
