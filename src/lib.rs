//! Checks and shows the state of Docker Compose stacks.
//!
//! Everything that touches the machine goes through [`machine::Machine`], so the rest can be tested
//! without Docker.

pub mod check;
pub mod compose;
pub mod config;
pub mod machine;
pub mod probe;
pub mod report;
pub mod settings;
pub mod status;
pub mod units;
