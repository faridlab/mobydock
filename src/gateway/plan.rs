//! Who holds which name, and where each one leads. No effects here: what the stacks ask for, what
//! Docker showed and what was held before go in, and the answer comes out.

use std::collections::{BTreeMap, BTreeSet};
use std::net::Ipv4Addr;
use std::num::NonZeroU16;
use std::path::PathBuf;

use serde::{Deserialize, Serialize};

use super::name::Name;
use crate::store::Number;

/// The most names of one stack, and of the machine.
pub const PER_STACK: usize = 20;
/// The most names of the machine.
pub const PER_MACHINE: usize = 100;
/// Networks that Docker makes itself; the gateway joins none of them.
const NOT_JOINED: [&str; 3] = ["bridge", "host", "none"];

/// The addresses of a network.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Subnet {
    base: Ipv4Addr,
    bits: u8,
}

impl Subnet {
    /// Reads `172.20.0.0/16`; nothing for another form, such as an IPv6 one.
    #[must_use]
    pub fn parse(text: &str) -> Option<Self> {
        let (base, bits) = text.split_once('/')?;
        let bits = bits.parse().ok().filter(|bits| (1..=32).contains(bits))?;
        Some(Self {
            base: base.parse().ok()?,
            bits,
        })
    }

    /// Whether the address is one of this network.
    #[must_use]
    pub fn contains(self, address: Ipv4Addr) -> bool {
        let mask = u32::MAX << (32 - u32::from(self.bits.clamp(1, 32)));
        u32::from(address) & mask == u32::from(self.base) & mask
    }
}

/// A container that takes visitors, by its address in a network of its own stack.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Upstream {
    /// The full number of the container.
    pub container: String,
    /// Its address in that network.
    pub address: Ipv4Addr,
    /// The network.
    pub network: String,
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

/// A name that is kept: who holds it, and where it led when its containers were last seen.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Held {
    /// The name.
    pub name: Name,
    /// Who holds it; nothing for one that became free while another stack waits for it.
    pub stack: Option<Number>,
    /// The service.
    pub service: String,
    /// The port inside its containers.
    pub port: NonZeroU16,
    /// The containers that take its visitors.
    pub upstreams: Vec<Upstream>,
}

/// One service of a Compose file.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Service {
    /// Whether it is on the network of the host.
    pub on_host: bool,
    /// The networks the file gives it, by the names Docker has for them.
    pub networks: Vec<String>,
}

/// What Compose says about a stack.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Project {
    /// The name Compose gives everything of the stack.
    pub name: String,
    /// The folder of its Compose file, which Compose writes on every container.
    pub folder: PathBuf,
    /// Its services.
    pub services: BTreeMap<String, Service>,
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
}

/// One network of a container.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Network {
    /// Its name.
    pub name: String,
    /// The address of the container in it; nothing for a container that does not run.
    pub address: Option<Ipv4Addr>,
    /// The addresses the network has.
    pub subnets: Vec<Subnet>,
}

impl Network {
    /// The address, when it really is one of this network.
    fn inside(&self) -> Option<Ipv4Addr> {
        self.address
            .filter(|address| self.subnets.iter().any(|subnet| subnet.contains(*address)))
    }
}

/// One container that Docker showed.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Container {
    /// Its full number.
    pub id: String,
    /// Its name.
    pub name: String,
    /// The Compose project.
    pub project: String,
    /// The service.
    pub service: String,
    /// The folder Compose started it from.
    pub folder: PathBuf,
    /// Whether it runs.
    pub running: bool,
    /// Whether it is a single command, such as a migration, and not a part of the service.
    pub one_off: bool,
    /// Its networks.
    pub networks: Vec<Network>,
}

/// How an address stands, as far as the list and Docker tell.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Standing {
    /// Another stack has the name.
    Taken(StackRef),
    /// The name became free, and a person has not said yet who gets it.
    Free,
    /// The stack, or the machine, has as many names as it may.
    TooMany,
    /// The Compose file has no such service.
    NoService,
    /// Its containers cannot be reached, and why.
    NotReachable(String),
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
}

/// The answer.
#[derive(Debug, Default, PartialEq, Eq)]
pub struct Plan {
    /// Every name that is kept, in the order of the names.
    pub held: Vec<Held>,
    /// Every address that is asked for, in the order of the names.
    pub addresses: Vec<Address>,
}

/// What a stack asks for now. One whose settings file cannot be read gives nothing up.
fn claims(stack: &Stack, held: &[Held]) -> Vec<Claim> {
    let own = |name: &Name| {
        held.iter()
            .any(|held| held.name == *name && held.stack == Some(stack.at.number))
    };
    let mut claims = match &stack.routes {
        Some(routes) => routes.clone(),
        None => held
            .iter()
            .filter(|held| held.stack == Some(stack.at.number))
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
    // What it holds already comes first, so that a limit takes no name away.
    claims.sort_by_key(|claim| !own(&claim.name));
    claims
}

/// Decides. Who has a name keeps it for as long as it asks for it. A name that becomes free while
/// another stack asks for it waits for a person; a new one goes to the stack that was added to the
/// list first. `containers` is nothing when Docker was not asked.
#[must_use]
pub fn decide(stacks: &[Stack], containers: Option<&[Container]>, held: &[Held]) -> Plan {
    let mut order: Vec<&Stack> = stacks.iter().collect();
    order.sort_by_key(|stack| stack.at.number.0);
    let mut plan = Plan::default();
    let mut asked: BTreeMap<Name, Vec<(&Stack, Claim)>> = BTreeMap::new();
    for stack in order {
        for (at, claim) in claims(stack, held).into_iter().enumerate() {
            if at < PER_STACK {
                let all = asked.entry(claim.name.clone()).or_default();
                all.push((stack, claim));
            } else {
                plan.addresses.push(Address {
                    claim,
                    stack: stack.at.clone(),
                    standing: Standing::TooMany,
                });
            }
        }
    }
    // Names that are held already are counted first.
    let mut names: Vec<(&Name, &Vec<(&Stack, Claim)>)> = asked.iter().collect();
    names.sort_by_key(|(name, _)| !held.iter().any(|held| held.name == **name));
    for (name, claimants) in names {
        let before = held.iter().find(|held| held.name == *name);
        let holder = match before {
            Some(before) => claimants
                .iter()
                .find(|(stack, _)| before.stack == Some(stack.at.number)),
            None => claimants.first(),
        };
        let full = before.is_none() && plan.held.len() >= PER_MACHINE;
        let Some((holder, claim)) = holder.filter(|_| !full) else {
            let standing = if full {
                Standing::TooMany
            } else {
                Standing::Free
            };
            if let (false, Some((_, claim))) = (full, claimants.first()) {
                plan.held.push(Held {
                    name: name.clone(),
                    stack: None,
                    service: claim.service.clone(),
                    port: claim.port,
                    upstreams: Vec::new(),
                });
            }
            for (stack, claim) in claimants {
                plan.addresses.push(Address {
                    claim: claim.clone(),
                    stack: stack.at.clone(),
                    standing: standing.clone(),
                });
            }
            continue;
        };
        let before = before.filter(|held| held.service == claim.service);
        let (standing, upstreams) = lead(holder, claim, containers, before);
        plan.held.push(Held {
            name: name.clone(),
            stack: Some(holder.at.number),
            service: claim.service.clone(),
            port: claim.port,
            upstreams,
        });
        for (stack, claim) in claimants {
            let standing = if stack.at.number == holder.at.number {
                standing.clone()
            } else {
                Standing::Taken(holder.at.clone())
            };
            plan.addresses.push(Address {
                claim: claim.clone(),
                stack: stack.at.clone(),
                standing,
            });
        }
    }
    plan.held.sort_by(|a, b| a.name.cmp(&b.name));
    plan.addresses
        .sort_by(|a, b| (&a.claim.name, a.stack.number.0).cmp(&(&b.claim.name, b.stack.number.0)));
    plan
}

impl Plan {
    /// For when Docker told of containers that could not be read: a service of which none was seen
    /// may run all the same. So it is not called stopped, and leads where it led `before`.
    #[must_use]
    pub fn with_unread(mut self, before: &[Held]) -> Self {
        for address in &mut self.addresses {
            if address.standing != Standing::Stopped {
                continue;
            }
            address.standing =
                Standing::Unknown("not every answer of Docker could be read".to_owned());
            let (name, service) = (&address.claim.name, &address.claim.service);
            let holds = |held: &&Held| {
                held.name == *name
                    && held.service == *service
                    && held.stack == Some(address.stack.number)
            };
            if let (Some(had), Some(held)) = (
                before.iter().find(holds),
                self.held.iter_mut().find(|held| held.name == *name),
            ) {
                held.upstreams.clone_from(&had.upstreams);
            }
        }
        self
    }
}

/// What of the containers that were led to before is still so: the same container, with the same
/// address in the same network.
fn still(before: Option<&Held>, containers: Option<&[Container]>) -> Vec<Upstream> {
    let all = before.map_or(&[][..], |held| &held.upstreams);
    let Some(containers) = containers else {
        return all.to_vec();
    };
    let there = |up: &&Upstream| {
        containers.iter().any(|container| {
            container.id == up.container
                && container.networks.iter().any(|network| {
                    network.name == up.network && network.inside() == Some(up.address)
                })
        })
    };
    all.iter().filter(there).cloned().collect()
}

/// Where the holder of a name leads now.
fn lead(
    stack: &Stack,
    claim: &Claim,
    containers: Option<&[Container]>,
    before: Option<&Held>,
) -> (Standing, Vec<Upstream>) {
    let unknown = |why: &str| (Standing::Unknown(why.to_owned()), still(before, containers));
    let project = match &stack.project {
        Some(Ok(project)) => project,
        Some(Err(why)) => return unknown(why),
        None => return unknown("Docker Compose has not answered yet"),
    };
    let out = |why: String| (Standing::NotReachable(why), Vec::new());
    let Some(service) = project.services.get(&claim.service) else {
        return (Standing::NoService, Vec::new());
    };
    if service.on_host {
        return out(format!("`{}` is on the network of the host", claim.service));
    }
    let Some(containers) = containers else {
        return unknown("Docker was not asked");
    };
    let named = containers.iter().filter(|container| {
        container.project == project.name
            && container.service == claim.service
            && !container.one_off
    });
    let (mut its, others): (Vec<&Container>, Vec<&Container>) =
        named.partition(|container| container.folder == project.folder);
    its.retain(|container| container.running);
    its.sort_by(|a, b| a.name.cmp(&b.name));
    if its.is_empty() {
        return match others.iter().find(|container| container.running) {
            Some(_) => out(format!(
                "containers of this project name run that Compose did not start from {}",
                project.folder.display()
            )),
            None => (Standing::Stopped, Vec::new()),
        };
    }
    let upstreams: Vec<Upstream> = its
        .iter()
        .filter_map(|container| {
            let own: BTreeSet<&str> = service
                .networks
                .iter()
                .map(String::as_str)
                .filter(|network| !NOT_JOINED.contains(network))
                .collect();
            let reached: Vec<(&str, Ipv4Addr)> = container
                .networks
                .iter()
                .filter(|network| own.contains(network.name.as_str()))
                .filter_map(|network| Some((network.name.as_str(), network.inside()?)))
                .collect();
            // The network it was reached on stays, so that nothing changes for no reason.
            let had = before.and_then(|held| {
                held.upstreams
                    .iter()
                    .find(|up| up.container == container.id)
                    .map(|up| up.network.as_str())
            });
            let (network, address) = reached
                .iter()
                .find(|(name, _)| Some(*name) == had)
                .or_else(|| reached.iter().min())?;
            Some(Upstream {
                container: container.id.clone(),
                address: *address,
                network: (*network).to_owned(),
            })
        })
        .collect();
    if upstreams.is_empty() {
        out(format!(
            "`{}` has no address in a network of its Compose file",
            claim.service
        ))
    } else {
        (Standing::Running, upstreams)
    }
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
        let network = format!("{project}_default");
        let service = |on_host| Service {
            on_host,
            networks: vec![network.clone()],
        };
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
                folder: PathBuf::from("/srv").join(project),
                services: BTreeMap::from([
                    ("web".to_owned(), service(false)),
                    ("near".to_owned(), service(true)),
                ]),
            })),
        }
    }

    /// Project `one` has `172.20.0.0/16`, `two` has `172.21.0.0/16`.
    fn container(project: &str, number: u8, running: bool) -> Container {
        let second = if project == "one" { 20 } else { 21 };
        Container {
            id: format!("{project}{number}"),
            name: format!("{project}-web-{number}"),
            project: project.to_owned(),
            service: "web".to_owned(),
            folder: PathBuf::from("/srv").join(project),
            running,
            one_off: false,
            networks: vec![Network {
                name: format!("{project}_default"),
                address: running.then(|| Ipv4Addr::new(172, second, 0, number + 1)),
                subnets: vec![Subnet::parse(&format!("172.{second}.0.0/16")).unwrap()],
            }],
        }
    }

    fn holder(plan: &Plan, of: &str) -> Option<i64> {
        let held = plan.held.iter().find(|held| held.name == name(of));
        held.unwrap().stack.map(|stack| stack.0)
    }

    fn reached(plan: &Plan) -> Vec<String> {
        plan.held
            .iter()
            .flat_map(|held| &held.upstreams)
            .map(|upstream| upstream.address.to_string())
            .collect()
    }

    fn standings(plan: &Plan) -> Vec<&Standing> {
        plan.addresses.iter().map(|one| &one.standing).collect()
    }

    #[test]
    fn who_has_a_name_keeps_it_and_a_free_one_waits_for_a_person() {
        let one = stack(1, "one", &[claim("shop", "web")]);
        let two = stack(2, "two", &[claim("shop", "web")]);
        // The second asked first, alone, and keeps the name when the first comes.
        let first = decide(std::slice::from_ref(&two), None, &[]);
        let plan = decide(&[one.clone(), two.clone()], None, &first.held);
        assert_eq!(holder(&plan, "shop"), Some(2));
        assert_eq!(plan.addresses[0].standing, Standing::Taken(two.at.clone()));
        // It gives the name up, or is taken off the list: nobody gets it by itself.
        let gave_up = [one.clone(), stack(2, "two", &[])];
        let free = decide(&gave_up, None, &plan.held);
        assert_eq!(holder(&free, "shop"), None);
        assert_eq!(standings(&free), [&Standing::Free]);
        let again = decide(&[one.clone(), two.clone()], None, &free.held);
        assert_eq!(holder(&again, "shop"), None);
        assert_eq!(standings(&again), [&Standing::Free, &Standing::Free]);
        // Once a person said who, that one holds it.
        let mut given = again.held;
        given[0].stack = Some(Number(2));
        let plan = decide(&[one.clone(), two.clone()], None, &given);
        assert_eq!(holder(&plan, "shop"), Some(2));
        // With nobody waiting, a name that is given up is forgotten.
        let alone = decide(&[stack(2, "two", &[])], None, &plan.held);
        assert_eq!(alone.held, []);
        // Both new at once: the stack that was added to the list first.
        assert_eq!(holder(&decide(&[two, one], None, &[]), "shop"), Some(1));
    }

    #[test]
    fn a_stack_and_the_machine_have_no_more_names_than_they_may() {
        let many = |stack_number: i64, count: usize| {
            let claims: Vec<Claim> = (0..count)
                .map(|at| claim(&format!("n{stack_number}-{at}"), "web"))
                .collect();
            stack(stack_number, "one", &claims)
        };
        let plan = decide(&[many(1, PER_STACK + 1)], None, &[]);
        assert_eq!(plan.held.len(), PER_STACK);
        let extra = |plan: &Plan| {
            plan.addresses
                .iter()
                .filter(|one| one.standing == Standing::TooMany)
                .count()
        };
        assert_eq!(extra(&plan), 1);
        let stacks: Vec<Stack> = (1..=6).map(|number| many(number, PER_STACK)).collect();
        let full = decide(&stacks, None, &[]);
        assert_eq!(full.held.len(), PER_MACHINE);
        assert_eq!(extra(&full), PER_STACK);
    }

    #[test]
    fn a_stack_that_cannot_be_read_keeps_its_names_and_only_what_is_still_so() {
        let containers = [container("one", 1, true)];
        let mut one = stack(1, "one", &[claim("shop", "web")]);
        let before = decide(std::slice::from_ref(&one), Some(&containers), &[]);
        one.routes = None;
        one.project = Some(Err("bad file".to_owned()));
        let two = stack(2, "two", &[claim("shop", "web")]);
        let plan = decide(&[one.clone(), two], Some(&containers), &before.held);
        assert_eq!(holder(&plan, "shop"), Some(1));
        assert_eq!(reached(&plan), ["172.20.0.2"]);
        assert_eq!(
            plan.addresses[0].standing,
            Standing::Unknown("bad file".to_owned())
        );
        // The address belongs to another container now: it is not led there.
        let mut other = container("one", 1, true);
        other.id = "another".to_owned();
        let plan = decide(&[one], Some(&[other]), &before.held);
        assert_eq!(reached(&plan), [""; 0]);
    }

    #[test]
    fn only_running_containers_of_the_service_of_this_project_and_folder_take_visitors() {
        let mut containers = vec![
            container("one", 2, true),
            container("one", 1, true),
            container("one", 3, false),
            container("two", 1, true),
        ];
        let mut migration = container("one", 4, true);
        migration.one_off = true;
        let mut same_name = container("one", 5, true);
        same_name.folder = PathBuf::from("/elsewhere");
        containers.extend([migration, same_name]);
        let one = [stack(1, "one", &[claim("shop", "web")])];
        let plan = decide(&one, Some(&containers), &[]);
        assert_eq!(reached(&plan), ["172.20.0.2", "172.20.0.3"]);
        assert_eq!(plan.addresses[0].standing, Standing::Running);
        let stopped = decide(&one, Some(&[container("one", 1, false)]), &plan.held);
        assert_eq!(stopped.addresses[0].standing, Standing::Stopped);
        assert_eq!(reached(&stopped), [""; 0]);
    }

    #[test]
    fn an_address_outside_the_networks_of_the_stack_is_refused() {
        let mut outside = container("one", 1, true);
        outside.networks[0].address = Some(Ipv4Addr::LOCALHOST);
        let mut foreign = container("one", 1, true);
        foreign.networks[0].name = "two_default".to_owned();
        let mut host = container("one", 1, true);
        host.networks[0].name = "host".to_owned();
        let mut elsewhere = container("one", 1, true);
        elsewhere.folder = PathBuf::from("/elsewhere");
        for (service, container, word) in [
            ("web", outside, "no address"),
            ("web", foreign, "no address"),
            ("web", host, "no address"),
            ("web", elsewhere, "did not start from /srv/one"),
            ("near", container("one", 1, true), "host"),
        ] {
            let one = [stack(1, "one", &[claim("shop", service)])];
            let plan = decide(&one, Some(&[container]), &[]);
            let Standing::NotReachable(why) = &plan.addresses[0].standing else {
                panic!("{:?}", plan.addresses[0].standing);
            };
            assert!(why.contains(word), "{why}");
            assert_eq!(reached(&plan), [""; 0]);
        }
        let one = [stack(1, "one", &[claim("shop", "api")])];
        let plan = decide(&one, Some(&[]), &[]);
        assert_eq!(plan.addresses[0].standing, Standing::NoService);
    }

    #[test]
    fn a_subnet_says_which_addresses_it_has() {
        let subnet = Subnet::parse("10.1.2.0/29").unwrap();
        assert!(subnet.contains(Ipv4Addr::new(10, 1, 2, 7)));
        assert!(!subnet.contains(Ipv4Addr::new(10, 1, 2, 8)));
        for bad in ["10.1.2.0", "10.1.2.0/33", "10.1.2.0/0", "fd00::/64", "x/8"] {
            assert_eq!(Subnet::parse(bad), None, "{bad}");
        }
    }
}
