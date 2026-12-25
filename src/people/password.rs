//! Passwords: which are allowed, how they are kept, and how many are computed at once.

use std::fmt;
use std::sync::{Condvar, Mutex, MutexGuard, PoisonError};

use argon2::{Algorithm, Argon2, Params, Version};
use thiserror::Error;
use zeroize::Zeroizing;

use super::PersonId;
use crate::secret::{self, SealError};

/// The shortest and the longest password, in characters.
const SHORTEST: usize = 12;
const LONGEST: usize = 256;
/// Passwords that many people use; see `common-passwords.LICENSE` beside it.
const COMMON: &str = include_str!("common-passwords.txt");

/// How many passwords are computed at the same time, and how many may wait.
const AT_ONCE: usize = 2;
const WAITING: usize = 4;
/// How much of that strangers may have: one computation, and two places to wait.
const STRANGERS_AT_ONCE: usize = 1;
const STRANGERS_WAITING: usize = 2;
/// How many places one person holds at most, whatever they ask from.
const PER_PERSON: usize = 2;

const SALT: usize = 16;
const HASH: usize = 32;

/// Why a new password is not accepted. It holds nothing of the password.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Error)]
pub enum PasswordProblem {
    /// Too short.
    #[error("a password has at least {SHORTEST} characters")]
    Short,
    /// Too long.
    #[error("a password has at most {LONGEST} characters")]
    Long,
    /// Many people use it.
    #[error("many people use this password; choose another one")]
    Common,
}

/// A password as somebody typed it. It is never shown, and it is wiped from memory when dropped.
pub struct Password(Zeroizing<String>);

impl From<String> for Password {
    fn from(typed: String) -> Self {
        Self(Zeroizing::new(typed))
    }
}

impl fmt::Debug for Password {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str("Password([hidden])")
    }
}

/// A password that may become somebody's.
#[derive(Debug)]
pub struct NewPassword(Password);

impl NewPassword {
    /// Checks a password that somebody wants to have.
    ///
    /// # Errors
    /// Why it is not accepted.
    pub fn parse(typed: String) -> Result<Self, PasswordProblem> {
        let password = Password::from(typed);
        match password.0.chars().take(LONGEST + 1).count() {
            length if length < SHORTEST => return Err(PasswordProblem::Short),
            length if length > LONGEST => return Err(PasswordProblem::Long),
            _ => {}
        }
        let small = Zeroizing::new(password.0.to_lowercase());
        if COMMON.lines().any(|common| common == small.as_str()) {
            return Err(PasswordProblem::Common);
        }
        Ok(Self(password))
    }

    /// The password, to compute it.
    #[must_use]
    pub fn password(&self) -> &Password {
        &self.0
    }
}

/// What Argon2id spends on one password.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Cost {
    /// Memory in KiB.
    pub memory_kib: u32,
    /// Rounds.
    pub passes: u32,
    /// Lanes.
    pub lanes: u32,
}

impl Cost {
    /// What a password that is set now costs: 19 MiB and 2 rounds.
    pub const NOW: Self = Self {
        memory_kib: 19 * 1024,
        passes: 2,
        lanes: 1,
    };
}

/// A password as it is kept. The cost is kept with it, so a later program can raise the cost and
/// still check the passwords of before.
pub struct Hashed {
    /// What it cost.
    pub cost: Cost,
    /// Random, new for every password.
    pub salt: Vec<u8>,
    /// What Argon2id gave.
    pub hash: Vec<u8>,
}

impl fmt::Debug for Hashed {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str("Hashed([hidden])")
    }
}

/// Too many passwords are being computed.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Error)]
#[error("too many are signing in at this moment; try again")]
pub struct Busy;

/// Who asks for a computation. The store decides it from what was presented and checked, never from
/// what the standing says.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Standing {
    /// Somebody who showed nothing but a name and a password.
    Stranger,
    /// Somebody with a session, a known browser or a link that works; the person, when there is one
    /// yet.
    Known(Option<PersonId>),
}

/// Lets at most two passwords be computed at the same time, and four wait, so that signing in cannot
/// take all the memory and time of the panel. Strangers get at most one of the two and two of the
/// four, so they cannot keep out who is known; and one person holds at most two places. One is shared by every thread of a program.
pub struct Gate {
    cost: Cost,
    state: Mutex<State>,
    free: Condvar,
    /// How many passwords were computed.
    #[cfg(test)]
    computed: std::sync::atomic::AtomicUsize,
    /// Run once after the next computation, to change something while somebody waits for it.
    #[cfg(test)]
    after_next: Mutex<Option<Box<dyn FnOnce() + Send>>>,
}

#[derive(Debug, Default)]
struct State {
    places: usize,
    running: usize,
    strangers: usize,
    strangers_running: usize,
    /// The person of each place that has one.
    persons: Vec<PersonId>,
}

impl fmt::Debug for Gate {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.debug_struct("Gate").finish_non_exhaustive()
    }
}

impl Default for Gate {
    fn default() -> Self {
        Self::of(Cost::NOW)
    }
}

impl Gate {
    fn of(cost: Cost) -> Self {
        Self {
            cost,
            state: Mutex::default(),
            free: Condvar::new(),
            #[cfg(test)]
            computed: std::sync::atomic::AtomicUsize::new(0),
            #[cfg(test)]
            after_next: Mutex::default(),
        }
    }

    /// A gate with another cost, as a later program would have.
    #[cfg(test)]
    pub(crate) fn costing(memory_kib: u32) -> Self {
        Self::of(Cost {
            memory_kib,
            passes: 1,
            lanes: 1,
        })
    }

    /// A gate whose passwords cost almost nothing, for tests of something else than the cost.
    #[cfg(test)]
    pub(crate) fn cheap() -> Self {
        Self::of(Cost {
            memory_kib: 8,
            passes: 1,
            lanes: 1,
        })
    }

    #[cfg(test)]
    pub(crate) fn computed(&self) -> usize {
        self.computed.load(std::sync::atomic::Ordering::SeqCst)
    }

    #[cfg(test)]
    pub(crate) fn after_next(&self, work: impl FnOnce() + Send + 'static) {
        *self.after_next.lock().unwrap() = Some(Box::new(work));
    }

    fn state(&self) -> MutexGuard<'_, State> {
        // The counts are changed in one step each, so they are right also after a panic elsewhere.
        self.state.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Takes a place, without waiting.
    ///
    /// # Errors
    /// `Busy` when none is left for this standing.
    pub(crate) fn enter(&self, standing: Standing) -> Result<Place<'_>, Busy> {
        let mut state = self.state();
        let stranger = standing == Standing::Stranger;
        let person = match standing {
            Standing::Known(person) => person,
            Standing::Stranger => None,
        };
        let held = |person| state.persons.iter().filter(|held| **held == person).count();
        if state.places >= AT_ONCE + WAITING
            || (stranger && state.strangers >= STRANGERS_AT_ONCE + STRANGERS_WAITING)
            || person.is_some_and(|person| held(person) >= PER_PERSON)
        {
            return Err(Busy);
        }
        state.places += 1;
        state.strangers += usize::from(stranger);
        state.persons.extend(person);
        Ok(Place {
            gate: self,
            standing,
        })
    }
}

/// A place at the [`Gate`], until it is dropped.
#[derive(Debug)]
pub(crate) struct Place<'a> {
    gate: &'a Gate,
    standing: Standing,
}

impl Drop for Place<'_> {
    fn drop(&mut self) {
        let mut state = self.gate.state();
        state.places = state.places.saturating_sub(1);
        match self.standing {
            Standing::Stranger => state.strangers = state.strangers.saturating_sub(1),
            Standing::Known(Some(person)) => {
                if let Some(at) = state.persons.iter().position(|held| *held == person) {
                    state.persons.swap_remove(at);
                }
            }
            Standing::Known(None) => {}
        }
    }
}

/// One of the computations that may run now.
struct Turn<'a>(&'a Gate, Standing);

impl Drop for Turn<'_> {
    fn drop(&mut self) {
        let mut state = self.0.state();
        state.running = state.running.saturating_sub(1);
        if self.1 == Standing::Stranger {
            state.strangers_running = state.strangers_running.saturating_sub(1);
        }
        // All, because the first to wake may be a stranger who still may not start.
        self.0.free.notify_all();
    }
}

impl Place<'_> {
    /// Waits for a turn, then does the work. Blocks the thread.
    fn turn<T>(&self, work: impl FnOnce() -> T) -> T {
        let stranger = self.standing == Standing::Stranger;
        let mut state = self.gate.state();
        while state.running >= AT_ONCE || (stranger && state.strangers_running >= STRANGERS_AT_ONCE)
        {
            state = self
                .gate
                .free
                .wait(state)
                .unwrap_or_else(PoisonError::into_inner);
        }
        state.running += 1;
        state.strangers_running += usize::from(stranger);
        drop(state);
        let turn = Turn(self.gate, self.standing);
        let done = work();
        drop(turn);
        #[cfg(test)]
        {
            self.gate
                .computed
                .fetch_add(1, std::sync::atomic::Ordering::SeqCst);
            let after = self.gate.after_next.lock().unwrap().take();
            if let Some(after) = after {
                after();
            }
        }
        done
    }

    /// Makes what is kept of a new password. Blocks the thread.
    ///
    /// # Errors
    /// When the system gives no random bytes or the computation fails.
    pub(crate) fn hash(&self, password: &NewPassword) -> Result<Hashed, SealError> {
        self.keep(password.password())
    }

    /// Whether what was kept cost something else than a password costs today.
    pub(crate) fn is_of_today(&self, kept: &Hashed) -> bool {
        kept.cost == self.gate.cost
    }

    /// What is kept of this password at today's cost. Blocks the thread.
    ///
    /// # Errors
    /// As [`Place::hash`].
    pub(crate) fn keep(&self, password: &Password) -> Result<Hashed, SealError> {
        let salt: [u8; SALT] = secret::random()?;
        let cost = self.gate.cost;
        let hash = self.turn(|| compute(password, &salt, cost, HASH))?;
        Ok(Hashed {
            cost,
            salt: salt.to_vec(),
            hash: hash.to_vec(),
        })
    }

    /// Whether this is the password that was kept. Without one, the same work is done and the answer
    /// is no, so that a name that nobody has takes as long as a wrong password. Blocks the thread.
    ///
    /// # Errors
    /// When the computation fails.
    pub(crate) fn is(&self, password: &Password, kept: Option<&Hashed>) -> Result<bool, SealError> {
        let (salt, cost, length) = match kept {
            Some(kept) => (kept.salt.as_slice(), kept.cost, kept.hash.len()),
            None => ([0; SALT].as_slice(), self.gate.cost, HASH),
        };
        let hash = self.turn(|| compute(password, salt, cost, length))?;
        Ok(kept.is_some_and(|kept| same(&kept.hash, &hash)))
    }
}

fn compute(
    password: &Password,
    salt: &[u8],
    cost: Cost,
    length: usize,
) -> Result<Zeroizing<Vec<u8>>, SealError> {
    let params = Params::new(cost.memory_kib, cost.passes, cost.lanes, Some(length))
        .map_err(SealError::Passphrase)?;
    let mut hash = Zeroizing::new(vec![0; length]);
    Argon2::new(Algorithm::Argon2id, Version::V0x13, params)
        .hash_password_into(password.0.as_bytes(), salt, &mut hash)
        .map_err(SealError::Passphrase)?;
    Ok(hash)
}

/// Takes the same time wherever two values of the same length differ. Needed where one side is what a
/// stranger typed and the other is secret; not where a hash is looked up.
pub(super) fn same(kept: &[u8], given: &[u8]) -> bool {
    kept.len() == given.len() && kept.iter().zip(given).fold(0, |all, (a, b)| all | (a ^ b)) == 0
}

#[cfg(test)]
mod tests {
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::Arc;

    use super::*;

    fn new(text: &str) -> Result<(), PasswordProblem> {
        NewPassword::parse(text.to_owned()).map(drop)
    }

    #[test]
    fn a_password_has_12_to_256_characters_and_is_not_a_well_known_one() {
        assert_eq!(new("elevenchars"), Err(PasswordProblem::Short));
        assert_eq!(new("twelve chars"), Ok(()));
        // Characters count, not bytes.
        assert_eq!(new(&"\u{e9}".repeat(11)), Err(PasswordProblem::Short));
        assert_eq!(new(&"\u{e9}".repeat(256)), Ok(()));
        assert_eq!(new(&"x y".repeat(86)), Err(PasswordProblem::Long));
        for common in ["qwertyqwerty", "QwertyQwerty", "123456789012"] {
            assert_eq!(new(common), Err(PasswordProblem::Common), "{common}");
        }
        assert!(COMMON.lines().count() > 400);
        assert!(COMMON.lines().all(|line| line.len() >= SHORTEST));
    }

    #[test]
    fn a_password_is_kept_with_argon2id_19_mib_and_2_rounds() {
        let gate = Gate::default();
        let place = gate.enter(Standing::Known(None)).unwrap();
        let password = NewPassword::parse("a long enough one".to_owned()).unwrap();
        let kept = place.hash(&password).unwrap();
        let cost = Cost {
            memory_kib: 19_456,
            passes: 2,
            lanes: 1,
        };
        assert_eq!(
            (kept.cost, kept.salt.len(), kept.hash.len()),
            (cost, 16, 32)
        );
        assert!(place.is(password.password(), Some(&kept)).unwrap());
    }

    #[test]
    fn what_was_kept_at_another_cost_is_still_checked() {
        let password = NewPassword::parse("a long enough one".to_owned()).unwrap();
        let cheap = Gate::cheap();
        let kept = cheap
            .enter(Standing::Known(None))
            .unwrap()
            .hash(&password)
            .unwrap();
        let other = Gate::of(Cost {
            memory_kib: 16,
            passes: 1,
            lanes: 1,
        });
        let place = other.enter(Standing::Known(None)).unwrap();
        assert!(place.is(password.password(), Some(&kept)).unwrap());
        let wrong = Password::from("a long enough two".to_owned());
        assert!(!place.is(&wrong, Some(&kept)).unwrap());
        assert!(!place.is(&wrong, None).unwrap());
    }

    /// How many of these places compute at the same moment.
    fn most_at_once(places: Vec<Place<'_>>) -> usize {
        let running = AtomicUsize::new(0);
        let most = AtomicUsize::new(0);
        std::thread::scope(|scope| {
            for place in places {
                let (running, most) = (&running, &most);
                scope.spawn(move || {
                    place.turn(|| {
                        most.fetch_max(
                            running.fetch_add(1, Ordering::SeqCst) + 1,
                            Ordering::SeqCst,
                        );
                        std::thread::sleep(std::time::Duration::from_millis(20));
                        running.fetch_sub(1, Ordering::SeqCst);
                    });
                });
            }
        });
        most.load(Ordering::SeqCst)
    }

    #[test]
    fn two_passwords_are_computed_at_a_time_four_wait_and_more_are_turned_away() {
        let gate = Arc::new(Gate::cheap());
        let places: Vec<_> = (0..6)
            .map(|_| gate.enter(Standing::Known(None)).unwrap())
            .collect();
        assert_eq!(gate.enter(Standing::Known(None)).unwrap_err(), Busy);
        assert_eq!(gate.enter(Standing::Stranger).unwrap_err(), Busy);
        assert_eq!(most_at_once(places), 2);
        assert!(
            gate.enter(Standing::Known(None)).is_ok(),
            "places are given back"
        );
    }

    #[test]
    fn strangers_get_one_computation_and_two_places_to_wait() {
        let gate = Gate::cheap();
        let strangers: Vec<_> = (0..3)
            .map(|_| gate.enter(Standing::Stranger).unwrap())
            .collect();
        assert_eq!(gate.enter(Standing::Stranger).unwrap_err(), Busy);
        let known: Vec<_> = (0..3)
            .map(|_| gate.enter(Standing::Known(None)).unwrap())
            .collect();
        assert_eq!(gate.enter(Standing::Known(None)).unwrap_err(), Busy);
        drop(known);
        assert_eq!(most_at_once(strangers), 1);
        assert!(
            gate.enter(Standing::Stranger).is_ok(),
            "places are given back"
        );
    }

    #[test]
    fn one_person_holds_at_most_two_places() {
        let gate = Gate::cheap();
        let ann = Standing::Known(Some(PersonId(1)));
        let first = gate.enter(ann).unwrap();
        let _second = gate.enter(ann).unwrap();
        assert_eq!(gate.enter(ann).unwrap_err(), Busy);
        assert!(gate.enter(Standing::Known(Some(PersonId(2)))).is_ok());
        drop(first);
        assert!(gate.enter(ann).is_ok(), "places are given back");
    }

    #[test]
    fn a_stranger_who_computes_leaves_a_turn_for_who_is_known() {
        let gate = Gate::cheap();
        let stranger = gate.enter(Standing::Stranger).unwrap();
        let known = gate.enter(Standing::Known(None)).unwrap();
        // Would wait for ever if the stranger's computation kept the one who is known out.
        stranger.turn(|| known.turn(|| ()));
    }

    #[test]
    fn nothing_shows_a_password() {
        let password = NewPassword::parse("a long enough one".to_owned()).unwrap();
        assert_eq!(format!("{password:?}"), "NewPassword(Password([hidden]))");
    }
}
