//! The rules of `docs/panel.md` about people, each on a real database.

use std::sync::Barrier;

use rusqlite::params;

use super::tests::Scratch;
use super::*;
use crate::people::{
    code_at, ApiKey, AppCode, Busy, DeviceToken, Gate, KeyName, LinkCode, Moment, Name,
    NewPassword, Password, PersonId, Role, SessionId, SessionToken,
};
use crate::secret::Vault;

const PASSWORD: &str = "correct horse battery";
const OTHER: &str = "another long password";
const WRONG: &str = "not the password at all";
const DAY: u64 = 24 * 60 * 60;
/// When the tests begin.
const T: Moment = Moment(1_800_000_000);

fn name(text: &str) -> Name {
    Name::parse(text).unwrap()
}

fn password(text: &str) -> Password {
    Password::from(text.to_owned())
}

fn new_password(text: &str) -> NewPassword {
    NewPassword::parse(text.to_owned()).unwrap()
}

fn terminal() -> Terminal {
    Terminal::here()
}

/// Somebody who is signed in.
struct Member {
    id: PersonId,
    session: SessionId,
    token: SessionToken,
    device: DeviceToken,
}

struct World {
    scratch: Scratch,
    store: Store,
    gate: Gate,
    vault: Vault,
}

impl World {
    fn empty(test: &str) -> Self {
        let scratch = Scratch::new(test);
        let store = Store::create(&scratch.data()).unwrap();
        Self {
            scratch,
            store,
            gate: Gate::cheap(),
            vault: Vault::random().unwrap(),
        }
    }

    /// With the owner `ann`.
    fn new(test: &str) -> (Self, Member) {
        let mut world = Self::empty(test);
        let code = world.setup_code(T);
        let start = world
            .store
            .first_owner(&world.gate, &code, &name("ann"), &new_password(PASSWORD), T)
            .unwrap();
        let ann = world.member(start, T);
        (world, ann)
    }

    fn setup_code(&mut self, now: Moment) -> LinkCode {
        self.store
            .change(|change| change.first_owner_link(&terminal(), now))
            .unwrap()
    }

    fn member(&mut self, start: SessionStart, now: Moment) -> Member {
        let signed = self.store.session(&start.token, now).unwrap().unwrap();
        Member {
            id: signed.person,
            session: signed.session,
            token: start.token,
            device: start.device,
        }
    }

    fn change<T>(
        &mut self,
        work: impl FnOnce(&Change<'_>) -> Result<T, AccessError>,
    ) -> Result<T, AccessError> {
        self.store.change(work)
    }

    fn invite(&mut self, by: &Member, who: &str, role: Role) -> Invited {
        self.change(|change| change.invite(by.session, &name(who), role, T))
            .unwrap()
    }

    /// Invited by `by`, with their password chosen and signed in.
    fn add(&mut self, by: &Member, who: &str, role: Role) -> Member {
        let invited = self.invite(by, who, role);
        self.use_link(&invited.code, PASSWORD, T).unwrap();
        self.enter(who, PASSWORD, T)
    }

    fn use_link(
        &mut self,
        code: &LinkCode,
        chosen: &str,
        now: Moment,
    ) -> Result<String, AccessError> {
        self.store
            .use_link(&self.gate, code, &new_password(chosen), now)
    }

    fn sign_in(
        &mut self,
        who: &str,
        given: &str,
        code: Option<&AppCode>,
        device: Option<&DeviceToken>,
        now: Moment,
    ) -> Result<SignedIn, AccessError> {
        let given = password(given);
        let ask = SignIn {
            name: who,
            password: &given,
            code,
            device,
        };
        self.store.sign_in(&self.gate, &self.vault, ask, now)
    }

    fn enter(&mut self, who: &str, given: &str, now: Moment) -> Member {
        match self.sign_in(who, given, None, None, now).unwrap() {
            SignedIn::Session(start) => self.member(start, now),
            SignedIn::NeedsCode => panic!("{who} needs a code"),
        }
    }

    /// What a wrong password gets, as words.
    fn refusal(&mut self, who: &str, now: Moment) -> String {
        self.sign_in(who, WRONG, None, None, now)
            .unwrap_err()
            .to_string()
    }

    fn confirm(
        &mut self,
        by: &Member,
        given: &str,
        code: Option<&AppCode>,
        now: Moment,
    ) -> Result<Confirmed, AccessError> {
        self.store.confirm(
            &self.gate,
            &self.vault,
            by.session,
            &password(given),
            code,
            now,
        )
    }

    fn works(&mut self, member: &Member, now: Moment) -> bool {
        self.store.session(&member.token, now).unwrap().is_some()
    }

    fn key(&mut self, by: &Member, role: Role) -> ApiKey {
        self.change(|change| {
            change.make_key(by.session, &KeyName::parse("ci").unwrap(), role, None, T)
        })
        .unwrap()
        .1
    }

    fn key_works(&mut self, key: &ApiKey, now: Moment) -> bool {
        self.store.key(key, now).unwrap().is_some()
    }

    /// Sets up an authenticator app, and answers with its secret as words.
    fn authenticator(&mut self, by: &Member, now: Moment) -> String {
        let secret = self
            .store
            .change(|change| change.begin_authenticator(by.session, &self.vault, now))
            .unwrap();
        let words = secret.words().to_string();
        let code = code_at(&words, now);
        self.store
            .change(|change| change.finish_authenticator(by.session, &self.vault, &code, now))
            .unwrap();
        words
    }

    fn sql(&mut self, sql: &str) {
        self.store.connection.execute_batch(sql).unwrap();
    }

    fn number(&self, sql: &str) -> i64 {
        self.store
            .connection
            .query_row(sql, [], |row| row.get(0))
            .unwrap()
    }

    /// What happened, oldest first.
    fn happened(&self) -> Vec<(What, String, String)> {
        let mut all = self.store.activity(Role::Owner, None, 1000).unwrap();
        all.reverse();
        all.into_iter()
            .map(|entry| (entry.what, entry.by, entry.about))
            .collect()
    }

    fn count_of(&self, what: What) -> usize {
        self.happened().iter().filter(|e| e.0 == what).count()
    }

    /// Every byte of the database and its log.
    fn bytes(&self) -> Vec<u8> {
        let data = self.scratch.data();
        [DATABASE, "orcargo.db-wal"]
            .iter()
            .flat_map(|file| std::fs::read(data.join(file)).unwrap())
            .collect()
    }

    fn holds(&self, text: &[u8]) -> bool {
        self.bytes().windows(text.len()).any(|at| at == text)
    }
}

fn refused<T>(result: Result<T, AccessError>) -> AccessError {
    match result {
        Ok(_) => panic!("it was allowed"),
        Err(error) => error,
    }
}

// Who may do what.

#[test]
fn each_role_may_manage_only_those_that_the_table_says() {
    let (mut world, ann) = World::new("table");
    let actors: Vec<_> = Role::ALL
        .iter()
        .map(|role| (*role, world.add(&ann, &format!("actor-{role}"), *role)))
        .collect();
    let mut number = 0;
    for (actor, by) in &actors {
        for target in Role::ALL {
            number += 1;
            let other = world.add(&ann, &format!("other-{number}"), target);
            let allowed = actor.manages(target);
            let check = |result: Result<(), AccessError>| match result {
                Ok(()) => assert!(allowed, "{actor} about {target}"),
                Err(error) => {
                    assert!(matches!(error, AccessError::NotAllowed), "{error}");
                    assert!(!allowed, "{actor} about {target}");
                }
            };
            let who = name(&format!("new-{number}"));
            check(world.change(|c| c.invite(by.session, &who, target, T).map(drop)));
            check(world.change(|c| c.new_link(by.session, other.id, T).map(drop)));
            check(world.change(|c| c.sign_out_person(by.session, other.id, T)));
            // A role that may not be given is refused, also about somebody who may be managed.
            for new in Role::ALL {
                let both = allowed && actor.manages(new);
                let result = world.change(|c| {
                    c.set_role(by.session, other.id, new, T)?;
                    // Put back, so that every role is tried about the same one.
                    c.run(
                        "UPDATE people SET role = ?2 WHERE number = ?1",
                        params![other.id, target],
                    )?;
                    Ok(())
                });
                assert_eq!(result.is_ok(), both, "{actor}: {target} to {new}");
            }
            check(world.change(|c| c.remove_person(by.session, other.id, T)));
        }
        let listed = world.change(|c| c.people(by.session, T));
        assert_eq!(listed.is_ok(), *actor >= Role::Admin);
        let required = world.change(|c| c.require_authenticator(by.session, false, T));
        assert_eq!(required.is_ok(), *actor == Role::Owner);
        let taken = world.change(|c| c.take_off(by.session, Number(99), T));
        let expected = if *actor >= Role::Admin {
            matches!(refused(taken), AccessError::NotFound)
        } else {
            matches!(refused(taken), AccessError::NotAllowed)
        };
        assert!(expected, "{actor}");
    }
}

#[test]
fn an_admin_takes_a_stack_off_the_list() {
    let (mut world, ann) = World::new("take-off");
    let bob = world.add(&ann, "bob", Role::Admin);
    let number = world
        .change(|c| {
            Ok(c.add_stack("/srv/shop", "orcargo.yaml", "dev", "shop")?
                .unwrap())
        })
        .unwrap();
    world
        .change(|c| c.take_off(bob.session, number, T))
        .unwrap();
    assert_eq!(world.store.stacks().unwrap(), []);
    let last = world.happened().pop().unwrap();
    assert_eq!(
        last,
        (What::StackRemoved, "bob".into(), "1: shop dev".into())
    );
}

#[test]
fn nobody_changes_their_own_role_or_removes_themselves() {
    let (mut world, ann) = World::new("own");
    let bob = world.add(&ann, "bob", Role::Admin);
    for (who, role) in [(&ann, Role::Viewer), (&bob, Role::Owner)] {
        let result = world.change(|c| c.set_role(who.session, who.id, role, T));
        assert!(matches!(refused(result), AccessError::Yourself));
        let result = world.change(|c| c.remove_person(who.session, who.id, T));
        assert!(matches!(refused(result), AccessError::Yourself));
    }
}

#[test]
fn a_number_that_is_not_there_is_not_found() {
    let (mut world, ann) = World::new("not-found");
    let result = world.change(|c| c.remove_person(ann.session, PersonId(77), T));
    assert!(matches!(refused(result), AccessError::NotFound));
}

#[test]
fn two_owners_who_lower_each_other_at_the_same_moment_leave_one() {
    let (mut world, ann) = World::new("two-owners");
    let bob = world.add(&ann, "bob", Role::Owner);
    let data = world.scratch.data();
    let barrier = Barrier::new(2);
    let results: Vec<_> = std::thread::scope(|scope| {
        let threads: Vec<_> = [(ann.session, bob.id), (bob.session, ann.id)]
            .into_iter()
            .map(|(by, other)| {
                let (data, barrier) = (&data, &barrier);
                scope.spawn(move || {
                    let mut store = Store::create(data).unwrap();
                    barrier.wait();
                    store.change(|change| {
                        change.set_role(by, other, Role::Operator, T)?;
                        // Stay in the change, so that the other one is surely waiting.
                        std::thread::sleep(std::time::Duration::from_millis(50));
                        Ok::<_, AccessError>(())
                    })
                })
            })
            .collect();
        threads.into_iter().map(|t| t.join().unwrap()).collect()
    });
    assert_eq!(results.iter().filter(|r| r.is_ok()).count(), 1);
    assert!(results
        .iter()
        .any(|r| matches!(r, Err(AccessError::NotAllowed))));
    assert_eq!(
        world.number("SELECT count(*) FROM people WHERE role = 3"),
        1
    );
}

#[test]
fn an_owner_who_was_only_invited_does_not_count() {
    let (mut world, ann) = World::new("invited-owner");
    let bob = world.add(&ann, "bob", Role::Owner);
    world.invite(&ann, "cas", Role::Owner);
    // As if the one who asks could not sign in: the change would leave only an invited owner.
    world.sql("UPDATE people SET password_hash = NULL WHERE name = 'ann'");
    for result in [
        world.change(|c| c.remove_person(ann.session, bob.id, T)),
        world.change(|c| c.set_role(ann.session, bob.id, Role::Admin, T)),
    ] {
        assert!(matches!(refused(result), AccessError::LastOwner));
    }
    assert_eq!(
        world.number("SELECT count(*) FROM people WHERE role = 3"),
        3
    );
}

#[test]
fn a_role_counts_from_the_next_request_on() {
    let (mut world, ann) = World::new("next-request");
    let bob = world.add(&ann, "bob", Role::Admin);
    let cas = world.add(&ann, "cas", Role::Viewer);
    world
        .change(|c| c.set_role(ann.session, bob.id, Role::Viewer, T))
        .unwrap();
    let signed = world.store.session(&bob.token, T).unwrap().unwrap();
    assert_eq!(signed.role, Role::Viewer);
    let result = world.change(|c| c.remove_person(bob.session, cas.id, T));
    assert!(matches!(refused(result), AccessError::NotAllowed));
}

// The first owner, and links that work once.

#[test]
fn the_setup_link_works_once_for_30_minutes_and_only_while_there_are_no_people() {
    let mut world = World::empty("setup");
    assert!(!world.store.has_people().unwrap());
    let old = world.setup_code(T);
    let code = world.setup_code(T);
    let owner = |world: &mut World, code: &LinkCode, at: Moment| {
        world
            .store
            .first_owner(&world.gate, code, &name("ann"), &new_password(PASSWORD), at)
    };
    assert!(matches!(
        refused(owner(&mut world, &old, T)),
        AccessError::Link
    ));
    assert!(matches!(
        refused(owner(&mut world, &code, T.after(30 * 60))),
        AccessError::Link
    ));
    // It is not the link of a person.
    assert!(matches!(
        refused(world.use_link(&code, PASSWORD, T)),
        AccessError::Link
    ));
    let look = world.change(|c| c.look(&code, T)).unwrap();
    assert_eq!((look.kind, look.name), (LinkKind::FirstOwner, None));
    owner(&mut world, &code, T.after(30 * 60 - 1)).unwrap();
    assert!(world.store.has_people().unwrap());
    assert!(matches!(
        refused(owner(&mut world, &code, T)),
        AccessError::Link
    ));
    let again = world.change(|c| c.first_owner_link(&terminal(), T));
    assert!(matches!(refused(again), AccessError::NotFirst));
    assert_eq!(world.count_of(What::FirstOwner), 1);
}

#[test]
fn two_uses_of_the_setup_link_at_the_same_moment_make_one_owner() {
    let mut world = World::empty("two-setups");
    let code = world.setup_code(T);
    let data = world.scratch.data();
    let barrier = Barrier::new(2);
    let results: Vec<_> = std::thread::scope(|scope| {
        let threads: Vec<_> = ["ann", "bob"]
            .into_iter()
            .map(|who| {
                let (data, barrier, code) = (&data, &barrier, code.expose());
                scope.spawn(move || {
                    let mut store = Store::create(data).unwrap();
                    let gate = Gate::cheap();
                    let code = LinkCode::from(code.to_owned());
                    barrier.wait();
                    store.first_owner(&gate, &code, &name(who), &new_password(PASSWORD), T)
                })
            })
            .collect();
        threads.into_iter().map(|t| t.join().unwrap()).collect()
    });
    assert_eq!(results.iter().filter(|r| r.is_ok()).count(), 1);
    assert!(results.iter().any(|r| matches!(r, Err(AccessError::Link))));
    assert_eq!(world.number("SELECT count(*) FROM people"), 1);
}

#[test]
fn only_hashes_of_passwords_codes_tokens_and_keys_are_stored() {
    let (mut world, ann) = World::new("hashes");
    let invited = world.invite(&ann, "bob", Role::Viewer);
    let key = world.key(&ann, Role::Operator);
    for secret in [
        PASSWORD,
        invited.code.expose(),
        ann.token.expose(),
        ann.device.expose(),
        key.expose(),
    ] {
        assert!(!world.holds(secret.as_bytes()));
    }
    assert!(world.holds(&invited.code.hash().0));
    assert!(world.holds(&ann.token.hash().0));
    assert_eq!(
        world.number("SELECT password_memory FROM people WHERE name = 'ann'"),
        8,
        "the cost is kept with the password"
    );
}

#[test]
fn an_invitation_works_3_days_and_a_reset_30_minutes() {
    let (mut world, ann) = World::new("lasts");
    let three_days = T.after(3 * DAY);
    let invited = world.invite(&ann, "bob", Role::Viewer);
    let look = world
        .change(|c| c.look(&invited.code, three_days))
        .map(drop);
    assert!(matches!(refused(look), AccessError::Link));
    let late = world.use_link(&invited.code, PASSWORD, three_days);
    assert!(matches!(refused(late), AccessError::Link));
    let look = world.change(|c| c.look(&invited.code, T)).unwrap();
    assert_eq!(
        (look.kind, look.name.as_deref(), look.role),
        (LinkKind::Invitation, Some("bob"), Role::Viewer)
    );
    world
        .use_link(&invited.code, PASSWORD, Moment(three_days.0 - 1))
        .unwrap();
    let again = world.use_link(&invited.code, OTHER, T);
    assert!(matches!(refused(again), AccessError::Link));

    let reset = world
        .change(|c| c.new_link(ann.session, invited.person, T))
        .unwrap();
    let late = world.use_link(&reset, OTHER, T.after(30 * 60));
    assert!(matches!(refused(late), AccessError::Link));
    let look = world.change(|c| c.look(&reset, T)).unwrap();
    assert_eq!(look.kind, LinkKind::Reset);
    world.use_link(&reset, OTHER, T.after(30 * 60 - 1)).unwrap();
}

#[test]
fn nothing_changes_until_a_link_is_used_and_then_all_of_it() {
    let (mut world, ann) = World::new("reset-all");
    let bob = world.add(&ann, "bob", Role::Operator);
    let words = world.authenticator(&bob, T);
    let key = world.key(&bob, Role::Operator);
    let link = world
        .change(|c| c.new_link(ann.session, bob.id, T))
        .unwrap();
    // Not used: everything is as before.
    assert!(world.works(&bob, T));
    assert!(world.key_works(&key, T));
    let code = code_at(&words, T.after(30));
    let signed = world.sign_in("bob", PASSWORD, Some(&code), None, T.after(30));
    assert!(matches!(signed, Ok(SignedIn::Session(_))));

    assert_eq!(world.use_link(&link, OTHER, T).unwrap(), "bob");
    assert!(!world.works(&bob, T));
    assert!(!world.key_works(&key, T));
    let old = world.sign_in("bob", PASSWORD, None, None, T);
    assert!(matches!(refused(old), AccessError::Wrong));
    // Without a code: the authenticator app is gone.
    world.enter("bob", OTHER, T);
    assert_eq!(world.number("SELECT count(*) FROM links"), 0);
    assert_eq!(world.count_of(What::LinkUsed), 2);
}

#[test]
fn a_new_link_ends_the_older_ones_of_the_person() {
    let (mut world, ann) = World::new("older");
    let invited = world.invite(&ann, "bob", Role::Viewer);
    let other = world.invite(&ann, "cas", Role::Viewer);
    let newer = world
        .change(|c| c.new_link(ann.session, invited.person, T))
        .unwrap();
    let old = world.use_link(&invited.code, PASSWORD, T);
    assert!(matches!(refused(old), AccessError::Link));
    world.use_link(&newer, PASSWORD, T).unwrap();
    world.use_link(&other.code, PASSWORD, T).unwrap();
}

#[test]
fn a_link_ends_with_the_person_who_made_it_and_their_role_is_read_again() {
    let (mut world, ann) = World::new("maker");
    let bob = world.add(&ann, "bob", Role::Admin);
    let cas = world.add(&ann, "cas", Role::Admin);
    let first = world.invite(&bob, "dee", Role::Operator);
    let second = world.invite(&cas, "eve", Role::Operator);
    world
        .change(|c| c.set_role(ann.session, bob.id, Role::Operator, T))
        .unwrap();
    let demoted = world.use_link(&first.code, PASSWORD, T);
    assert!(matches!(refused(demoted), AccessError::Link));
    world
        .change(|c| c.remove_person(ann.session, cas.id, T))
        .unwrap();
    let removed = world.use_link(&second.code, PASSWORD, T);
    assert!(matches!(refused(removed), AccessError::Link));
}

#[test]
fn a_name_is_taken_once() {
    let (mut world, ann) = World::new("taken");
    world.invite(&ann, "bob", Role::Viewer);
    let again = world.change(|c| c.invite(ann.session, &name("BOB"), Role::Viewer, T));
    assert!(matches!(refused(again), AccessError::NameTaken));
}

#[test]
fn the_terminal_shows_a_link_only_when_the_panel_answers_on_the_port() {
    let mut world = World::empty("terminal");
    let by = terminal();
    let silent = setup_link(&mut world.store, 7000, |_| false, &by, T);
    assert!(matches!(silent, Err(LinkError::NoPanel(7000))));
    assert_eq!(world.number("SELECT count(*) FROM links"), 0);
    let link = setup_link(&mut world.store, 7000, |port| port == 7000, &by, T).unwrap();
    assert_eq!(format!("{link:?}"), "ShownLink([hidden])");
    let code = link
        .expose()
        .strip_prefix("http://127.0.0.1:7000/#setup=")
        .unwrap();
    let code = LinkCode::from(code.to_owned());
    world
        .store
        .first_owner(&world.gate, &code, &name("ann"), &new_password(PASSWORD), T)
        .unwrap();

    let nobody = reset_password(&mut world.store, &name("bob"), 7000, |_| true, &by, T);
    assert!(matches!(
        nobody,
        Err(LinkError::Access(AccessError::NotFound))
    ));
    let silent = reset_password(&mut world.store, &name("ann"), 7000, |_| false, &by, T);
    assert!(matches!(silent, Err(LinkError::NoPanel(_))));
    let link = reset_password(&mut world.store, &name("ann"), 7000, |_| true, &by, T).unwrap();
    let code = link
        .expose()
        .strip_prefix("http://127.0.0.1:7000/#link=")
        .unwrap();
    world
        .use_link(&LinkCode::from(code.to_owned()), OTHER, T)
        .unwrap();
    world.enter("ann", OTHER, T);
    let made = world.happened();
    assert!(made
        .iter()
        .any(|(what, by, _)| *what == What::LinkMade && by.starts_with("terminal: ")));
}

// Signing in.

#[test]
fn after_five_wrong_tries_each_waits_twice_as_long_up_to_30_seconds() {
    let (mut world, _) = World::new("waits");
    let mut now = T;
    for _ in 0..5 {
        assert!(matches!(
            refused(world.sign_in("ann", WRONG, None, None, now)),
            AccessError::Wrong
        ));
    }
    for wait in [1, 2, 4, 8, 16, 30, 30] {
        let early = world.sign_in("ann", PASSWORD, None, None, Moment(now.0 + wait - 1));
        assert!(matches!(refused(early), AccessError::Wait(1)), "{wait}");
        now = now.after(wait);
        let wrong = world.sign_in("ann", WRONG, None, None, now);
        assert!(matches!(refused(wrong), AccessError::Wrong), "{wait}");
    }
    // A whole sign-in begins again at zero.
    now = now.after(30);
    world.enter("ann", PASSWORD, now);
    for _ in 0..5 {
        let wrong = world.sign_in("ann", WRONG, None, None, now);
        assert!(matches!(refused(wrong), AccessError::Wrong));
    }
}

#[test]
fn a_name_that_nobody_has_is_treated_as_one_that_somebody_has() {
    let (mut world, ann) = World::new("unknown");
    world.invite(&ann, "bob", Role::Viewer);
    let story = |world: &mut World, who: &str| -> Vec<String> {
        let times = [0, 0, 0, 0, 0, 0, 1, 1, 3];
        times
            .iter()
            .map(|after| world.refusal(who, T.after(*after)))
            .collect()
    };
    let known = story(&mut world, "ann");
    for other in ["nobody", "bob", "not a name \u{7}", ""] {
        assert_eq!(story(&mut world, other), known, "{other:?}");
    }
    assert!(!known.iter().any(|words| words.contains("ann")));
}

#[test]
fn a_try_is_counted_before_it_is_checked_so_tries_together_do_not_pass() {
    let (world, _) = World::new("together-tries");
    let data = world.scratch.data();
    let barrier = Barrier::new(12);
    let results: Vec<_> = std::thread::scope(|scope| {
        let threads: Vec<_> = (0..12)
            .map(|_| {
                let (data, barrier) = (&data, &barrier);
                scope.spawn(move || {
                    let mut store = Store::create(data).unwrap();
                    let (gate, vault) = (Gate::cheap(), Vault::random().unwrap());
                    let given = password(WRONG);
                    let ask = SignIn {
                        name: "ann",
                        password: &given,
                        code: None,
                        device: None,
                    };
                    barrier.wait();
                    store.sign_in(&gate, &vault, ask, T).unwrap_err()
                })
            })
            .collect();
        threads.into_iter().map(|t| t.join().unwrap()).collect()
    });
    let checked = results
        .iter()
        .filter(|e| matches!(e, AccessError::Wrong))
        .count();
    assert_eq!(checked, 5);
    assert_eq!(
        results
            .iter()
            .filter(|e| matches!(e, AccessError::Wait(_)))
            .count(),
        7
    );
}

#[test]
fn a_stranger_slows_down_only_strangers() {
    let (mut world, ann) = World::new("device");
    for _ in 0..5 {
        world.refusal("ann", T);
    }
    let stranger = world.sign_in("ann", PASSWORD, None, None, T);
    assert!(matches!(refused(stranger), AccessError::Wait(1)));
    let other = DeviceToken::fresh().unwrap();
    let made_up = world.sign_in("ann", PASSWORD, None, Some(&other), T);
    assert!(matches!(refused(made_up), AccessError::Wait(1)));
    let known = world.sign_in("ann", PASSWORD, None, Some(&ann.device), T);
    let Ok(SignedIn::Session(start)) = known else {
        panic!("the known browser is not slowed down");
    };
    // The browser has a count of its own, with the same waits.
    for _ in 0..5 {
        let wrong = world.sign_in("ann", WRONG, None, Some(&start.device), T);
        assert!(matches!(refused(wrong), AccessError::Wrong));
    }
    let slowed = world.sign_in("ann", PASSWORD, None, Some(&start.device), T);
    assert!(matches!(refused(slowed), AccessError::Wait(1)));
    // A token of one person is not known for another.
    let bob = world.add(&ann, "bob", Role::Viewer);
    for _ in 0..5 {
        world.refusal("bob", T);
    }
    let wrong_person = world.sign_in("bob", PASSWORD, None, Some(&start.device), T);
    assert!(matches!(refused(wrong_person), AccessError::Wait(1)));
    assert!(world
        .sign_in("bob", PASSWORD, None, Some(&bob.device), T)
        .is_ok());
}

#[test]
fn counts_of_names_expire_and_there_is_a_most_of_them() {
    let (mut world, _) = World::new("counts");
    for _ in 0..5 {
        world.refusal("ann", T);
    }
    world.refusal("x1", T.after(1));
    world.refusal("x2", T.after(2));
    world
        .change(|c| Ok(c.forget_old_tries(2, "x2", T.after(2))?))
        .unwrap();
    // The smallest count goes first, whether somebody has the name or not.
    let kept: Vec<String> = world
        .change(|c| Ok(c.many("SELECT name FROM tries ORDER BY name", [], |r| r.get(0))?))
        .unwrap();
    assert_eq!(kept, ["ann", "x2"]);
    world.refusal("y", T.after(DAY + 2));
    assert_eq!(world.number("SELECT count(*) FROM tries"), 1);
}

#[test]
fn when_too_many_sign_in_the_next_one_is_told_busy_and_is_not_counted() {
    let (mut world, _) = World::new("busy");
    let gate = Gate::cheap();
    let places: Vec<_> = (0..6).map(|_| gate.enter().unwrap()).collect();
    let given = password(PASSWORD);
    let ask = SignIn {
        name: "ann",
        password: &given,
        code: None,
        device: None,
    };
    let result = world.store.sign_in(&gate, &world.vault, ask, T);
    assert!(matches!(refused(result), AccessError::Busy(Busy)));
    assert_eq!(world.number("SELECT count(*) FROM tries"), 0);
    drop(places);
    assert!(world.store.sign_in(&gate, &world.vault, ask, T).is_ok());
}

// The authenticator app.

#[test]
fn with_an_authenticator_app_the_password_alone_asks_for_the_code() {
    let (mut world, ann) = World::new("totp");
    let other = world.enter("ann", PASSWORD, T);
    let words = world.authenticator(&ann, T);
    assert!(world.works(&ann, T));
    assert!(!world.works(&other, T), "other sessions end");
    assert!(!world.holds(words.as_bytes()));
    let raw = data_encoding::BASE32_NOPAD
        .decode(words.as_bytes())
        .unwrap();
    assert!(!world.holds(&raw), "the secret is sealed");

    let needs = world.sign_in("ann", PASSWORD, None, None, T);
    assert!(matches!(needs, Ok(SignedIn::NeedsCode)));
    assert_eq!(
        world.number("SELECT wrong FROM tries"),
        0,
        "not a wrong try"
    );
    // The code that set it up does not count again.
    let used = code_at(&words, T);
    let again = world.sign_in("ann", PASSWORD, Some(&used), None, T);
    assert!(matches!(refused(again), AccessError::Wrong));
    // One step early is accepted, later, and then only later ones.
    let now = T.after(300);
    let early = code_at(&words, Moment(now.0 + 30));
    assert!(matches!(
        world.sign_in("ann", PASSWORD, Some(&early), None, now),
        Ok(SignedIn::Session(_))
    ));
    let current = code_at(&words, now);
    let older = world.sign_in("ann", PASSWORD, Some(&current), None, now);
    assert!(matches!(refused(older), AccessError::Wrong));
    assert!(world.count_of(What::WrongCode) >= 2);
}

#[test]
fn wrong_passwords_and_wrong_codes_count_together() {
    let (mut world, ann) = World::new("together-count");
    world.authenticator(&ann, T);
    let wrong = AppCode::from("000000".to_owned());
    for _ in 0..3 {
        world.refusal("ann", T);
    }
    for _ in 0..2 {
        let result = world.sign_in("ann", PASSWORD, Some(&wrong), None, T);
        assert!(matches!(refused(result), AccessError::Wrong));
    }
    let slowed = world.sign_in("ann", PASSWORD, Some(&wrong), None, T);
    assert!(matches!(refused(slowed), AccessError::Wait(1)));
}

#[test]
fn an_authenticator_is_set_up_with_a_code_of_it_and_taken_away_after_confirming() {
    let (mut world, ann) = World::new("set-up");
    let code = AppCode::from("123456".to_owned());
    let early = world
        .store
        .change(|c| c.finish_authenticator(ann.session, &world.vault, &code, T));
    assert!(matches!(refused(early), AccessError::NotBegun));
    world
        .store
        .change(|c| c.begin_authenticator(ann.session, &world.vault, T))
        .unwrap();
    let wrong = world
        .store
        .change(|c| c.finish_authenticator(ann.session, &world.vault, &code, T));
    // A code of six digits is right about once in a few hundred thousand times.
    assert!(matches!(refused(wrong), AccessError::WrongCode));
    let signed = world.store.session(&ann.token, T).unwrap().unwrap();
    assert!(!signed.authenticator, "nothing changed yet");
    world.authenticator(&ann, T);
    let other = world.sign_in("ann", PASSWORD, None, None, T);
    assert!(matches!(other, Ok(SignedIn::NeedsCode)));
    let later = T.after(10 * 60);
    let stale = world.change(|c| c.remove_authenticator(ann.session, later));
    assert!(matches!(refused(stale), AccessError::NeedsConfirm));
    let stale = world
        .store
        .change(|c| c.begin_authenticator(ann.session, &world.vault, later));
    assert!(matches!(refused(stale), AccessError::NeedsConfirm));
    world
        .change(|c| c.remove_authenticator(ann.session, T))
        .unwrap();
    world.enter("ann", PASSWORD, T);
}

#[test]
fn an_owner_can_require_an_authenticator_and_then_who_has_none_can_only_set_it_up() {
    let (mut world, ann) = World::new("required");
    let bob = world.add(&ann, "bob", Role::Admin);
    let by_admin = world.change(|c| c.require_authenticator(bob.session, true, T));
    assert!(matches!(refused(by_admin), AccessError::NotAllowed));
    world.authenticator(&ann, T);
    world
        .change(|c| c.require_authenticator(ann.session, true, T))
        .unwrap();
    let signed = world.store.session(&bob.token, T).unwrap().unwrap();
    assert!(signed.must_set_up);
    for result in [
        world.change(|c| c.people(bob.session, T).map(drop)),
        world.change(|c| c.keys(bob.session, T).map(drop)),
        world.change(|c| {
            c.invite(bob.session, &name("cas"), Role::Viewer, T)
                .map(drop)
        }),
        world.change(|c| c.sign_out_others(bob.session, T)),
        world
            .store
            .change_password(
                &world.gate,
                bob.session,
                &password(PASSWORD),
                &new_password(OTHER),
                T,
            )
            .map(drop),
    ] {
        assert!(matches!(refused(result), AccessError::NeedsAuthenticator));
    }
    assert_eq!(
        world.confirm(&bob, PASSWORD, None, T).unwrap(),
        Confirmed::Yes
    );
    world.authenticator(&bob, T);
    assert!(
        !world
            .store
            .session(&bob.token, T)
            .unwrap()
            .unwrap()
            .must_set_up
    );
    world.change(|c| c.people(bob.session, T)).unwrap();
    let taken = world.change(|c| c.remove_authenticator(bob.session, T));
    assert!(matches!(refused(taken), AccessError::AuthenticatorRequired));
}

// Sessions.

#[test]
fn a_session_ends_after_7_days_without_use_and_30_days_in_any_case() {
    let (mut world, ann) = World::new("ages");
    assert!(world.works(&ann, T.after(7 * DAY - 1)));
    let idle = world.enter("ann", PASSWORD, T);
    assert!(!world.works(&idle, T.after(7 * DAY)));
    // Used every six days, it still ends after thirty.
    let used = world.enter("ann", PASSWORD, T);
    for day in [6, 12, 18, 24] {
        assert!(world.works(&used, T.after(day * DAY)), "day {day}");
    }
    assert!(world.works(&used, T.after(30 * DAY - 1)));
    assert!(!world.works(&used, T.after(30 * DAY)));
    let change = world.change(|c| c.sign_out(used.session, T.after(30 * DAY)));
    assert!(matches!(refused(change), AccessError::SignedOut));
}

#[test]
fn last_seen_is_written_at_most_once_an_hour() {
    let (mut world, ann) = World::new("seen");
    let seen = |world: &World| world.number("SELECT max(seen) FROM sessions");
    let start = seen(&world);
    assert!(world.works(&ann, T.after(60 * 60 - 1)));
    assert_eq!(seen(&world), start);
    assert!(world.works(&ann, T.after(60 * 60)));
    assert_eq!(seen(&world), start + 60 * 60);
}

#[test]
fn a_session_ends_at_sign_out_at_removal_and_when_the_password_changes() {
    let (mut world, ann) = World::new("ends");
    let second = world.enter("ann", PASSWORD, T);
    let third = world.enter("ann", PASSWORD, T);
    assert_eq!(
        world.change(|c| c.sessions(ann.session, T)).unwrap().len(),
        3
    );
    world.change(|c| c.sign_out(second.session, T)).unwrap();
    assert!(!world.works(&second, T));

    let kept = world
        .store
        .change_password(
            &world.gate,
            ann.session,
            &password(PASSWORD),
            &new_password(OTHER),
            T,
        )
        .unwrap();
    assert_eq!(kept, []);
    assert!(world.works(&ann, T), "the one that changed it stays");
    assert!(!world.works(&third, T));
    world.enter("ann", OTHER, T);

    world.change(|c| c.sign_out_others(ann.session, T)).unwrap();
    assert_eq!(world.number("SELECT count(*) FROM sessions"), 1);

    let bob = world.add(&ann, "bob", Role::Viewer);
    world
        .change(|c| c.sign_out_person(ann.session, bob.id, T))
        .unwrap();
    assert!(!world.works(&bob, T));
    let bob = world.enter("bob", PASSWORD, T);
    world
        .change(|c| c.remove_person(ann.session, bob.id, T))
        .unwrap();
    assert!(!world.works(&bob, T));

    world.change(|c| Ok(c.end_all_sessions()?)).unwrap();
    assert!(!world.works(&ann, T));
}

#[test]
fn an_important_act_asks_for_the_password_again_after_10_minutes() {
    let (mut world, ann) = World::new("confirm");
    let other = world.enter("ann", PASSWORD, T);
    let later = T.after(10 * 60);
    let invite = |world: &mut World, by: &Member, who: &str, at| {
        world.change(|c| c.invite(by.session, &name(who), Role::Viewer, at))
    };
    invite(&mut world, &ann, "b1", Moment(later.0 - 1)).unwrap();
    let asked = invite(&mut world, &ann, "b2", later);
    assert!(matches!(refused(asked), AccessError::NeedsConfirm));
    let key = world.change(|c| {
        c.make_key(
            ann.session,
            &KeyName::parse("ci").unwrap(),
            Role::Viewer,
            None,
            later,
        )
    });
    assert!(matches!(refused(key), AccessError::NeedsConfirm));
    assert_eq!(
        world.confirm(&ann, PASSWORD, None, later).unwrap(),
        Confirmed::Yes
    );
    invite(&mut world, &ann, "b2", later).unwrap();
    // It belongs to the session.
    let still = invite(&mut world, &other, "b3", later);
    assert!(matches!(refused(still), AccessError::NeedsConfirm));
}

#[test]
fn a_confirmation_takes_the_code_when_there_is_one() {
    let (mut world, ann) = World::new("confirm-code");
    let words = world.authenticator(&ann, T);
    let later = T.after(10 * 60);
    assert_eq!(
        world.confirm(&ann, PASSWORD, None, later).unwrap(),
        Confirmed::NeedsCode
    );
    assert_eq!(world.number("SELECT wrong FROM sessions"), 0);
    let wrong = AppCode::from("000000".to_owned());
    let refusal = world.confirm(&ann, PASSWORD, Some(&wrong), later);
    assert!(matches!(refused(refusal), AccessError::Wrong));
    let code = code_at(&words, later);
    assert_eq!(
        world.confirm(&ann, PASSWORD, Some(&code), later).unwrap(),
        Confirmed::Yes
    );
}

#[test]
fn five_wrong_confirmations_end_the_session() {
    let (mut world, ann) = World::new("five-wrong");
    let other = world.enter("ann", PASSWORD, T);
    for turn in 0..4 {
        let wrong = world.confirm(&ann, WRONG, None, T);
        assert!(matches!(refused(wrong), AccessError::Wrong), "{turn}");
    }
    assert!(world.works(&ann, T));
    // The old password of a change is the same question.
    let fifth = world.store.change_password(
        &world.gate,
        ann.session,
        &password(WRONG),
        &new_password(OTHER),
        T,
    );
    assert!(matches!(refused(fifth), AccessError::Wrong));
    assert!(!world.works(&ann, T));
    assert!(world.works(&other, T));
    let gone = world.confirm(&ann, PASSWORD, None, T);
    assert!(matches!(refused(gone), AccessError::SignedOut));
    assert_eq!(world.count_of(What::SessionEnded), 1);
}

// Keys for programs.

#[test]
fn a_key_is_at_most_an_operator_lasts_at_most_a_year_and_90_days_by_default() {
    let (mut world, ann) = World::new("keys");
    let viewer = world.add(&ann, "bob", Role::Viewer);
    let ci = KeyName::parse("ci").unwrap();
    let mut make =
        |by: &Member, role, days| world.change(|c| c.make_key(by.session, &ci, role, days, T));
    for role in [Role::Admin, Role::Owner] {
        assert!(matches!(
            refused(make(&ann, role, None)),
            AccessError::KeyRole
        ));
    }
    assert!(matches!(
        refused(make(&viewer, Role::Viewer, None)),
        AccessError::NotAllowed
    ));
    for days in [0, 366] {
        let refusal = make(&ann, Role::Viewer, Some(days));
        assert!(matches!(refused(refusal), AccessError::KeyDays));
    }
    assert_eq!(
        make(&ann, Role::Viewer, Some(365)).unwrap().2,
        T.after(365 * DAY)
    );
    let (id, key, ends) = make(&ann, Role::Operator, None).unwrap();
    assert_eq!(ends, T.after(90 * DAY));
    assert!(key.expose().starts_with("orc_"));
    let holder = world.store.key(&key, T).unwrap().unwrap();
    assert_eq!(
        (holder.key, holder.person_name.as_str(), holder.role),
        (id, "ann", Role::Operator)
    );
    assert!(world.key_works(&key, Moment(ends.0 - 1)));
    assert!(!world.key_works(&key, ends));
    assert!(!world.key_works(&ApiKey::fresh().unwrap(), T));
    let listed = world.change(|c| c.keys(ann.session, T)).unwrap();
    assert_eq!(
        listed.iter().find(|k| k.id == id).unwrap().used,
        Some(Moment(ends.0 - 1))
    );
}

#[test]
fn a_key_never_outlives_its_person() {
    let (mut world, ann) = World::new("outlives");
    let bob = world.add(&ann, "bob", Role::Operator);
    let see = world.key(&bob, Role::Viewer);
    let run = world.key(&bob, Role::Operator);
    // A change of the password shows the keys, and they stay.
    let shown = world
        .store
        .change_password(
            &world.gate,
            bob.session,
            &password(PASSWORD),
            &new_password(OTHER),
            T,
        )
        .unwrap();
    assert_eq!(shown.len(), 2);
    assert!(world.key_works(&run, T));
    // A lower role ends the keys above it.
    world
        .change(|c| c.set_role(ann.session, bob.id, Role::Viewer, T))
        .unwrap();
    assert!(!world.key_works(&run, T));
    assert!(world.key_works(&see, T));
    world
        .change(|c| c.remove_person(ann.session, bob.id, T))
        .unwrap();
    assert!(!world.key_works(&see, T));
    // A reset by a link: see `nothing_changes_until_a_link_is_used_and_then_all_of_it`.
}

#[test]
fn keys_are_seen_and_ended_by_their_person_and_by_who_manages_them() {
    let (mut world, ann) = World::new("end-keys");
    let bob = world.add(&ann, "bob", Role::Admin);
    let cas = world.add(&ann, "cas", Role::Operator);
    world.key(&ann, Role::Viewer);
    world.key(&cas, Role::Operator);
    let all = world.change(|c| c.keys(ann.session, T)).unwrap();
    let (of_ann, of_cas) = (all[0].id, all[1].id);
    let seen_by_bob = world.change(|c| c.keys(bob.session, T)).unwrap();
    assert_eq!(seen_by_bob.len(), 1);
    assert_eq!(seen_by_bob[0].person_name, "cas");
    let hidden = world.change(|c| c.end_key(bob.session, of_ann, T));
    assert!(matches!(refused(hidden), AccessError::NotFound));
    let hidden = world.change(|c| c.end_key(cas.session, of_ann, T));
    assert!(matches!(refused(hidden), AccessError::NotFound));
    let later = T.after(10 * 60);
    let asked = world.change(|c| c.end_key(bob.session, of_cas, later));
    assert!(matches!(refused(asked), AccessError::NeedsConfirm));
    // One's own without the password.
    world
        .change(|c| c.end_key(cas.session, of_cas, later))
        .unwrap();
    assert_eq!(world.count_of(What::KeyEnded), 1);
}

// Who did it.

#[test]
fn signing_in_and_every_change_go_into_the_activity() {
    let (mut world, ann) = World::new("who");
    let bob = world.add(&ann, "bob", Role::Operator);
    world
        .change(|c| c.set_role(ann.session, bob.id, Role::Viewer, T))
        .unwrap();
    let happened = world.happened();
    let entry = |what, by: &str, about: &str| (what, by.to_owned(), about.to_owned());
    assert_eq!(happened[0].0, What::SetupLink);
    assert_eq!(
        happened[1..],
        [
            entry(What::FirstOwner, "ann", "ann"),
            entry(What::Invited, "ann", "bob as operator"),
            entry(What::LinkUsed, "bob", "bob"),
            entry(What::SignedIn, "bob", "bob"),
            entry(What::RoleChanged, "ann", "bob: operator to viewer"),
        ]
    );
}

#[test]
fn wrong_tries_go_into_the_activity_after_the_fifth() {
    let (mut world, _) = World::new("sixth");
    for _ in 0..5 {
        world.refusal("ann", T);
        world.refusal("typed-something", T);
    }
    assert_eq!(world.count_of(What::WrongTry), 0);
    world.refusal("ann", T.after(1));
    world.refusal("typed-something", T.after(1));
    let tries: Vec<_> = world
        .happened()
        .into_iter()
        .filter(|entry| entry.0 == What::WrongTry)
        .map(|entry| entry.2)
        .collect();
    // What was typed for a name that nobody has is not kept: it can be a password.
    assert_eq!(tries, ["ann", "a name nobody has"]);
}
