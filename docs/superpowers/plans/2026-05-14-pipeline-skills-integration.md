# Pipeline Skills Integration Plan

**Date:** 2026-05-14
**Status:** Draft
**Source skills:** `../../../../potts-skills/` (5 new + 3 optimized)

## Overview

Integrate the `potts-skills/` skill set into Potts. The central design lever is **structured signal summaries** — every success signal must carry labeled clauses (`verified_by:`, `root_cause:`, `verification_command:`, etc.) that the parser validates. This converts soft prompt-level guidance into hard runtime contracts.

This plan targets the current flattened pipeline model from `2026-04-30-pipeline-flatten`: numbered review/fix stages and the verify stage are not restored. Legacy labels such as `pipeline:review_1` remain compatibility aliases for the canonical `review` stage.

## Goals

- Eliminate "fake completion" signals (agent claims success without evidence).
- Keep the flattened `review → fix` loop while making review output stricter and more actionable.
- Enforce root-cause discipline on the fixer.
- Add brainstorm / plan upstream stages on top of the existing developer / reviewer / fixer pipeline.

## Out of Scope

- Renaming `requesting-code-review-pipeline` → `performing-code-review-pipeline` (separate cosmetic task).
- Adding new pipeline stages beyond what `prompts.ts` already supports.
- Parallel execution of review layers (coordinator concern).
- Replacing the opencode backend or signal envelope protocol.

## File Structure

Files this plan modifies. Each file has one responsibility.

| File | Responsibility |
|---|---|
| `potts.toml` | Per-agent skill array; skills directory path |
| `src/runner/skill-selector.ts` | Resolve multi-skill list per stage; preserve existing single-skill fallback |
| `src/runner/agent-runner.ts` | Concatenate selected skill contents into the agent prompt |
| `src/runner/prompts.ts` | Update success-signal examples with labeled clauses |
| `src/signals/parser.ts` | Extract labeled clauses from `summary`; validate required clauses per signal type; reject if missing |
| `src/git/` (PR creation site) | Validate commit body has the four required sections before opening PR |
| `tests/signals/parser.*` | Cover labeled-clause extraction and rejection paths |
| `tests/runner/skill-selector.*` | Cover multi-skill resolution |

Out-of-scope files (touch only if the linked task explicitly calls for it): `coordinator.ts`, `pipeline/state-machine.ts`, `storage/`.

## Phase 1 — Verification Contract (highest leverage)

**Why first:** Catches the largest class of failures (agents claiming success without evidence) and lays the parser machinery the later phases reuse.

### Tasks

1. **Point coordinator at `potts-skills/`**
   - Edit `potts.toml`: add a global `[skills]` section with `dir = "../potts-skills"` (relative to the workspace), or per-agent `skills_dir` if shared default is undesirable.
   - Edit `src/runner/skill-selector.ts`: allow the skill-name → path resolution to accept the configured dir; keep the existing `potts/skills/` path as a fallback for one release.

2. **Add `parseLabeledClauses` to signal parser**
   - Edit `src/signals/parser.ts`:
     - Add `parseLabeledClauses(summary: string): Record<string, string>` that matches `^|;\s*(\w+):\s*(.+?)(?=;\s*\w+:|$)`.
     - Add `validateSummaryClauses(signal: PottsSignal): ValidationResult` with per-type required-clause rules:
       - `VERIFY_COMPLETE` requires `verification_command`, `exit_code`, `evidence`.
       - `DEV_COMPLETE` requires `verified_by`.
       - `FIX_COMPLETE` requires `verified_by`, `root_cause`, `fix`.
     - Missing clauses → return `invalid` with a specific reason string.
   - The signal-handling path treats `invalid` the same as malformed JSON: retry the run, surface the reason back into the next prompt so the agent can correct.

3. **Keep verification as a contract, not a pipeline stage**
   - Do not add `[agent.verify]`; the flattened pipeline has no canonical verify stage.
   - Edit `src/runner/prompts.ts` verifier branch only for manual/verifier callers: replace the inline `VERIFY_COMPLETE` example with the labeled-clause form (`verification_command:`, `exit_code:`, `evidence:`).

4. **Update dev / fix prompt examples to include `verified_by:`**
   - Edit `src/runner/prompts.ts` developer + fixer branches: update both the success-signal example strings to include `verified_by: <command> (exit <n>)` as part of the summary.

5. **Tests**
   - Add `tests/signals/parser.labeled-clauses.test.ts` covering: well-formed, missing clause, multiple-clause ordering, edge cases (empty value, embedded `;`).
   - Add a coordinator-level integration test: feed in a `DEV_COMPLETE` signal missing `verified_by:` and assert it is rejected.

**Verification command for this phase:** `npm test` (or your project's test entry) and a smoke run on a simple issue, confirming a hand-crafted "lying" signal is rejected and retried.

**Exit criteria:** parser tests green; smoke issue completes with all success signals carrying the required clauses.

## Phase 2 — Fixer Quality (systematic-debugging)

**Why next:** The fix stage is the bottleneck in the review→fix loop. Root-cause discipline raises fix quality directly.

### Tasks

1. **Decide multi-skill loading approach**
   - Today `skill-selector.ts` resolves one skill per stage. Two skills now apply to the fixer (`receiving-code-review-pipeline` + `systematic-debugging-pipeline`).
   - Recommendation: extend the selector to accept an array of skill names and return concatenated SKILL.md contents joined by `\n\n---\n\n`. Keep single-string config as a backward-compatible shorthand.
   - Edit `src/runner/skill-selector.ts` and its caller in `agent-runner.ts`.

2. **Assign skills to fixing agents**
   - Edit `potts.toml`:
     ```toml
     [agent.fixing_1]
     skills = ["receiving-code-review-pipeline", "systematic-debugging-pipeline"]
     [agent.fixing_2]
     skills = ["receiving-code-review-pipeline", "systematic-debugging-pipeline"]
     [agent.fixing_3]
     skills = ["receiving-code-review-pipeline", "systematic-debugging-pipeline"]
     ```

3. **Strengthen `FIX_COMPLETE` parser validation**
   - Already added in Phase 1 (requires `root_cause`, `fix`, `verified_by`).
   - For pure refactor fixes where root cause does not apply, accept the literal value `root_cause: not_applicable` and add a unit test for it.

4. **Update fixer prompt example**
   - Edit `src/runner/prompts.ts` fixer branch: success example becomes
     `{"type":"FIX_COMPLETE","summary":"root_cause: <one sentence>; fix: <one sentence>; verified_by: <cmd> (exit <n>)","detailsUrl":"..."}`.

5. **Tests**
   - Add a parser test for `FIX_COMPLETE` with missing `root_cause:` → rejected.
   - Add a parser test for `root_cause: not_applicable` → accepted.

**Exit criteria:** fixer runs produce signals with the three required clauses; the coordinator's retry path triggers when clauses are missing.

## Phase 3 — Review Contract In Flattened Pipeline

**Why next:** The flattened review stage should still produce precise, machine-usable feedback when changes are required.

### Tasks

1. **Assign the review skill to the flattened reviewer**
   - Edit `potts.toml`:
     ```toml
     [agent.review]
     skills = ["requesting-code-review-pipeline"]
     ```

2. **Keep legacy numbered review labels as aliases only**
   - Do not reintroduce `review_1`, `review_2`, or `review_3` into `PipelineStage`.
   - `pipeline:review_1/2/3` may continue to normalize to `review` for old GitHub labels, but the coordinator should run the canonical `review` stage.

3. **Update reviewer prompt**
   - Edit `src/runner/prompts.ts` reviewer branch:
     - Emphasize correctness, regressions, test coverage, integration risk, and acceptance-criteria compliance in the single review pass.

4. **Update `REVIEW_COMPLETE` summary contract**
   - For `needs_changes`, the summary must enumerate blockers as labeled clauses: `blocker_1: <text>; blocker_2: <text>`.
   - Extend parser validation to require at least one `blocker_<n>:` clause when `outcome == "needs_changes"`.

5. **Tests**
   - Add a parser test for `needs_changes` without any `blocker_<n>:` clause → rejected.
   - Keep alias tests that confirm legacy `pipeline:review_1/2/3` labels normalize to `review`.

**Exit criteria:** the flattened review stage returns structured blockers on `needs_changes`; coordinator advances `review → fix` or `review → done` correctly.

## Phase 4 — Upstream Stages (brainstorming + plans)

**Why later:** Upstream stages produce documents the dev stage relies on. They are valuable, but their quality is harder to measure until Phase 1 has stabilized completion claims.

### Tasks

1. **Verify pipeline state machine includes upstream stages**
   - Inspect `src/pipeline/state-machine.ts` for `pipeline:brainstorm`, `pipeline:design`, `pipeline:plan` (or equivalent). If missing, this becomes a separate plan — do not silently extend the state machine in this plan.

2. **Decide the designer stage**
   - Superpowers has no dedicated `design` skill (brainstorming covers both). Three options:
     - (a) Merge designer into brainstormer; pipeline goes brainstorm → plan directly.
     - (b) Keep designer with the existing inline prompt; assign no skill.
     - (c) Author a new `designing-pipeline` skill (parallel to brainstorming).
   - Recommendation: (b) for this revision; revisit if design output quality is weak in practice.

3. **Assign skills**
   - Edit `potts.toml`:
     ```toml
     [agent.brainstormer]
     skills = ["brainstorming-pipeline"]
     [agent.planner]
     skills = ["writing-plans-pipeline"]
     ```

4. **Confirm signal types are parsed**
   - `BRAINSTORM_COMPLETE`, `PLAN_COMPLETE` must be recognized in `src/signals/parser.ts`. Add them if missing.

5. **Tests**
   - Smoke run a fresh issue from `brainstorm` through `plan`; verify `docs/brainstorm.md` and `docs/plan.md` are produced and committed.

**Exit criteria:** new issues flow through brainstorm → plan → dev with docs produced and signals validated.

## Phase 5 — Developer Completion Gate

**Why last among feature phases:** mostly additive discipline; depends on Phase 1's parser to enforce `verified_by`.

### Tasks

1. **Assign finishing skill to developer agents**
   - Edit `potts.toml`:
     ```toml
     [agent.dev]
     skills = ["test-driven-development-pipeline", "finishing-a-development-branch-pipeline"]
     ```

2. **Validate PR body sections at coordinator level**
   - Edit the PR-creation site under `src/git/` (current code creates the PR on `DEV_COMPLETE`).
   - Before pushing, parse the branch-tip commit message for the four required headings: `What changed`, `Why`, `How verified`, `Risks`.
   - On missing heading: do NOT create the PR; surface the missing-heading reason back through the coordinator so the dev agent re-runs.

3. **Optional hardening — coordinator-side test rerun**
   - After `DEV_COMPLETE`, the coordinator can re-execute the project's test suite in the workspace before creating the PR. This converts the agent's `verified_by:` claim from "trust" to "verified".
   - Recommend: implement as an opt-in `[projects.coordinator.verify_dev_complete = true]` flag because it doubles dev-stage runtime.

4. **Tests**
   - Add a test that asserts the PR is not created when one of the four sections is missing.

**Exit criteria:** PRs created by Potts always carry the four sections; missing-section dev runs are retried.

## Phase 6 — Cleanup

### Tasks

1. **Migrate skill source of truth**
   - Once `potts-skills/` is in use, archive `potts/skills/` (do not delete immediately; keep one release as fallback in case of rollback).

2. **Rename `requesting-code-review-pipeline` → `performing-code-review-pipeline`** (optional)
   - Coordinated change: rename directory, update `name:` frontmatter, update `potts.toml`, update any string references in `prompts.ts`.
   - Pure cosmetic; defer if Phase 1-5 are not stable.

## Configuration Snapshot (Target)

After all phases, `potts.toml` agents section looks like:

```toml
[skills]
dir = "../potts-skills"

[agent]
backend = "opencode"
model   = "bailian-coding-plan/glm-5"

[agent.brainstormer]
skills = ["brainstorming-pipeline"]

[agent.designer]
# no skill assigned — see Phase 4 task 2

[agent.planner]
skills = ["writing-plans-pipeline"]

[agent.dev]
skills = ["test-driven-development-pipeline", "finishing-a-development-branch-pipeline"]

[agent.review]
skills = ["requesting-code-review-pipeline"]

[agent.fix]
skills = ["receiving-code-review-pipeline", "systematic-debugging-pipeline"]
```

## Risks and Tradeoffs

- **Parser strictness eats retry budget.** If the parser rejects too aggressively, retry loops consume tokens. Mitigation: include a specific reason string in the rejection (the agent reads its own error on the next run); cap retries via existing `max_retries`.
- **Multi-skill concatenation lengthens prompts.** Monitor prompt token counts after Phase 2; if a stage's combined prompt exceeds the model's effective context, the lower-priority skill should be compressed (move detail to "see also" sections) rather than dropped.
- **Coordinator-side test rerun (Phase 5 optional)** doubles dev-stage runtime. Worth it if your dominant failure mode is dev-stage dishonesty; not worth it if dev stage is already reliable after Phase 1.

## Verification (Across the Whole Plan)

After every phase:

1. Run the existing test suite. No regressions.
2. Run one smoke issue through the affected stages. Inspect signals manually; confirm contracts hold.
3. Inspect `agents.sqlite` retry counts. Healthy distribution: most runs succeed on first attempt; rejections cluster on truly malformed signals, not on legitimate-but-unparseable output.

Final acceptance: an issue created today completes the flattened pipeline (`brainstorm → design → plan → dev → review → fix loop if needed → done/PR merge`) with every success signal carrying its required labeled clauses.

## Recommended Order

Strictly sequential through Phase 1, 2, 3. Phases 4 and 5 can run in parallel after Phase 3 is stable. Phase 6 is anytime after the rest is in production.

1. Phase 1: verification contract (parser + verify skill). **Highest leverage. Do this even if you do nothing else.**
2. Phase 2: fixer quality (systematic-debugging).
3. Phase 3: flattened review contract.
4. Phase 4: upstream stages (brainstorm + plans).
5. Phase 5: developer completion gate.
6. Phase 6: cleanup + optional rename.
