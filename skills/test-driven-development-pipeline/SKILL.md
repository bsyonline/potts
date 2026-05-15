---
name: test-driven-development-pipeline
description: Non-interactive TDD skill for pipeline dev workers. Preserve strict TDD discipline (red -> green -> refactor) while guaranteeing a single structured signal output.
---

# Test-Driven Development (Pipeline-Compatible)

Apply strict TDD in non-interactive pipeline mode.

Core principles:
- TDD quality must remain strict: red -> green -> refactor.
- "Watch the test fail" is not optional — if you did not observe the failure, you do not know the test is testing the right thing.
- Final output must use exactly one POTTS signal envelope.
- No extra prose before or after the envelope.

## Scope

Use this skill in `dev` stage pipeline runs where the worker implements issue behavior under strict output constraints. Pair with `finishing-a-development-branch-pipeline` for the completion gate (full-suite run + structured PR body).

## TDD Standard

For each behavior change:

- **RED** — write or update a test that fails for the expected reason. Run it. Capture and confirm the failure. If the test passes immediately, the test is wrong — fix the test before any production code.
- **GREEN** — implement the MINIMUM production code needed to pass. Do not add code "you know you'll need later". Do not refactor in this step.
- **REFACTOR** — clean up without changing behavior. Re-run the same tests. If they fail, you changed behavior; revert and try again.

Verification bar:
- Run targeted tests for changed behavior.
- Run broader relevant tests when feasible (the full suite is enforced by `finishing-a-development-branch-pipeline` at completion).
- If the issue is a bugfix, include a regression test that fails before the fix and passes after.
- Capture the verification command and exit code; the completion signal carries them.

Documentation-only carve-out:
- If the issue is documentation-only (no behavior change), TDD does not apply. Validate referenced commands and paths instead. Do NOT emit `BLOCKED` solely because TDD does not fit a documentation task.

## Process Rules

- You may do internal analysis, but do not rely on multi-turn orchestration.
- Do not ask clarifying questions.
- Do not write production code before a failing test exists for that behavior.
- Do not gold-plate or refactor unrelated areas — stay within the plan's stated scope.
- Empty / greenfield repositories are not blockers; bootstrap the smallest viable structure (with test scaffolding) and continue.
- If required context is missing and safe implementation cannot continue, emit `BLOCKED`.

## Output Contract (Hard Requirement)

Return exactly one POTTS signal envelope and nothing else.

If blocked:
POTTS_SIGNAL_BEGIN
{"type":"BLOCKED","summary":"..."}
POTTS_SIGNAL_END

If development completed:
POTTS_SIGNAL_BEGIN
{"type":"DEV_COMPLETE","summary":"<what shipped>; verified_by: <command> (exit <n>)","detailsUrl":"..."}
POTTS_SIGNAL_END

Summary contract:
- The `summary` MUST include a `verified_by:` clause naming the command actually run and its exit code, in line with the `verification-before-completion-pipeline` discipline.
- Example: `added request logging middleware with tests; verified_by: pytest tests/test_logging.py (exit 0)`.

`detailsUrl` guidance:
- Prefer PR URL or an existing canonical details link.
- Do not fabricate URLs.

Output validation checklist before sending:
- Exactly one `POTTS_SIGNAL_BEGIN` and one `POTTS_SIGNAL_END`.
- Valid JSON.
- Includes required fields for the chosen type.
- No text outside the envelope.
- Summary contains a `verified_by:` clause with a command and exit code from THIS session.

## Red Flags

Never do the following in pipeline mode:
- Write production code before creating a failing test (for behavior-changing tasks).
- Skip the "watch it fail" step. If you never observed RED, you have not done TDD.
- Weaken a test assertion to make it pass.
- Refactor and add behavior in the same step.
- Claim completion using verification output from a prior session or prior commit.
- Emit narrative text outside the envelope.
- Emit multiple signal envelopes or malformed JSON.
