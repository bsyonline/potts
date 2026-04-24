# Potts

Single-machine coordinator that runs one active GitHub issue at a time through:

- `pipeline:todo`
- `pipeline:in_dev`
- `pipeline:in_review`
- `pipeline:fixing_review`
- `pipeline:blocked`
- `pipeline:done`

Rules:
- exactly one active issue at a time
- next issue is selected from `pipeline:todo`
- highest `priority:*` first, then oldest creation time
- coordinator is the only writer of `pipeline:*` labels
- worker agents emit structured signal blocks; coordinator advances state
- runtime execution state, attempts, and retry history are stored in local SQLite (`COORDINATOR_DB_PATH`)
- each issue is developed on a dedicated branch (`issue-<number>-<slug>`)
- `DEV_COMPLETE` and `FIX_REVIEW_COMPLETE` trigger commit/push + PR creation (or reuse)
- `REVIEW_COMPLETE(approved)` triggers PR merge to `BASE_BRANCH`
- before a new issue branch is created, coordinator syncs local base branch from remote
