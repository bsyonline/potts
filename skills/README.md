# potts-skills

Pipeline-compatible skills for [Potts](../potts), adapted from [Superpowers](../superpowers).

Each skill enforces:
- Non-interactive execution (no "ask the user" steps)
- Exactly one POTTS signal envelope as output
- Domain-specific quality bar equivalent to the Superpowers source

## Stage → Skill mapping

| Pipeline stage | Primary skill | Cross-stage discipline |
|---|---|---|
| brainstorm | `brainstorming-pipeline` | — |
| design | (covered by brainstorming-pipeline for now; consider a dedicated `design-pipeline` if design and brainstorm diverge in your workflow) | — |
| plan | `writing-plans-pipeline` | — |
| dev | `test-driven-development-pipeline` + `finishing-a-development-branch-pipeline` | `verification-before-completion-pipeline` |
| review_1 / review_2 / review_3 | `requesting-code-review-pipeline` (with differentiated focus per layer) | — |
| fix / self_fix | `receiving-code-review-pipeline` + `systematic-debugging-pipeline` | `verification-before-completion-pipeline` |
| verify | `verification-before-completion-pipeline` | — |

## Skill inventory

### New (added in this revision)

- **`brainstorming-pipeline`** — produce `docs/brainstorm.md` with 2-3 candidate approaches, a chosen recommendation, and explicit open questions. Signal: `BRAINSTORM_COMPLETE`.
- **`writing-plans-pipeline`** — produce `docs/plan.md` with bite-sized TDD tasks and file structure. Oversized scope surfaces as `BLOCKED`. Signal: `PLAN_COMPLETE`.
- **`systematic-debugging-pipeline`** — root-cause-first fix discipline. The `FIX_COMPLETE` summary must contain `root_cause:`, `fix:`, `verified_by:` clauses. Signal: `FIX_COMPLETE`.
- **`verification-before-completion-pipeline`** — evidence-before-claims gate. `VERIFY_COMPLETE` summary must contain `verification_command:`, `exit_code:`, `evidence:` clauses. Also referenced by dev/fix stages as a cross-stage discipline.
- **`finishing-a-development-branch-pipeline`** — completion checklist for the developer: full-suite pass + structured PR body (What changed / Why / How verified / Risks). Signal: `DEV_COMPLETE`.

### Optimized (carried over from `potts/skills` with changes)

- **`test-driven-development-pipeline`**
  - Added the "watch the test fail" requirement explicitly: if you never observed RED, you have not done TDD.
  - Added a documentation-only carve-out so doc-only tasks are not falsely blocked.
  - Added a `verified_by:` clause requirement on `DEV_COMPLETE`, aligned with `verification-before-completion-pipeline`.
  - Added explicit prohibition: no production code before a failing test exists.

- **`requesting-code-review-pipeline`**
  - Added a naming note: this is the skill the reviewer uses to perform the review (not to request one). A future rename to `performing-code-review-pipeline` is reasonable.
  - Added diff scoping guidance using `BASE_SHA` / `HEAD_SHA` via `git merge-base`.
  - Added explicit "blocking vs nit" criteria so `outcome` is deterministic.
  - Added a differentiated-focus section for review_1 (spec compliance), review_2 (code quality), review_3 (integration & risk).
  - Tightened summary contract: blockers must be enumerated as labeled clauses for the fixer to consume.

- **`receiving-code-review-pipeline`**
  - Added a "verify before implementing" step — review feedback can be wrong; check against codebase reality before applying.
  - Added one-finding-at-a-time discipline (run tests after each, not batched at end).
  - Cross-references `systematic-debugging-pipeline` for bug-shaped findings: `FIX_COMPLETE` summary should carry `root_cause:` in that case.
  - Added `verified_by:` clause requirement on `FIX_COMPLETE`.
  - Added explicit allowance for declining technically-incorrect feedback, with reasoning in the summary.

## Signal summary conventions

Pipeline-wide labeled clauses (parsed by coordinator and downstream agents):

| Clause | Required by signal | Meaning |
|---|---|---|
| `root_cause:` | `FIX_COMPLETE` (bug-shaped) | One-sentence statement of why the bug existed |
| `fix:` | `FIX_COMPLETE` | One-sentence statement of what the fix does |
| `verified_by:` | `DEV_COMPLETE`, `FIX_COMPLETE` | Command actually run + exit code |
| `verification_command:` / `exit_code:` / `evidence:` | `VERIFY_COMPLETE` | The full evidence triple |

To enforce these contracts, consider adding a parser check in `src/signals/parser.ts` that rejects summaries missing required clauses for their signal type.

## Recommended adoption order

If retrofitting an existing Potts setup, adopt in this order — each step is independently useful:

1. **`verification-before-completion-pipeline`** + extend signal summary parsing for `verified_by:` clauses. Highest leverage: blocks the largest class of "false success" failures.
2. **`systematic-debugging-pipeline`** for the fixer role. Fixes the quality bottleneck in the review→fix loop.
3. **Differentiated review focus** across review_1 / review_2 / review_3 (prompts-level change, not a new skill file).
4. **`brainstorming-pipeline` + `writing-plans-pipeline`** for upstream design stages. Best done after 1-3 are stable so you can measure the quality lift.
5. **`finishing-a-development-branch-pipeline`** as the final dev-stage gate.

## What was deliberately not ported

These Superpowers skills were evaluated and intentionally left out:

- `using-superpowers`, `writing-skills` — meta-skills for users of the Superpowers framework; not runtime-useful.
- `github-issue-workflow` — Potts itself is this orchestrator. The skill would be redundant.
- `using-git-worktrees` — Potts uses branch-per-issue (`issue-<N>-<slug>`), not worktrees.
- `dispatching-parallel-agents` — coordinator-level concern, not agent-level. Reconsider if review layers are ever run in parallel.
- `executing-plans` — covered by the developer role + `test-driven-development-pipeline`. The original relies on interactive TodoWrite, which does not translate.
- `subagent-driven-development` — the two-stage review pattern was extracted into the review_1/2/3 differentiation guidance in `requesting-code-review-pipeline` instead of a separate skill file.
