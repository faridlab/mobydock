# Risk register

Changes that touch money, access, data or a contract others use, until the weekly full run proved them. The run clears its lines.

| Date | What changed | What proves it |
|---|---|---|
| 2026-12-25 | `web` can change a stack, behind an access key | `cargo test` (`web`, `tests/panel.rs`), and a browser walk on a throwaway stack: update, a failure before and in the migration, both ways back |
