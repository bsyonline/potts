# Pipeline Flatten — Design Spec

**Date:** 2026-04-30
**Status:** Approved

## Overview

Simplify the pipeline stage model by removing the numbered suffix design (`review_1`, `fix_2`, `self_fix_N`). Retain multi-round review-fix cycling, but replace the multi-reviewer chaining pattern with a flat `review → fix` loop. When the fix loop is exhausted, the coordinator retries from `dev` with accumulated review history as context; if a second retry also exhausts the fix loop, the issue moves to `blocked`.

## Motivation

The numbered suffix system was designed to support serial reviewer chaining (A reviews, then B reviews, then C reviews). This pattern adds complexity without a compelling use case for the current system. The `self_fix_N` concept — asking a reviewer to fix code — violates role separation and its behavior is confusing. Flattening removes these concepts entirely.

## New Stage Model

```
todo → brainstorm → design → plan → dev → review
                                         ↓ approved
                                        done
                                         ↓ needs_changes
                                         fix → review  (loop up to maxReviewFixLoops)
                                         ↓ loop exhausted, devRetryCount < 1
                                         dev  (retry with full review history)
                                         ↓ loop exhausted, devRetryCount ≥ 1
                                        blocked
```

`BLOCKED` / `FAILED` signals from any stage always route to `blocked`.

## Type Changes

### `PipelineStage`

```typescript
export type PipelineStage =
  | "todo" | "brainstorm" | "design" | "plan"
  | "dev" | "review" | "fix"
  | "blocked" | "done";
```

`ReviewLevel` type alias deleted. `verify` stage removed (was unused in current coordinator flow).

### `AgentSignalType`

`FIX_REVIEW_COMPLETE` renamed to `FIX_COMPLETE` for clarity.

```typescript
export type AgentSignalType =
  | "BRAINSTORM_COMPLETE" | "DESIGN_COMPLETE" | "PLAN_COMPLETE"
  | "DEV_COMPLETE" | "REVIEW_COMPLETE" | "FIX_COMPLETE"
  | "VERIFY_COMPLETE" | "BLOCKED" | "FAILED";
```

## State Machine

### `transition()` signature

```typescript
// Before
transition(stage, signal, reviewLayers, fixingLoopCount, maxReviewFixLoops)

// After
transition(stage, signal, fixLoopCount, devRetryCount, maxReviewFixLoops)
```

`reviewLayers` removed. `devRetryCount` added (how many times this issue has already been retried from `dev` after fix loop exhaustion).

### Transition table

| Current stage | Signal / condition | Next stage |
|---|---|---|
| `brainstorm` | any success | `design` |
| `design` | any success | `plan` |
| `plan` | any success | `dev` |
| `dev` | success | `review` |
| `review` | `approved` | `done` |
| `review` | `needs_changes`, fixLoopCount < max | `fix` |
| `review` | `needs_changes`, fixLoopCount ≥ max, devRetryCount < 1 | `dev` |
| `review` | `needs_changes`, fixLoopCount ≥ max, devRetryCount ≥ 1 | `blocked` |
| `fix` | any success | `review` |
| any | `BLOCKED` or `FAILED` | `blocked` |

### Helper functions deleted

`reviewLevel()`, `fixLevel()`, `selfFixLevel()` are all removed. `roleForStage()` becomes a plain switch with no regex.

## Config Changes

### Removed fields

- `review_layers` / `reviewLayers` — no longer meaningful
- `agent.review_1`, `agent.review_2`, `agent.review_3` — replaced by `agent.review`
- `agent.fixing_1`, `agent.fixing_2`, `agent.fixing_3` — replaced by `agent.fix`

### Retained fields

- `max_review_fix_loops` / `maxReviewFixLoops` — controls how many fix attempts before escalating to dev retry
- All other coordinator and agent fields unchanged

### `MAX_DEV_RETRIES`

Internal constant `MAX_DEV_RETRIES = 1` in `coordinator.ts`. Not configurable — always exactly one dev retry before blocking.

## Coordinator Changes

### Removed helpers

- `pairedFixingStage()` — no longer needed
- `isFixingStage()` simplified: `stage === "fix"` (no regex)

### `devRetryCount`

New value computed per active issue before calling `transition()`:

```typescript
const devRetryCount = this.taskStore.completedDevRetries(activeIssue.number);
```

### Review history on dev retry

When `review → dev` transition fires (fix loop exhausted, first retry), `extraContext` includes all accumulated review summaries so the developer agent understands what has already been tried:

```typescript
if (stage === "review" && nextStage === "dev") {
  const allReviews = findAllReviewSummaries(comments);
  extraContext = [extraContext, "", `Review history:\n${allReviews.join("\n---\n")}`].join("\n");
}
```

`findAllReviewSummaries()` added to `comments.ts` (alongside existing `findLatestReviewSummary`).

## TaskStore Changes

### New method: `completedDevRetries(issueNumber)`

Counts how many times a `dev` stage task for this issue has been created after the first one — i.e., dev retries triggered by fix loop exhaustion.

```typescript
completedDevRetries(issueNumber: number): number {
  // Count succeeded dev tasks with attempt > 1
  // (attempt 1 = initial dev run, attempt 2+ = retries)
  const row = this.db.prepare(`
    SELECT COUNT(*) as count
    FROM tasks
    WHERE issue_number = ? AND stage = 'dev' AND status = 'succeeded' AND attempt > 1
  `).get(issueNumber) as { count: number };
  return row.count;
}
```

## Backward Compatibility

### Label aliases in `labels.ts`

Old GitHub labels from running instances are mapped to new stage names on read:

```typescript
const STAGE_ALIASES: Record<string, PipelineStage> = {
  // existing
  in_dev: "dev",
  verifying: "verify",
  fixing_1: "fix", fixing_2: "fix", fixing_3: "fix",
  // new: flatten old numbered stages
  review_1: "review", review_2: "review", review_3: "review",
  self_fix_1: "dev", self_fix_2: "dev", self_fix_3: "dev",
};
```

`self_fix_N` maps to `dev` — issues stuck in self_fix will be retried from dev on next tick.

## Testing

### `state-machine.test.ts` — rewritten

**Retained groups:**
- `brainstorm → design → plan → dev`
- `dev → review`
- `review approved → done`
- `review needs_changes, fixLoopCount < max → fix`
- `review needs_changes, fixLoopCount ≥ max, devRetryCount < 1 → dev`
- `review needs_changes, fixLoopCount ≥ max, devRetryCount ≥ 1 → blocked`
- `fix → review`
- `BLOCKED / FAILED → blocked` (any stage)

**Deleted groups:**
- All `review_2`, `review_3`, `fix_2`, `fix_3`, `self_fix_N` cases
- `reviewLevel`, `fixLevel`, `selfFixLevel` helper tests

### `task-store.test.ts` — new test

`completedDevRetries()` unit test: inserts dev tasks at attempt 1, 2, 3; verifies count returns number of succeeded tasks with attempt > 1.

### Other test files

All references to `review_1`/`fix_1`/`self_fix_1` in `coordinator-flow.test.ts`, `manual-trigger.test.ts`, etc. updated to `review`/`fix`/`dev`.
