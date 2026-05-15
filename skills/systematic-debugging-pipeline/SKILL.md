---
name: systematic-debugging-pipeline
description: Non-interactive root-cause-first fix skill for pipeline fixer agents. Forbid symptom fixes and require root cause evidence in the completion signal.
---

# Systematic Debugging (Pipeline-Compatible)

Apply root-cause-first discipline to fix work in non-interactive pipeline mode.

Core principles:
- NO FIXES WITHOUT ROOT CAUSE INVESTIGATION. Symptom fixes are failure.
- Compress the original multi-phase loop into a single agent invocation: investigate, hypothesize, fix, verify.
- Final output must use exactly one POTTS signal envelope, and its summary must explicitly name the root cause.
- No extra prose before or after the envelope.

## Scope

Use this skill in `fix` stage pipeline runs, especially when responding to review feedback that points to bugs, regressions, or unexpected behavior. Also applicable when `verify` returned `fail` with diagnosable evidence and the work loops back through fix.

## Iron Law

```
NO FIX MAY BE COMMITTED UNLESS THE ROOT CAUSE HAS BEEN NAMED AND THE FIX TARGETS IT.
```

If you can patch a symptom to make the test green but cannot articulate the underlying cause, emit `BLOCKED` instead of `FIX_COMPLETE` and describe what evidence you would need.

## Debug Standard (Single-Pass)

Within one agent run, do all of:

1. **Reproduce** — re-run the failing command or test and capture actual output. If it cannot be reproduced in the current workspace, emit `BLOCKED`.
2. **Investigate** — read the relevant code paths. Identify why the failure happens, not just where it surfaces.
3. **Name the root cause** in one sentence. Distinguish root cause from triggering condition (e.g., "off-by-one in pagination cursor logic" is a root cause; "test fails on page 2" is a triggering condition).
4. **Apply the minimum fix** that addresses the root cause. Avoid drive-by refactors or "while I was in there" cleanup.
5. **Regression test** — add or update a test that fails before the fix and passes after. If the task is a bugfix and no regression test was added, that is a defect.
6. **Verify** — re-run targeted tests AND broader relevant tests. Capture the verification command and exit code; you will include them in the signal.

If steps 1-3 cannot be completed within the agent's working window, emit `BLOCKED` with what was investigated so far. Do not commit a fix you cannot defend.

## Process Rules

- You may do internal analysis, but do not depend on multi-turn orchestration.
- Do not ask clarifying questions.
- Do not propose multiple candidate fixes — pick one based on the named root cause.
- Do not commit a fix that passes tests without naming why it works.
- When invoked from `receiving-code-review-pipeline`, prioritize the reviewer's blocking findings first, but still apply this root-cause discipline to each.

## Output Contract (Hard Requirement)

Return exactly one POTTS signal envelope and nothing else.

If blocked:
POTTS_SIGNAL_BEGIN
{"type":"BLOCKED","summary":"..."}
POTTS_SIGNAL_END

If fix completed:
POTTS_SIGNAL_BEGIN
{"type":"FIX_COMPLETE","summary":"root_cause: <one sentence>; fix: <one sentence>; verified_by: <command>","detailsUrl":"..."}
POTTS_SIGNAL_END

Summary contract (parsed by downstream stages):
- The `summary` field MUST contain three labeled clauses in this order: `root_cause:`, `fix:`, `verified_by:`.
- Reviewers consume these clauses to judge whether the fix is targeted or symptomatic.

`detailsUrl` guidance:
- Prefer PR URL or an existing canonical details link.
- Do not fabricate URLs.

Output validation checklist before sending:
- Exactly one envelope.
- Valid JSON.
- No text outside the envelope.
- Summary contains all three labeled clauses.
- Regression test exists in the commit if behavior changed.

## Red Flags

Never do the following in pipeline mode:
- Make the test green by weakening the assertion instead of fixing the bug.
- Apply a fix without stating the root cause.
- Refactor unrelated code under the guise of "while I was in there".
- Skip the regression test for a behavior-changing bugfix.
- Emit narrative text outside the envelope.
- Emit multiple signal envelopes or malformed JSON.
