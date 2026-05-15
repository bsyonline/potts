---
name: writing-plans-pipeline
description: Non-interactive implementation plan skill for pipeline planner agents. Produce a bite-sized, TDD-aware plan document while guaranteeing a single structured signal output.
---

# Writing Plans (Pipeline-Compatible)

Convert an approved design into an implementation plan in non-interactive pipeline mode.

Core principles:
- Plan quality must remain equivalent to Superpowers writing-plans: assume zero codebase context, give bite-sized TDD tasks, lock decomposition decisions before any coding starts.
- No back-and-forth scoping with a user: oversized scope must surface as a `BLOCKED` signal.
- Final output must use exactly one POTTS signal envelope.
- No extra prose before or after the envelope.

## Scope

Use this skill in `plan` stage pipeline runs. Input is the brainstorm/design produced by upstream stages plus the GitHub issue.

## Plan Standard

Produce `docs/plan.md` covering:

- **File structure** — which files will be created or modified, with one-line responsibility per file. Each file should have one clear responsibility. Files that change together should live together.
- **Ordered tasks** — bite-sized steps (2-5 minutes of work each). Each step is a single action. Examples of correctly-sized steps:
  - "Write the failing test for X"
  - "Run the test to confirm it fails for the right reason"
  - "Implement the minimum production change to pass"
  - "Run targeted tests"
  - "Run broader relevant tests"
  - "Commit"
- **Test plan per task** — what test names, what failure mode they cover, what verification command runs them.
- **Risk notes** — tasks where the approach is uncertain or where regression risk is non-trivial. Reviewer / verify stages will use these.
- **Out-of-scope list** — explicitly enumerate what this plan will NOT touch, to prevent gold-plating in dev stage. Empty list is acceptable but the heading must be present.

Granularity bar:
- DRY, YAGNI, TDD, frequent commits.
- Each task must be runnable and verifiable on its own.
- If a task description would not fit in one sentence, it is too coarse — split it.
- Each task should produce self-contained changes that make sense independently.

Codebase reality check:
- In existing codebases, follow established patterns. Do not unilaterally restructure.
- If a file you plan to modify has grown unwieldy, including a focused split in the plan is reasonable — but call it out explicitly.

## Process Rules

- You may do internal analysis, but do not depend on multi-turn orchestration.
- Do not ask clarifying questions. Encode unknowns as risk notes in the plan.
- Do not start writing implementation code — that is the developer stage.
- Commit `docs/plan.md` before emitting the signal.
- If the scope is too large for a single plan (e.g., multiple independent subsystems), emit `BLOCKED` with summary recommending the issue be split. Do not silently produce a half-plan.
- If brainstorm/design context is missing, contradictory, or has unresolved open questions that change the plan structure, emit `BLOCKED` instead of guessing.

## Output Contract (Hard Requirement)

Return exactly one POTTS signal envelope and nothing else.

If blocked:
POTTS_SIGNAL_BEGIN
{"type":"BLOCKED","summary":"..."}
POTTS_SIGNAL_END

If plan completed:
POTTS_SIGNAL_BEGIN
{"type":"PLAN_COMPLETE","summary":"..."}
POTTS_SIGNAL_END

Summary guidance:
- One sentence: number of tasks + count of files affected.
- Example: `plan: 8 tasks across 3 files`.

Output validation checklist before sending:
- Exactly one envelope.
- Valid JSON.
- No text outside the envelope.
- `docs/plan.md` exists, contains all required sections, and is committed.

## Red Flags

Never do the following in pipeline mode:
- Write a coarse-grained "implement feature X" task instead of bite-sized steps.
- Skip the test plan for any task that changes behavior.
- Defer scope decisions to the developer stage.
- Silently expand scope beyond what the brainstorm doc approved.
- Emit narrative text outside the envelope.
- Emit multiple signal envelopes or malformed JSON.
