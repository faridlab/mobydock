//! Passwords: which are allowed, how they are kept, and how many are computed at once.

use std::fmt;
use std::sync::{Condvar, Mutex, MutexGuard, PoisonError};

use argon2::{Algorithm, Argon2, Params, Version};
use thiserror::Error;
use zeroize::Zeroizing;

use crate::secret::{self, SealError};

/// The shortest and the longest password, in characters.
const SHORTEST: usize = 12;
const LONGEST: usize = 256;
/// Passwords that many people use; see `common-passwords.LICENSE` beside it.
const COMMON: &str = include_str!("common-passwords.txt");

/// How many passwords are computed at the same time, and how many may wait.
const AT_ONCE: usize = 2;
const WAITING: usize = 4;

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

/// Lets at most two passwords be computed at the same time, and four wait, so that signing in cannot
/// take all the memory and time of the panel. One is shared by every thread of a program.
#[derive(Debug)]
pub struct Gate {
    cost: Cost,
    state: Mutex<State>,
    free: Condvar,
}

#[derive(Debug, Default)]
struct State {
    places: usize,
    running: usize,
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
        }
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

    fn state(&self) -> MutexGuard<'_, State> {
        // The counts are changed in one step each, so they are right also after a panic elsewhere.
        self.state.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Takes one of the six places, without waiting.
    ///
    /// # Errors
    /// `Busy` when all are taken.
    pub fn enter(&self) -> Result<Place<'_>, Busy> {
        let mut state = self.state();
        if state.places >= AT_ONCE + WAITING {
            return Err(Busy);
        }
        state.places += 1;
        Ok(Place { gate: self })
    }
}

/// A place at the [`Gate`], until it is dropped.
#[derive(Debug)]
pub struct Place<'a> {
    gate: &'a Gate,
}

impl Drop for Place<'_> {
    fn drop(&mut self) {
        let mut state = self.gate.state();
        state.places = state.places.saturating_sub(1);
    }
}

/// One of the computations that may run now.
struct Turn<'a>(&'a Gate);

impl Drop for Turn<'_> {
    fn drop(&mut self) {
        let mut state = self.0.state();
        state.running = state.running.saturating_sub(1);
        self.0.free.notify_one();
    }
}

impl Place<'_> {
    /// Waits for a turn, then does the work. Blocks the thread.
    fn turn<T>(&self, work: impl FnOnce() -> T) -> T {
        let mut state = self.gate.state();
        while state.running >= AT_ONCE {
            state = self
                .gate
                .free
                .wait(state)
                .unwrap_or_else(PoisonError::into_inner);
        }
        state.running += 1;
        drop(state);
        let _turn = Turn(self.gate);
        work()
    }

    /// Makes what is kept of a new password. Blocks the thread.
    ///
    /// # Errors
    /// When the system gives no random bytes or the computation fails.
    pub fn hash(&self, password: &NewPassword) -> Result<Hashed, SealError> {
        let salt: [u8; SALT] = secret::random()?;
        let cost = self.gate.cost;
        let hash = self.turn(|| compute(password.password(), &salt, cost, HASH))?;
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
    pub fn is(&self, password: &Password, kept: Option<&Hashed>) -> Result<bool, SealError> {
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
        let place = gate.enter().unwrap();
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
        let kept = cheap.enter().unwrap().hash(&password).unwrap();
        let other = Gate::of(Cost {
            memory_kib: 16,
            passes: 1,
            lanes: 1,
        });
        let place = other.enter().unwrap();
        assert!(place.is(password.password(), Some(&kept)).unwrap());
        let wrong = Password::from("a long enough two".to_owned());
        assert!(!place.is(&wrong, Some(&kept)).unwrap());
        assert!(!place.is(&wrong, None).unwrap());
    }

    #[test]
    fn two_passwords_are_computed_at_a_time_four_wait_and_more_are_turned_away() {
        let gate = Arc::new(Gate::cheap());
        let running = AtomicUsize::new(0);
        let most = AtomicUsize::new(0);
        let places: Vec<_> = (0..6).map(|_| gate.enter().unwrap()).collect();
        assert_eq!(gate.enter().unwrap_err(), Busy);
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
        assert_eq!(most.load(Ordering::SeqCst), 2);
        assert!(gate.enter().is_ok(), "places are given back");
    }

    #[test]
    fn nothing_shows_a_password() {
        let password = NewPassword::parse("a long enough one".to_owned()).unwrap();
        assert_eq!(format!("{password:?}"), "NewPassword(Password([hidden]))");
    }
}
