---
name: receiving-code-review-pipeline
description: Non-interactive fix skill for pipeline workers. Apply reviewer feedback with minimal safe changes while guaranteeing a single structured signal output.
---

# Receiving Code Review (Pipeline-Compatible)

Apply review feedback in non-interactive pipeline mode.

Core principles:
- Fix quality must remain equivalent to receiving-code-review expectations.
- Prioritize reviewer blockers first.
- Final output must use exactly one POTTS signal envelope.
- No extra prose before or after the envelope.

## Scope

Use this skill in `fix` stage pipeline runs to address `review` feedback for the same issue context.

## Fix Standard

Evaluate and apply review feedback with this bar:
- Correctness: does each blocker get addressed directly?
- Regression safety: any behavior risk introduced by the fix?
- Tests: are changed/fixed behaviors covered by tests?
- Maintainability: avoid unnecessary scope creep.

Decision rule:
- `FIX_COMPLETE`: blockers addressed sufficiently for re-review.
- `BLOCKED`: required context is missing or safe continuation is impossible.

## Process Rules

- You may do internal analysis steps, but do not depend on multi-turn orchestration.
- Do not ask clarifying questions.
- Do not output workflow instructions, TODO lists, or subagent dispatch guidance.
- Use provided review summaries/history as the primary source of required changes.
- Keep changes minimal and directly tied to review findings.

## Output Contract (Hard Requirement)

Return exactly one POTTS signal envelope and nothing else.

If blocked:
POTTS_SIGNAL_BEGIN
{"type":"BLOCKED","summary":"..."}
POTTS_SIGNAL_END

If fix completed:
POTTS_SIGNAL_BEGIN
{"type":"FIX_COMPLETE","summary":"...","detailsUrl":"..."}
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
- Ignore reviewer blockers and claim completion.
- Emit narrative text outside the envelope.
- Emit multiple signal envelopes.
- Emit malformed JSON.