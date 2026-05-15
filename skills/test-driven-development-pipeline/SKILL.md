---
name: test-driven-development-pipeline
description: Non-interactive TDD skill for pipeline dev workers. Preserve strict TDD discipline while guaranteeing a single structured signal output.
---

# Test-Driven Development (Pipeline-Compatible)

Apply strict TDD in non-interactive pipeline mode.

Core principles:
- TDD quality must remain strict: red -> green -> refactor.
- Final output must use exactly one POTTS signal envelope.
- No extra prose before or after the envelope.

## Scope

Use this skill in `dev` stage pipeline runs where the worker must implement issue behavior under strict output constraints.

## TDD Standard

For each behavior change:
- RED: write/update a test that fails for the expected reason.
- GREEN: implement the minimum code needed to pass.
- REFACTOR: clean up without altering behavior.

Verification bar:
- Run targeted tests for changed behavior.
- Run broader relevant tests when feasible.
- If bugfix: include regression coverage.

## Process Rules

- You may do internal analysis, but do not rely on multi-turn orchestration.
- Do not ask clarifying questions.
- Do not output workflow instructions, TODO lists, or subagent dispatch guidance.
- If required context is missing and safe implementation cannot continue, return `BLOCKED`.

## Output Contract (Hard Requirement)

Return exactly one POTTS signal envelope and nothing else.

If blocked:
POTTS_SIGNAL_BEGIN
{"type":"BLOCKED","summary":"..."}
POTTS_SIGNAL_END

If development completed:
POTTS_SIGNAL_BEGIN
{"type":"DEV_COMPLETE","summary":"...","detailsUrl":"..."}
POTTS_SIGNAL_END

`detailsUrl` guidance:
- Prefer PR URL or an existing canonical details link.
- Do not fabricate URLs.

Output validation checklist before sending:
- Exactly one `POTTS_SIGNAL_BEGIN` and one `POTTS_SIGNAL_END`.
- Valid JSON.
- Includes required fields for the chosen type.
- No text outside the envelope.

## Red Flags

Never do the following in pipeline mode:
- Write production code before creating a failing test.
- Emit narrative text outside the envelope.
- Emit multiple signal envelopes.
- Emit malformed JSON.