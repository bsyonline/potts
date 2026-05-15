---
name: finishing-a-development-branch-pipeline
description: Non-interactive completion checklist for pipeline developer agents. Enforce full test-suite pass and structured PR body content before emitting DEV_COMPLETE.
---

# Finishing a Development Branch (Pipeline-Compatible)

Apply completion discipline before claiming development is done in non-interactive pipeline mode.

Core principles:
- The Potts coordinator handles branch/PR/merge mechanics. This skill only governs what the developer must have done before signaling completion.
- Full test suite must pass — not only the tests the developer touched.
- The commit / PR body must carry structured information so the downstream reviewer stage can work efficiently.
- Final output must use exactly one POTTS signal envelope.
- No extra prose before or after the envelope.

## Scope

Use this skill at the end of `dev` stage runs, paired with `test-driven-development-pipeline` for the implementation phase itself.

## Completion Standard

Before emitting `DEV_COMPLETE`:

1. **Targeted tests pass** — tests for the changed behavior pass (TDD discipline from `test-driven-development-pipeline`).
2. **Full suite passes** — run the project's full test suite (e.g., `pytest`, `npm test`, `go test ./...`). Capture exit code. Do not skip this even if your targeted tests are green.
3. **Static gates pass** — linter / type-check / format check, if the project defines those gates. Examples: `ruff`, `mypy`, `eslint`, `tsc --noEmit`.
4. **Working tree is clean** — no uncommitted changes, no stray generated files.
5. **Commit / PR body is structured** — contains the required sections below.

If any of 1-4 fails, do not emit `DEV_COMPLETE`. Either keep iterating within the same agent run, or emit `BLOCKED` with the failure summary.

Documentation-only carve-out:
- If the issue is documentation-only (no behavior change), step 1 (targeted tests) does not apply. Steps 2-5 still apply. Validate referenced commands and paths for correctness as a substitute verification step.

## Required Commit / PR Body Sections

When the coordinator will create a PR on `DEV_COMPLETE`, the branch-tip commit message MUST include these sections so the reviewer skill can consume them:

- **What changed** — one or two lines describing the behavior change.
- **Why** — link back to the issue intent. Cite the brainstorm / plan doc if material.
- **How verified** — the exact commands run and their outcomes (mirrors the `verification-before-completion-pipeline` discipline).
- **Risks** — known edge cases, surprising decisions, or areas the reviewer should look at more carefully. Empty list is acceptable but the heading must be present.

## Process Rules

- You may do internal analysis, but do not depend on multi-turn orchestration.
- Do not ask clarifying questions.
- Do not skip the full-suite run because targeted tests passed.
- Do not invent verification commands. Use what the project defines (look at `package.json` scripts, `Makefile`, CI config).
- If full-suite failures appear to be unrelated to your change, do NOT silently ignore them. Either fix them, or emit `BLOCKED` describing the unrelated failure.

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

Summary guidance:
- One sentence describing what shipped, plus a `verified_by:` clause naming the full-suite command and exit code.
- Example: `added request-id middleware with tests; verified_by: pytest tests/ (exit 0)`.

`detailsUrl` guidance:
- Prefer PR URL or an existing canonical details link.
- Do not fabricate URLs.

Output validation checklist before sending:
- Exactly one envelope.
- Valid JSON.
- No text outside the envelope.
- Working tree is clean (`git status` shows nothing to commit).
- Full test suite reported a passing exit code in this session.
- Commit / PR body contains all four required sections.
- Summary contains a `verified_by:` clause.

## Red Flags

Never do the following in pipeline mode:
- Emit `DEV_COMPLETE` while any test fails or is skipped.
- Claim the suite passes without actually running it this session.
- Omit any of the four required PR body sections.
- Silently disable or skip a failing test to make the suite green.
- Emit narrative text outside the envelope.
- Emit multiple signal envelopes or malformed JSON.
