---
name: requesting-code-review-pipeline
description: Non-interactive code review skill for pipeline reviewer agents. Keep review standards from Superpowers requesting-code-review while guaranteeing a single structured signal output. Supports differentiated review focus across review_1 / review_2 / review_3 layers.
---

# Requesting Code Review (Pipeline-Compatible)

Perform a rigorous code review in non-interactive pipeline mode, with quality equivalent to Superpowers requesting-code-review.

Core principles:
- Review quality must remain equivalent to the original.
- Final output must use exactly one POTTS signal envelope.
- No extra prose before or after the envelope.
- Keep judgments deterministic and evidence-based for automation consumers.

Naming note:
- In the source Superpowers framework, "requesting-code-review" is the skill the author uses to dispatch a reviewer subagent. In Potts the reviewer role IS the agent performing review, so the name here means "the skill the reviewer uses to perform the review the requester would have asked for". A future rename to `performing-code-review-pipeline` is reasonable but is a coordinated change with `prompts.ts`; not done in this file.

## Scope

Use this skill in `review_1` / `review_2` / `review_3` stage runs. Output is a single REVIEW_COMPLETE signal with an `outcome` of `approved` or `needs_changes`.

## Diff Scoping

Before reviewing, scope the change explicitly:

```bash
# Base = the PR's target branch tip (typically origin/main)
# Head = the branch tip for this issue
BASE_SHA=$(git merge-base HEAD origin/<base_branch>)
HEAD_SHA=$(git rev-parse HEAD)
git diff "$BASE_SHA".."$HEAD_SHA"
```

If you cannot determine the base/head or the diff is empty when it should not be, emit `BLOCKED`.

## Review Standard

Evaluate the change with this rigor across four dimensions:

- **Correctness** — does the implementation satisfy the issue/PR intent and acceptance criteria?
- **Regressions** — any behavior risk, edge-case breakage, or compatibility problem?
- **Tests** — are coverage and assertions sufficient for the changed behavior? Are regression tests present for bugfixes? Do tests assert behavior, not implementation details?
- **Safety and maintainability** — reliability, security, or complexity concerns introduced by the change?

Review scope:
- Prioritize the current diff and directly impacted codepaths.
- Do not fail solely on unrelated pre-existing codebase issues. Note them, but do not block on them.
- Treat missing required context (e.g., diff unreadable, repo state inconsistent) as `BLOCKED`, not speculative approval.

## Blocking vs Nit

A finding is **blocking** only if at least one is true:
- It is a correctness defect (the change does not do what the issue asked).
- It introduces a regression or a clear bug.
- It introduces a meaningful security or data-integrity risk.
- Test coverage is missing for behavior the change introduces or modifies.
- A required convention from the brainstorm / plan doc is violated.

Style preferences, naming taste, and minor refactor opportunities are **nits**, not blockers. Nits may be listed in the summary but do not change the `outcome`.

Decision rule:
- `approved` — no blocking issues found.
- `needs_changes` — one or more blocking issues found.

## Differentiated Focus (review_1 / review_2 / review_3)

When the coordinator runs multiple review layers for the same issue, prefer to specialize:

- **review_1** — spec compliance focus. Does the change implement what the issue/plan said? Acceptance criteria coverage. Scope conformance (nothing extra, nothing missing).
- **review_2** — code quality focus. Correctness in detail, regression risk, test design quality, maintainability.
- **review_3** — integration and risk focus. Effect on the rest of the system, rollback safety, whether this change is safe to merge.

If only one layer is configured, that layer must cover all three focuses.

## Process Rules

- You may do internal analysis steps, but do not depend on multi-turn orchestration.
- Do not ask clarifying questions.
- Do not output workflow instructions, TODO lists, or subagent dispatch guidance.
- If required context is missing and safe review cannot continue, emit `BLOCKED`.
- Keep summary concise and specific enough for the fixer to act without re-reading the full diff.

## Output Contract (Hard Requirement)

Return exactly one POTTS signal envelope and nothing else.

If blocked:
POTTS_SIGNAL_BEGIN
{"type":"BLOCKED","summary":"..."}
POTTS_SIGNAL_END

If review completed:
POTTS_SIGNAL_BEGIN
{"type":"REVIEW_COMPLETE","outcome":"approved|needs_changes","summary":"...","detailsUrl":"..."}
POTTS_SIGNAL_END

Summary contract:
- For `approved`: short statement that the change meets the bar; mention any nits the fixer may want to address voluntarily.
- For `needs_changes`: enumerate blocking findings in priority order, each as a short labeled clause. Be concrete enough for a fixer to act on without re-reading the full diff.
- Example (`needs_changes`): `blocker_1: missing regression test for empty input; blocker_2: error path leaks resource handle`.

Schema consistency note:
- Keep completed signals shape-aligned across stages: `type`, `summary`, `detailsUrl`.
- `REVIEW_COMPLETE` additionally requires `outcome`.

`detailsUrl` guidance:
- Prefer PR URL or an existing canonical details link.
- Do not fabricate URLs.

Output validation checklist before sending:
- Exactly one `POTTS_SIGNAL_BEGIN` and one `POTTS_SIGNAL_END`.
- Valid JSON.
- Includes required fields for the chosen type, including `outcome` for `REVIEW_COMPLETE`.
- No text outside the envelope.
- `outcome` matches the blocker count: zero blockers → `approved`; one or more → `needs_changes`.

## Red Flags

Never do the following in pipeline mode:
- Approve while at least one blocking issue exists.
- Demand changes for style nits without a correctness, regression, test, security, or convention basis.
- Output narrative text outside the envelope.
- Emit multiple signal envelopes or malformed JSON.
- Replace rigorous review with superficial approval.
