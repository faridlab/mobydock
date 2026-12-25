//! The rules of `docs/panel.md` about people, each on a real database.

use std::sync::{Arc, Barrier, Mutex};

use rusqlite::params;

use super::sign_in::Counter;
use super::tests::Scratch;
use super::*;
use crate::asker::Asker;
use crate::asker::Role;
use crate::people::{
    code_at, ApiKey, AppCode, BucketKey, Busy, DeviceToken, Gate, KeyName, LinkCode, Moment, Name,
    NewPassword, Password, PersonId, SessionId, SessionToken, Standing,
};
use crate::secret::{Place, Vault};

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

fn terminal() -> &'static Asker {
    static USER: std::sync::LazyLock<Asker> = std::sync::LazyLock::new(|| Asker::Terminal {
        user: "root".to_owned(),
    });
    &USER
}

/// The name of who did it, as words for a test.
fn named(by: Option<Asker>) -> String {
    match by {
        None => String::new(),
        Some(Asker::Person { name, .. }) => name,
        Some(Asker::Terminal { user }) => format!("terminal: {user}"),
        Some(other) => format!("{other:?}"),
    }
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
            .change(|change| change.first_owner_link(Some(terminal()), now))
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
    ) -> Result<SessionStart, AccessError> {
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

    fn change_password(
        &mut self,
        by: &Member,
        old: &str,
        new: &str,
        code: Option<&AppCode>,
        now: Moment,
    ) -> Result<PasswordChange, AccessError> {
        self.store.change_password(
            &self.gate,
            &self.vault,
            by.session,
            &password(old),
            &new_password(new),
            code,
            now,
        )
    }

    fn terminal_reset(&mut self, who: &str) -> ResetLink {
        self.change(|change| change.reset_link(Some(terminal()), &name(who), T))
            .unwrap()
    }

    fn link_works(&mut self, code: &LinkCode) -> bool {
        self.change(|change| change.look(code, T)).is_ok()
    }

    fn take_back(&mut self, who: &str) -> ResetLink {
        self.change(|change| change.take_back_panel(Some(terminal()), &name(who), T))
            .unwrap()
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
            .map(|entry| (entry.what, named(entry.by), entry.about))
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
            check(world.change(|c| c.shut_out(by.session, other.id, T)));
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
    let again = world.change(|c| c.first_owner_link(Some(terminal()), T));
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

    let start = world.use_link(&link, OTHER, T).unwrap();
    assert!(!world.works(&bob, T));
    assert!(!world.key_works(&key, T));
    let old = world.sign_in("bob", PASSWORD, None, None, T);
    assert!(matches!(refused(old), AccessError::Wrong));
    // It signs in, and without a code: the authenticator app is gone.
    assert_eq!(world.member(start, T).id, bob.id);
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
    let by = Some(terminal());
    let silent = setup_link(&mut world.store, 7000, |_| false, by, T);
    assert!(matches!(silent, Err(LinkError::NoPanel(7000))));
    assert_eq!(world.number("SELECT count(*) FROM links"), 0);
    let link = setup_link(&mut world.store, 7000, |port| port == 7000, by, T).unwrap();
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

    let nobody = reset_password(&mut world.store, &name("bob"), 7000, |_| true, by, T);
    assert!(matches!(
        nobody,
        Err(LinkError::Access(AccessError::NotFound))
    ));
    let silent = reset_password(&mut world.store, &name("ann"), 7000, |_| false, by, T);
    assert!(matches!(silent, Err(LinkError::NoPanel(_))));
    let reset = reset_password(&mut world.store, &name("ann"), 7000, |_| true, by, T).unwrap();
    assert!(reset.no_owner_can_sign_in);
    let code = reset
        .link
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
    // A right sign-in takes back its own try and leaves the count.
    now = now.after(30);
    world.enter("ann", PASSWORD, now);
    let early = world.sign_in("ann", WRONG, None, None, now);
    assert!(matches!(refused(early), AccessError::Wait(30)));
    // A day without tries begins again at zero.
    now = now.after(25 * 3600);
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
    let (data, vault) = (world.scratch.data(), &world.vault);
    let barrier = Barrier::new(12);
    let results: Vec<_> = std::thread::scope(|scope| {
        let threads: Vec<_> = (0..12)
            .map(|_| {
                let (data, barrier) = (&data, &barrier);
                scope.spawn(move || {
                    let mut store = Store::create(data).unwrap();
                    let gate = Gate::cheap();
                    let given = password(WRONG);
                    let ask = SignIn {
                        name: "ann",
                        password: &given,
                        code: None,
                        device: None,
                    };
                    barrier.wait();
                    store.sign_in(&gate, vault, ask, T).unwrap_err()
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
fn a_flood_of_other_names_never_takes_away_the_count_of_one() {
    let (mut world, _) = World::new("flood");
    for _ in 0..5 {
        world.refusal("ann", T);
    }
    let vault = &world.vault;
    world
        .store
        .change(|change| {
            for number in 0..10_001 {
                let bucket = change.bucket(vault, &format!("x{number}"))?;
                for _ in 0..5 {
                    change.count(Counter::Name(bucket), T)?.ok();
                }
            }
            Ok::<_, AccessError>(())
        })
        .unwrap();
    let waits = world.sign_in("ann", PASSWORD, None, None, T);
    assert!(matches!(refused(waits), AccessError::Wait(1)));
    assert!(world.number("SELECT count(*) FROM tries") <= 65_536);
}

#[test]
fn what_was_typed_as_a_name_is_not_kept_and_counts_expire() {
    let (mut world, _) = World::new("typed");
    for _ in 0..5 {
        world.refusal("a-password-typed-as-name", T);
    }
    assert!(!world.holds(b"a-password-typed-as-name"));
    // Folded: capitals and spaces around it make no other count.
    let folded = world.sign_in(" A-Password-Typed-As-Name ", WRONG, None, None, T);
    assert!(matches!(refused(folded), AccessError::Wait(1)));
    let later = world.sign_in("a-password-typed-as-name", WRONG, None, None, T.after(DAY));
    assert!(matches!(refused(later), AccessError::Wrong));
    assert_eq!(world.number("SELECT wrong FROM tries"), 1);
}

#[test]
fn when_too_many_sign_in_the_next_one_is_told_busy_and_is_not_counted() {
    let (mut world, _) = World::new("busy");
    let gate = Gate::cheap();
    let places: Vec<_> = (0..6)
        .map(|_| gate.enter(Standing::Known(None)).unwrap())
        .collect();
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
            .change_password(&bob, PASSWORD, OTHER, None, T)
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

    let changed = world.change_password(&ann, PASSWORD, OTHER, None, T);
    assert_eq!(changed.unwrap(), PasswordChange::Changed(Vec::new()));
    assert!(world.works(&ann, T), "the one that changed it stays");
    assert!(!world.works(&third, T));
    world.enter("ann", OTHER, T);

    world.change(|c| c.sign_out_others(ann.session, T)).unwrap();
    assert_eq!(world.number("SELECT count(*) FROM sessions"), 1);

    let bob = world.add(&ann, "bob", Role::Viewer);
    world
        .change(|c| c.shut_out(ann.session, bob.id, T))
        .unwrap();
    assert!(!world.works(&bob, T));
    let cas = world.add(&ann, "cas", Role::Viewer);
    world
        .change(|c| c.remove_person(ann.session, cas.id, T))
        .unwrap();
    assert!(!world.works(&cas, T));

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
    let fifth = world.change_password(&ann, WRONG, OTHER, None, T);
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
    let changed = world.change_password(&bob, PASSWORD, OTHER, None, T);
    assert!(matches!(changed, Ok(PasswordChange::Changed(keys)) if keys.len() == 2));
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

// A recovery that a thief cannot undo.

#[test]
fn a_change_of_the_password_ends_no_link() {
    let (mut world, ann) = World::new("keeps-links");
    let bob = world.add(&ann, "bob", Role::Admin);
    let page = world
        .change(|c| c.new_link(ann.session, bob.id, T))
        .unwrap();
    world
        .change_password(&bob, PASSWORD, OTHER, None, T)
        .unwrap();
    assert!(world.link_works(&page));
}

#[test]
fn a_link_of_the_page_never_ends_or_replaces_one_of_the_terminal() {
    let (mut world, ann) = World::new("terminal-stays");
    let bob = world.add(&ann, "bob", Role::Admin);
    let terminal_link = world.terminal_reset("bob").code;
    let first = world
        .change(|c| c.new_link(ann.session, bob.id, T))
        .unwrap();
    let second = world
        .change(|c| c.new_link(ann.session, bob.id, T))
        .unwrap();
    assert!(!world.link_works(&first), "the page replaces its own");
    assert!(world.link_works(&terminal_link));
    world.use_link(&second, OTHER, T).unwrap();
    assert!(!world.link_works(&second));
    assert!(world.link_works(&terminal_link), "using one of the page");
    // Another one of the terminal does replace it, and using it ends all.
    let newer = world.terminal_reset("bob").code;
    assert!(!world.link_works(&terminal_link));
    let page = world
        .change(|c| c.new_link(ann.session, bob.id, T))
        .unwrap();
    world.use_link(&newer, OTHER, T).unwrap();
    assert!(!world.link_works(&newer) && !world.link_works(&page));
    // Removing the person ends it.
    let last = world.terminal_reset("bob").code;
    world
        .change(|c| c.remove_person(ann.session, bob.id, T))
        .unwrap();
    assert!(!world.link_works(&last));
}

/// An admin with everything that lets somebody in: sessions, a key, an authenticator app, and an
/// invitation they made.
fn with_everything(world: &mut World, ann: &Member) -> (Member, ApiKey, LinkCode) {
    let bob = world.add(ann, "bob", Role::Admin);
    let invited = world.invite(&bob, "cas", Role::Viewer);
    let key = world.key(&bob, Role::Operator);
    world.authenticator(&bob, T);
    (bob, key, invited.code)
}

/// Nothing of what `with_everything` gave lets anybody in.
fn all_ended(world: &mut World, bob: &Member, key: &ApiKey, invitation: &LinkCode) {
    assert!(!world.works(bob, T), "session");
    assert!(!world.key_works(key, T), "key");
    assert!(!world.link_works(invitation), "invitation");
    let old = world.sign_in("bob", PASSWORD, None, Some(&bob.device), T);
    assert!(matches!(refused(old), AccessError::Wrong), "password");
    assert_eq!(
        world.number(
            "SELECT count(*) FROM devices d JOIN people p ON p.number = d.person
             WHERE p.name = 'bob'"
        ),
        0
    );
    assert_eq!(
        world.number("SELECT authenticator IS NULL FROM people WHERE name = 'bob'"),
        1
    );
}

#[test]
fn a_reset_in_the_terminal_takes_effect_at_once() {
    let (mut world, ann) = World::new("at-once");
    let (bob, key, invitation) = with_everything(&mut world, &ann);
    let reset = world.terminal_reset("bob");
    assert!(!reset.no_owner_can_sign_in);
    all_ended(&mut world, &bob, &key, &invitation);
    let look = world.change(|c| c.look(&reset.code, T)).unwrap();
    assert_eq!(look.kind, LinkKind::Reset);
    let start = world.use_link(&reset.code, OTHER, T).unwrap();
    assert_eq!(world.member(start, T).id, bob.id);
}

#[test]
fn after_a_reset_of_the_only_owner_setup_stays_closed() {
    let (mut world, ann) = World::new("no-owner");
    let bob = world.add(&ann, "bob", Role::Admin);
    let cas = world.add(&ann, "cas", Role::Viewer);
    let reset = world.terminal_reset("ann");
    assert!(reset.no_owner_can_sign_in);
    assert!(world.store.has_people().unwrap());
    let setup = world.change(|c| c.first_owner_link(Some(terminal()), T));
    assert!(matches!(refused(setup), AccessError::NotFirst));
    // Others are not stopped by it, and the terminal can make another link.
    world
        .change(|c| c.remove_person(bob.session, cas.id, T))
        .unwrap();
    let again = world.terminal_reset("ann");
    world.use_link(&again.code, OTHER, T).unwrap();
    assert_eq!(
        world.number("SELECT count(*) FROM people WHERE role = 3 AND password_hash IS NOT NULL"),
        1
    );
    assert!(!world.works(&ann, T));
}

#[test]
fn shutting_somebody_out_ends_all_that_lets_in_and_a_link_brings_the_person_back() {
    let (mut world, ann) = World::new("shut-out");
    let (bob, key, invitation) = with_everything(&mut world, &ann);
    world
        .change(|c| c.shut_out(ann.session, bob.id, T))
        .unwrap();
    all_ended(&mut world, &bob, &key, &invitation);
    assert_eq!(world.count_of(What::ShutOut), 1);
    let people = world.change(|c| c.people(ann.session, T)).unwrap();
    let listed = people.iter().find(|person| person.id == bob.id).unwrap();
    assert!(listed.shut_out && !listed.invited);
    let link = world
        .change(|c| c.new_link(ann.session, bob.id, T))
        .unwrap();
    let look = world.change(|c| c.look(&link, T)).unwrap();
    assert_eq!(look.kind, LinkKind::Reset);
    let late = world.use_link(&link, OTHER, T.after(30 * 60));
    assert!(matches!(refused(late), AccessError::Link), "30 minutes");
    world.use_link(&link, OTHER, T).unwrap();
}

#[test]
fn a_used_link_ends_the_links_that_the_person_made() {
    let (mut world, ann) = World::new("made-links");
    let bob = world.add(&ann, "bob", Role::Admin);
    let invited = world.invite(&bob, "cas", Role::Viewer);
    let reset = world
        .change(|c| c.new_link(ann.session, bob.id, T))
        .unwrap();
    world.use_link(&reset, OTHER, T).unwrap();
    assert!(!world.link_works(&invited.code));
}

// Strangers and who is known.

#[test]
fn strangers_cannot_keep_out_who_is_known() {
    let (mut world, ann) = World::new("strangers");
    let gate = Gate::cheap();
    let taken: Vec<_> = (0..3)
        .map(|_| gate.enter(Standing::Stranger).unwrap())
        .collect();
    let given = password(PASSWORD);
    let made_up = DeviceToken::fresh().unwrap();
    for device in [None, Some(&made_up)] {
        let ask = SignIn {
            name: "ann",
            password: &given,
            code: None,
            device,
        };
        let result = world.store.sign_in(&gate, &world.vault, ask, T);
        assert!(matches!(refused(result), AccessError::Busy(Busy)));
    }
    // A known browser, but not for this name.
    let ask = SignIn {
        name: "bob",
        password: &given,
        code: None,
        device: Some(&ann.device),
    };
    let result = world.store.sign_in(&gate, &world.vault, ask, T);
    assert!(matches!(refused(result), AccessError::Busy(Busy)));
    // A known browser, a session and a link are served.
    let known = SignIn {
        name: "ann",
        password: &given,
        code: None,
        device: Some(&ann.device),
    };
    world.store.sign_in(&gate, &world.vault, known, T).unwrap();
    world
        .store
        .confirm(&gate, &world.vault, ann.session, &given, None, T)
        .unwrap();
    let invited = world.invite(&ann, "bob", Role::Viewer);
    world
        .store
        .use_link(&gate, &invited.code, &new_password(PASSWORD), T)
        .unwrap();
    drop(taken);
}

#[test]
fn a_link_signs_in_even_while_somebody_tries_the_name() {
    let (mut world, ann) = World::new("held-out");
    let bob = world.add(&ann, "bob", Role::Viewer);
    for _ in 0..5 {
        world.refusal("bob", T);
    }
    let link = world
        .change(|c| c.new_link(ann.session, bob.id, T))
        .unwrap();
    let start = world.use_link(&link, OTHER, T).unwrap();
    let stranger = world.sign_in("bob", OTHER, None, None, T);
    assert!(matches!(refused(stranger), AccessError::Wait(1)));
    // The browser that used the link is known from then on.
    let known = world.sign_in("bob", OTHER, None, Some(&start.device), T);
    assert!(matches!(known, Ok(SignedIn::Session(_))));
}

#[test]
fn while_an_app_is_required_the_keys_of_who_has_none_get_no_answer() {
    let (mut world, ann) = World::new("stopped");
    let bob = world.add(&ann, "bob", Role::Operator);
    world.invite(&ann, "cas", Role::Viewer);
    let of_bob = world.key(&bob, Role::Viewer);
    let of_ann = world.key(&ann, Role::Viewer);
    world.authenticator(&ann, T);
    let expected = Stopped { people: 1, keys: 1 };
    let asked = world.change(|c| c.without_authenticator(ann.session, T));
    assert_eq!(asked.unwrap(), expected);
    assert!(world.key_works(&of_bob, T), "asking changes nothing");
    let by_admin = world.change(|c| c.without_authenticator(bob.session, T));
    assert!(matches!(refused(by_admin), AccessError::NotAllowed));
    let stopped = world.change(|c| c.require_authenticator(ann.session, true, T));
    assert_eq!(stopped.unwrap(), expected);
    assert!(!world.key_works(&of_bob, T));
    assert!(world.key_works(&of_ann, T));
    world.authenticator(&bob, T);
    assert!(world.key_works(&of_bob, T), "again once it is set up");
}

// A clock that went back.

#[test]
fn a_confirmation_later_than_now_counts_for_nothing() {
    let (mut world, ann) = World::new("clock-confirm");
    let earlier = Moment(T.0 - 1000);
    let asked = world.change(|c| c.invite(ann.session, &name("bob"), Role::Viewer, earlier));
    assert!(matches!(refused(asked), AccessError::NeedsConfirm));
}

#[test]
fn a_last_try_later_than_now_counts_as_one_of_now() {
    let (mut world, ann) = World::new("clock-tries");
    for _ in 0..5 {
        world.refusal("ann", T);
        let wrong = world.sign_in("ann", WRONG, None, Some(&ann.device), T);
        assert!(wrong.is_err());
    }
    let earlier = Moment(T.0 - 1000);
    for device in [None, Some(&ann.device)] {
        let early = world.sign_in("ann", PASSWORD, None, device, earlier);
        assert!(matches!(refused(early), AccessError::Wait(1)));
    }
    // The wait ends after its second, not when the clock has caught up.
    world.enter("ann", PASSWORD, earlier.after(1));
}

// A change of the password with an authenticator app.

#[test]
fn a_change_of_the_password_takes_the_code_when_there_is_one() {
    let (mut world, ann) = World::new("change-code");
    let words = world.authenticator(&ann, T);
    let now = T.after(30);
    let needs = world.change_password(&ann, PASSWORD, OTHER, None, now);
    assert_eq!(needs.unwrap(), PasswordChange::NeedsCode);
    assert_eq!(world.number("SELECT wrong FROM sessions"), 0);
    let code = code_at(&words, now);
    let changed = world.change_password(&ann, PASSWORD, OTHER, Some(&code), now);
    assert!(matches!(changed, Ok(PasswordChange::Changed(_))));
    let wrong = AppCode::from("000000".to_owned());
    for _ in 0..5 {
        let refusal = world.change_password(&ann, OTHER, PASSWORD, Some(&wrong), now);
        assert!(matches!(refused(refusal), AccessError::Wrong));
    }
    assert!(!world.works(&ann, now));
    assert_eq!(world.count_of(What::WrongCode), 5);
}

// Text in the activity.

#[test]
fn the_name_of_a_key_and_its_person_are_apart_in_the_activity() {
    let (mut world, ann) = World::new("apart");
    let posing = KeyName::parse("ci of bob (owner)").unwrap();
    world
        .change(|c| c.make_key(ann.session, &posing, Role::Viewer, None, T))
        .unwrap();
    let entry = world
        .store
        .activity(Role::Owner, None, 1)
        .unwrap()
        .remove(0);
    assert_eq!(
        (entry.about.as_str(), entry.person.as_str()),
        ("viewer: ci of bob (owner)", "ann")
    );
}

// The cost of a password.

#[test]
fn a_sign_in_keeps_an_older_password_again_at_todays_cost() {
    let (mut world, _) = World::new("rehash");
    world.gate = Gate::costing(16);
    let cost = |world: &World| world.number("SELECT password_memory FROM people");
    world.refusal("ann", T);
    assert_eq!(cost(&world), 8, "only after the right one");
    world.enter("ann", PASSWORD, T);
    assert_eq!(cost(&world), 16);
    world.enter("ann", PASSWORD, T);
}

// Changes made while a password is computed.

/// Runs `work` on another connection, right after the next computation of this world.
fn meanwhile(world: &World, work: impl FnOnce(&mut Store) + Send + 'static) {
    let data = world.scratch.data();
    world
        .gate
        .after_next(move || work(&mut Store::create(&data).unwrap()));
}

fn change_elsewhere(store: &mut Store, by: SessionId) {
    let vault = Vault::random().unwrap();
    store
        .change_password(
            &Gate::cheap(),
            &vault,
            by,
            &password(PASSWORD),
            &new_password(OTHER),
            None,
            T,
        )
        .unwrap();
}

#[test]
fn a_setup_link_that_was_used_while_the_password_was_computed_makes_no_second_owner() {
    let mut world = World::empty("meanwhile-setup");
    let code = world.setup_code(T);
    let text = code.expose().to_owned();
    meanwhile(&world, move |store| {
        let code = LinkCode::from(text);
        store
            .first_owner(
                &Gate::cheap(),
                &code,
                &name("bob"),
                &new_password(PASSWORD),
                T,
            )
            .unwrap();
    });
    let second =
        world
            .store
            .first_owner(&world.gate, &code, &name("ann"), &new_password(PASSWORD), T);
    assert!(matches!(refused(second), AccessError::Link));
    assert_eq!(world.number("SELECT count(*) FROM people"), 1);
}

#[test]
fn a_password_that_changed_while_it_was_computed_does_not_sign_in() {
    let (mut world, ann) = World::new("meanwhile-sign-in");
    meanwhile(&world, move |store| change_elsewhere(store, ann.session));
    let old = world.sign_in("ann", PASSWORD, None, None, T);
    assert!(matches!(refused(old), AccessError::Wrong));
}

#[test]
fn a_password_that_changed_while_it_was_computed_is_not_changed_again() {
    let (mut world, ann) = World::new("meanwhile-change");
    let session = ann.session;
    meanwhile(&world, move |store| change_elsewhere(store, session));
    let second = world.change_password(&ann, PASSWORD, "a third long password", None, T);
    assert!(matches!(refused(second), AccessError::Wrong));
    world.enter("ann", OTHER, T);
}

#[test]
fn a_session_that_ended_while_the_password_was_computed_is_not_confirmed() {
    let (mut world, ann) = World::new("meanwhile-confirm");
    let session = ann.session;
    meanwhile(&world, move |store| {
        store.change(|change| change.sign_out(session, T)).unwrap();
    });
    let result = world.confirm(&ann, PASSWORD, None, T);
    assert!(matches!(refused(result), AccessError::SignedOut));
}

#[test]
fn a_name_that_nobody_has_costs_a_computation_too() {
    let (mut world, ann) = World::new("computes");
    world.invite(&ann, "bob", Role::Viewer);
    for who in ["ann", "bob", "nobody", ""] {
        let before = world.gate.computed();
        world.refusal(who, T);
        assert_eq!(world.gate.computed(), before + 1, "{who:?}");
    }
}

// What a second review found.

/// A name that is counted in the same bucket as this one, as a stranger can find by trying names.
fn in_the_bucket_of(world: &World, name: &str) -> String {
    let sealed: Vec<u8> = world
        .store
        .connection
        .query_row("SELECT tries_key FROM panel", [], |row| row.get(0))
        .unwrap();
    let place = Place::new("panel", "tries_key", 1);
    let key = BucketKey::from(world.vault.open(place, &sealed).unwrap());
    let wanted = key.bucket(name).unwrap();
    (0..u32::MAX)
        .map(|number| format!("x{number}"))
        .find(|other| key.bucket(other).unwrap() == wanted)
        .unwrap()
}

#[test]
fn a_right_sign_in_takes_back_only_its_own_try() {
    let (mut world, ann) = World::new("own-try");
    // The first try makes the key of the buckets.
    world.refusal("nobody", T);
    let other = in_the_bucket_of(&world, "ann");
    world.add(&ann, &other, Role::Viewer);
    for _ in 0..5 {
        world.refusal("ann", T);
    }
    // That sign-in, after its wait, leaves the count of the bucket as it was.
    for after in 1..4 {
        world.enter(&other, PASSWORD, T.after(after));
        let slowed = world.sign_in("ann", WRONG, None, None, T.after(after));
        assert!(matches!(refused(slowed), AccessError::Wait(1)));
    }
}

#[test]
fn shutting_somebody_out_ends_the_links_for_them_of_the_page() {
    let (mut world, ann) = World::new("links-for");
    let invited = world.invite(&ann, "cas", Role::Viewer);
    let bob = world.add(&ann, "bob", Role::Viewer);
    let page = world
        .change(|c| c.new_link(ann.session, bob.id, T))
        .unwrap();
    for person in [invited.person, bob.id] {
        world
            .change(|c| c.shut_out(ann.session, person, T))
            .unwrap();
    }
    assert!(!world.link_works(&invited.code), "a leaked invitation");
    assert!(!world.link_works(&page));
    let terminal_link = world.terminal_reset("bob").code;
    world
        .change(|c| c.shut_out(ann.session, bob.id, T))
        .unwrap();
    assert!(world.link_works(&terminal_link));
}

/// Confirms once for each of these sessions, each within the computation of the one before, so
/// that all are counted, and hold their places, before any is answered. Without a shared gate each
/// has a gate of its own, so that only the count of the session limits them.
fn confirm_within(
    data: &std::path::Path,
    shared: Option<Arc<Gate>>,
    sessions: Vec<SessionId>,
    given: &'static str,
    answers: &Arc<Mutex<Vec<&'static str>>>,
) {
    let mut sessions = sessions.into_iter();
    let Some(session) = sessions.next() else {
        return;
    };
    let rest: Vec<_> = sessions.collect();
    let gate = shared.clone().unwrap_or_else(|| Arc::new(Gate::cheap()));
    let inner = (data.to_path_buf(), Arc::clone(answers));
    gate.after_next(move || confirm_within(&inner.0, shared, rest, given, &inner.1));
    let mut store = Store::create(data).unwrap();
    let vault = Vault::random().unwrap();
    let answer = match store.confirm(&gate, &vault, session, &password(given), None, T) {
        Ok(Confirmed::Yes) => "yes",
        Err(AccessError::Wrong) => "wrong",
        Err(AccessError::Busy(Busy)) => "busy",
        Err(AccessError::SignedOut) => "signed out",
        other => panic!("{other:?}"),
    };
    answers.lock().unwrap().push(answer);
}

/// The answers, the innermost first.
fn at_once(
    world: &World,
    shared: Option<Arc<Gate>>,
    sessions: Vec<SessionId>,
    given: &'static str,
) -> Vec<&'static str> {
    let answers = Arc::default();
    confirm_within(&world.scratch.data(), shared, sessions, given, &answers);
    let answers = answers.lock().unwrap().clone();
    answers
}

#[test]
fn right_confirmations_at_once_end_no_session() {
    let (mut world, ann) = World::new("right-at-once");
    let answers = at_once(&world, None, vec![ann.session; 6], PASSWORD);
    assert_eq!(answers, ["busy", "yes", "yes", "yes", "yes", "yes"]);
    assert!(world.works(&ann, T));
    assert_eq!(world.count_of(What::SessionEnded), 0);
}

#[test]
fn wrong_confirmations_at_once_get_five_tries_and_end_the_session() {
    let (mut world, ann) = World::new("wrong-at-once");
    let answers = at_once(&world, None, vec![ann.session; 6], WRONG);
    assert_eq!(
        answers,
        ["busy", "wrong", "wrong", "wrong", "wrong", "wrong"]
    );
    assert!(!world.works(&ann, T));
    assert_eq!(world.count_of(What::SessionEnded), 1);
}

#[test]
fn one_person_holds_at_most_two_places() {
    let (mut world, ann) = World::new("two-places");
    let others: Vec<_> = (0..2).map(|_| world.enter("ann", PASSWORD, T)).collect();
    let bob = world.add(&ann, "bob", Role::Viewer);
    let gate = Arc::new(Gate::cheap());
    let sessions = vec![ann.session, others[0].session, others[1].session];
    let answers = at_once(&world, Some(Arc::clone(&gate)), sessions, PASSWORD);
    assert_eq!(answers, ["busy", "yes", "yes"]);
    // Somebody else is served meanwhile.
    let sessions = vec![ann.session, others[0].session, bob.session];
    let answers = at_once(&world, Some(gate), sessions, PASSWORD);
    assert_eq!(answers, ["yes", "yes", "yes"]);
}

#[test]
fn the_terminal_gets_the_panel_back_from_a_second_owner() {
    let (mut world, ann) = World::new("take-back");
    let thief = world.add(&ann, "eve", Role::Owner);
    // The reset of one account leaves the second owner, who removes the first.
    let reset = world.terminal_reset("ann");
    assert_eq!(reset.other_owners, ["eve"]);
    world
        .change(|c| c.remove_person(thief.session, ann.id, T))
        .unwrap();
    let bob = world.add(&thief, "bob", Role::Operator);
    let key = world.key(&thief, Role::Operator);
    let invited = world.invite(&thief, "cas", Role::Owner);
    let old = world.terminal_reset("bob").code;

    let back = world.take_back("ann");
    for member in [&thief, &bob] {
        assert!(!world.works(member, T));
    }
    assert!(!world.key_works(&key, T));
    for code in [&invited.code, &old] {
        assert!(!world.link_works(code));
    }
    for who in ["eve", "bob"] {
        assert!(matches!(
            refused(world.sign_in(who, PASSWORD, None, None, T.after(60))),
            AccessError::Wrong
        ));
    }
    assert_eq!(world.number("SELECT count(*) FROM links"), 1);
    assert_eq!(world.number("SELECT count(*) FROM devices"), 0);
    assert_eq!(world.count_of(What::TakenBack), 1);
    let start = world.use_link(&back.code, OTHER, T).unwrap();
    let ann = world.member(start, T);
    let people = world.change(|c| c.people(ann.session, T)).unwrap();
    let ann_now = people.iter().find(|one| one.name == "ann").unwrap();
    assert_eq!(ann_now.role, Role::Owner);
    assert_eq!(people.len(), 4, "the others stay in the list");
}

#[test]
fn taking_the_panel_back_makes_an_owner_of_any_name() {
    let (mut world, ann) = World::new("take-back-name");
    world.add(&ann, "bob", Role::Viewer);
    for who in ["bob", "new"] {
        let back = world.take_back(who);
        let look = world.change(|c| c.look(&back.code, T)).unwrap();
        assert_eq!((look.name.as_deref(), look.role), (Some(who), Role::Owner));
    }
    assert!(!world.works(&ann, T));
}

#[test]
fn a_link_is_not_shown_to_take_the_panel_back_when_the_panel_does_not_answer() {
    let (mut world, ann) = World::new("take-back-silent");
    let by = Some(terminal());
    let silent = take_back_panel(&mut world.store, &name("ann"), 7000, |_| false, by, T);
    assert!(matches!(silent.unwrap_err(), LinkError::NoPanel(7000)));
    assert!(world.works(&ann, T), "nothing changed");
    let back = take_back_panel(&mut world.store, &name("ann"), 7000, |_| true, by, T).unwrap();
    assert!(back
        .link
        .expose()
        .starts_with("http://127.0.0.1:7000/#link="));
}

#[test]
fn a_person_sees_until_when_a_link_of_the_terminal_works() {
    let (mut world, ann) = World::new("terminal-link");
    let bob = world.add(&ann, "bob", Role::Viewer);
    let until = |world: &mut World| world.change(|c| c.terminal_link(bob.session, T)).unwrap();
    assert_eq!(until(&mut world), None);
    let page = world
        .change(|c| c.new_link(ann.session, bob.id, T))
        .unwrap();
    assert_eq!(until(&mut world), None, "one of the page is not one");
    // A reset in the terminal ends the sessions, so bob comes back with a link of the page.
    world.terminal_reset("bob");
    let again = world
        .change(|c| c.new_link(ann.session, bob.id, T))
        .unwrap();
    let start = world.use_link(&again, OTHER, T).unwrap();
    let back = world.member(start, T);
    let found = world
        .change(|c| c.terminal_link(back.session, T))
        .unwrap()
        .unwrap();
    assert_eq!(found, T.after(30 * 60));
    assert!(!world.link_works(&page));
}

#[test]
fn a_link_that_was_used_while_the_password_was_computed_works_only_once() {
    let (mut world, ann) = World::new("link-used");
    let invited = world.invite(&ann, "bob", Role::Viewer);
    let code = LinkCode::from(invited.code.expose().to_owned());
    meanwhile(&world, move |store| {
        store
            .use_link(&Gate::cheap(), &code, &new_password(OTHER), T)
            .unwrap();
    });
    let late = world.use_link(&invited.code, PASSWORD, T);
    assert!(matches!(late.unwrap_err(), AccessError::Link));
}

#[test]
fn a_link_of_somebody_who_lost_the_role_while_the_password_was_computed_does_nothing() {
    let (mut world, ann) = World::new("link-lowered");
    let bob = world.add(&ann, "bob", Role::Admin);
    let invited = world.invite(&bob, "cas", Role::Viewer);
    meanwhile(&world, move |store| {
        store
            .change(|c| c.set_role(ann.session, bob.id, Role::Viewer, T))
            .unwrap();
    });
    let late = world.use_link(&invited.code, PASSWORD, T);
    assert!(matches!(late.unwrap_err(), AccessError::Link));
    assert_eq!(world.number("SELECT count(password_hash) FROM people"), 2);
}

#[test]
fn a_known_browser_keeps_its_count_when_it_signs_in() {
    let (mut world, ann) = World::new("browser-count");
    for _ in 0..5 {
        let wrong = world.sign_in("ann", WRONG, None, Some(&ann.device), T);
        assert!(matches!(refused(wrong), AccessError::Wrong));
    }
    let right = world.sign_in("ann", PASSWORD, None, Some(&ann.device), T.after(1));
    let SignedIn::Session(start) = right.unwrap() else {
        panic!("no session");
    };
    let new = Some(&start.device);
    let slowed = world.sign_in("ann", WRONG, None, new, T.after(1));
    assert!(matches!(refused(slowed), AccessError::Wait(1)));
}
