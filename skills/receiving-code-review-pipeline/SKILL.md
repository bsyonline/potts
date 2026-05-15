---
name: receiving-code-review-pipeline
description: Non-interactive fix skill for pipeline fixer agents. Apply reviewer feedback with minimal safe changes, verify each finding before implementing, and guarantee a single structured signal output.
---

# Receiving Code Review (Pipeline-Compatible)

Apply review feedback in non-interactive pipeline mode.

Core principles:
- Fix quality must remain equivalent to Superpowers receiving-code-review expectations: technical rigor over performative agreement.
- Verify each finding against codebase reality before implementing — review feedback can be wrong or imprecise.
- Prioritize reviewer blockers first.
- Final output must use exactly one POTTS signal envelope.
- No extra prose before or after the envelope.

## Scope

Use this skill in `fix` stage pipeline runs to address `review` feedback for the same issue context. Pair with `systematic-debugging-pipeline` when the review finding describes a bug or unexpected behavior — root-cause discipline applies to fixes too.

## The Response Pattern

For each reviewer finding, apply this loop (single agent run, no human in the loop):

1. **Read** — the finding in full, do not react.
2. **Restate** — in your own words what the reviewer wants changed. If you cannot restate it concretely, the finding is ambiguous; treat as `BLOCKED` only if it is a blocking finding you cannot resolve.
3. **Verify against codebase** — check the actual code referenced. Reviewers sometimes describe symptoms or remember details inaccurately. If the finding is technically incorrect for THIS codebase, you may push back via the signal summary rather than blindly implementing.
4. **Evaluate** — is the proposed change technically sound for this codebase? Will it cause regressions? Are there tests that depend on current behavior?
5. **Implement** — one finding at a time. After each, run targeted tests. Do not batch fixes and verify them all at the end.
6. **Verify the fix** — run targeted tests for the changed behavior, then broader relevant tests.

## Fix Standard

Evaluate and apply review feedback with this bar:
- **Correctness** — does each blocker get addressed directly, not via a workaround that hides it?
- **Regression safety** — any behavior risk introduced by the fix? Run broader tests.
- **Tests** — are changed / fixed behaviors covered by tests? If a fix corrects a bug, add a regression test that fails before the fix.
- **Maintainability** — avoid unnecessary scope creep. No drive-by refactors. Stay tight to the reviewer findings.

If a review finding is bug-shaped (it describes a defect, regression, or unexpected behavior), apply the discipline from `systematic-debugging-pipeline`: name the root cause before fixing, and reflect it in the signal summary.

Decision rule:
- `FIX_COMPLETE` — all blocking findings addressed sufficiently for re-review.
- `BLOCKED` — required context is missing, a finding cannot be reproduced, or safe continuation is impossible.

## Forbidden Responses

In pipeline mode, performative agreement is dangerous because nothing downstream catches it:
- Never silently agree with a finding that is wrong for this codebase. Implement what is correct and explain in the summary.
- Never make the test green by weakening the assertion.
- Never claim a finding is addressed when it is only partially addressed.

## Process Rules

- You may do internal analysis steps, but do not depend on multi-turn orchestration.
- Do not ask clarifying questions.
- Do not output workflow instructions, TODO lists, or subagent dispatch guidance.
- Use provided review summaries / history as the primary source of required changes. Re-fetch from GitHub only if review context appears truncated or contradictory.
- Keep changes minimal and directly tied to review findings.
- Address blocker findings first; nits second; ignore non-actionable comments.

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

Summary contract:
- Enumerate the addressed blockers in priority order, each as a short labeled clause naming the change made.
- Include a `verified_by:` clause naming the test command run and its exit code (aligns with `verification-before-completion-pipeline`).
- If any finding was technically incorrect for this codebase and was NOT implemented as requested, state that explicitly with reasoning.
- For bug-shaped fixes, include a `root_cause:` clause (aligns with `systematic-debugging-pipeline`).
- Example: `addressed: missing regression test; root_cause: off-by-one in cursor; verified_by: pytest tests/ (exit 0)`.

`detailsUrl` guidance:
- Prefer PR URL or an existing canonical details link.
- Do not fabricate URLs.

Output validation checklist before sending:
- Exactly one `POTTS_SIGNAL_BEGIN` and one `POTTS_SIGNAL_END`.
- Valid JSON.
- Includes required fields for the chosen type.
- No text outside the envelope.
- All blocker findings either addressed or accounted for in summary with explicit reasoning.
- Summary contains a `verified_by:` clause.

## Red Flags

Never do the following in pipeline mode:
- Ignore reviewer blockers and claim completion.
- Implement a fix you cannot defend on technical grounds because "the reviewer asked".
- Batch all fixes and only run tests once at the end.
- Drive-by refactor unrelated code under "while I was in there".
- Emit narrative text outside the envelope.
- Emit multiple signal envelopes or malformed JSON.
