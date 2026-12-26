//! Checks and shows the state of Docker Compose stacks.
//!
//! Everything that touches the machine goes through [`machine::Machine`], so the rest can be tested
//! without Docker.

pub mod accounts;
pub mod act;
pub mod addresses;
pub mod apps;
pub mod asker;
pub mod backup;
mod catalogue;
pub mod check;
pub mod compose;
pub mod compose_app;
pub mod config;
pub mod deploy;
pub mod gateway;
pub mod history;
pub mod http;
mod image_app;
pub mod inherited;
pub mod init;
pub mod job;
pub mod lock;
pub mod machine;
pub mod panel;
pub mod people;
pub mod probe;
pub mod report;
pub mod review;
pub mod secret;
pub mod serve;
pub mod service;
pub mod settings;
pub mod stacks;
pub mod status;
pub mod store;
pub mod telegram;
pub mod text;
pub mod time;
pub mod trust;
pub mod units;
pub mod update;
mod variables;
pub mod version;
pub mod watch;
