# Pipeline Flatten Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the numbered-suffix pipeline stage design (`review_1`, `fix_2`, `self_fix_N`) with flat `review` and `fix` stages, while retaining multi-round review-fix cycling and adding a dev-retry escape hatch when the fix loop is exhausted.

**Architecture:** `PipelineStage` becomes a plain literal union (no template strings). `transition()` receives `fixLoopCount` and `devRetryCount` instead of `reviewLayers`. When the fix loop is exhausted the coordinator retries from `dev` with full review history; a second exhaustion moves the issue to `blocked`. A new `completedDevRetries()` method on `TaskStore` tracks how many times dev has been restarted after a fix-loop bust.

**Tech Stack:** TypeScript, Node.js, Vitest, better-sqlite3 (via Node's built-in `DatabaseSync`), Electron (IPC layer).

**Spec:** `docs/superpowers/specs/2026-04-30-pipeline-flatten-design.md`

---

## File Map

| File | Change |
|---|---|
| `src/types.ts` | Flatten `PipelineStage`, rename `FIX_REVIEW_COMPLETE` → `FIX_COMPLETE` |
| `src/pipeline/state-machine.ts` | Delete level helpers, new `transition()` signature |
| `src/github/labels.ts` | Extend `STAGE_ALIASES` with old → new mappings |
| `src/github/comments.ts` | Fix `findLatestReviewSummary` regex, add `findAllReviewSummaries` |
| `src/storage/task-store.ts` | Add `completedDevRetries()` |
| `src/config.ts` | Remove `reviewLayers`/`review_layers`, simplify agent command config |
| `src/runner/agent-runner.ts` | Remove level-helper imports, simplify `commandForStage` switch |
| `src/runner/prompts.ts` | Remove `selfFixLevel` usage, `FIX_REVIEW_COMPLETE` → `FIX_COMPLETE` |
| `src/coordinator.ts` | New `transition()` call, `devRetryCount`, review-history injection, remove `pairedFixingStage` |
| `src/coordinator-manager.ts` | Update `TOML_ROLE_TO_AGENT_ROLE` |
| `electron/ipc/ipc-types.ts` | Remove `reviewLayers` from `ProjectSettings`, update `AGENT_ROLES` |
| `electron/ipc/settings.ts` | Remove `reviewLayers` from `ALLOWED_FIELDS` and field map |
| `electron/ipc/issues.ts` | Remove `self_fix`/`verify` branches from `toUiStatus` |
| `renderer/components/views/Pipeline.tsx` | Simplify `stageConfigKey` |
| `tests/state-machine.test.ts` | Full rewrite |
| `tests/comments.test.ts` | Update stage refs, add `findAllReviewSummaries` test |
| `tests/task-store.test.ts` | Update stage names, add `completedDevRetries` test |
| `tests/config.test.ts` | Remove `reviewLayers`/`reviewCommands` assertions, add `reviewCommand`/`fixCommand` |
| `tests/prompts.test.ts` | Remove `self_fix` test, update stage refs, `FIX_REVIEW_COMPLETE` → `FIX_COMPLETE` |
| `tests/coordinator-flow.test.ts` | Full rewrite for new flow |
| `tests/manual-trigger.test.ts` | Update `testConfig` shape |

---

## Task 1: Flatten PipelineStage and rename signal type

**Files:**
- Modify: `src/types.ts`

- [ ] **Step 1: Replace the contents of `src/types.ts`**

```typescript
export type PipelineStage =
  | "todo"
  | "brainstorm"
  | "design"
  | "plan"
  | "dev"
  | "review"
  | "fix"
  | "blocked"
  | "done";

export type AgentRole =
  | "developer"
  | "reviewer"
  | "fixer"
  | "verifier"
  | "brainstormer"
  | "designer"
  | "planner";

export type AgentSignalType =
  | "BRAINSTORM_COMPLETE"
  | "DESIGN_COMPLETE"
  | "PLAN_COMPLETE"
  | "DEV_COMPLETE"
  | "REVIEW_COMPLETE"
  | "FIX_COMPLETE"
  | "VERIFY_COMPLETE"
  | "BLOCKED"
  | "FAILED";

export interface AgentSignal {
  type: AgentSignalType;
  outcome?: "approved" | "needs_changes" | "pass" | "fail";
  summary: string;
  detailsUrl?: string;
}

export interface IssueRef {
  number: number;
  title: string;
  labels: string[];
  createdAt: string;
  htmlUrl: string;
}
```

- [ ] **Step 2: Verify the file compiles (TypeScript will cascade errors to other files — that is expected)**

```bash
cd /Users/rolex/Dev/workspace/ai/potts
npx tsc --noEmit 2>&1 | head -40
```

Expected: many errors referencing `review_1`, `fix_1`, `self_fix_N`, `FIX_REVIEW_COMPLETE`, `reviewLayers`. These are all fixed in subsequent tasks.

- [ ] **Step 3: Commit**

```bash
git add src/types.ts
git commit -m "refactor(types): flatten PipelineStage, rename FIX_REVIEW_COMPLETE"
```

---

## Task 2: Rewrite state-machine

**Files:**
- Modify: `src/pipeline/state-machine.ts`
- Modify: `tests/state-machine.test.ts`

- [ ] **Step 1: Write the new failing tests in `tests/state-machine.test.ts`**

Replace the entire file:

```typescript
import { describe, expect, it } from "vitest";
import { roleForStage, transition } from "../src/pipeline/state-machine.js";

describe("roleForStage", () => {
  it("maps all stages to correct roles", () => {
    expect(roleForStage("brainstorm")).toBe("brainstormer");
    expect(roleForStage("design")).toBe("designer");
    expect(roleForStage("plan")).toBe("planner");
    expect(roleForStage("dev")).toBe("developer");
    expect(roleForStage("review")).toBe("reviewer");
    expect(roleForStage("fix")).toBe("fixer");
    expect(roleForStage("blocked")).toBeNull();
    expect(roleForStage("done")).toBeNull();
    expect(roleForStage("todo")).toBeNull();
  });
});

describe("transition — pre-dev stages", () => {
  it("brainstorm → design → plan → dev", () => {
    expect(transition("brainstorm", { type: "BRAINSTORM_COMPLETE", summary: "done" }, 0, 0, 3).nextStage).toBe("design");
    expect(transition("design",     { type: "DESIGN_COMPLETE",     summary: "done" }, 0, 0, 3).nextStage).toBe("plan");
    expect(transition("plan",       { type: "PLAN_COMPLETE",       summary: "done" }, 0, 0, 3).nextStage).toBe("dev");
  });
});

describe("transition — dev → review", () => {
  it("dev always transitions to review", () => {
    expect(transition("dev", { type: "DEV_COMPLETE", summary: "done" }, 0, 0, 3).nextStage).toBe("review");
    expect(transition("dev", { type: "DEV_COMPLETE", summary: "done" }, 0, 1, 3).nextStage).toBe("review");
  });
});

describe("transition — fix → review", () => {
  it("fix always returns to review", () => {
    expect(transition("fix", { type: "FIX_COMPLETE", summary: "fixed" }, 2, 0, 3).nextStage).toBe("review");
  });
});

describe("transition — review approved", () => {
  it("approved always goes to done regardless of loop counts", () => {
    expect(
      transition("review", { type: "REVIEW_COMPLETE", outcome: "approved", summary: "ok" }, 0, 0, 3).nextStage
    ).toBe("done");
    expect(
      transition("review", { type: "REVIEW_COMPLETE", outcome: "approved", summary: "ok" }, 5, 1, 3).nextStage
    ).toBe("done");
  });
});

describe("transition — review needs_changes, fix loop", () => {
  it("routes to fix when fixLoopCount < max", () => {
    expect(
      transition("review", { type: "REVIEW_COMPLETE", outcome: "needs_changes", summary: "fix it" }, 0, 0, 3).nextStage
    ).toBe("fix");
    expect(
      transition("review", { type: "REVIEW_COMPLETE", outcome: "needs_changes", summary: "fix it" }, 2, 0, 3).nextStage
    ).toBe("fix");
  });

  it("routes to dev (retry) when fixLoopCount >= max and devRetryCount < 1", () => {
    expect(
      transition("review", { type: "REVIEW_COMPLETE", outcome: "needs_changes", summary: "fix it" }, 3, 0, 3).nextStage
    ).toBe("dev");
  });

  it("routes to blocked when fixLoopCount >= max and devRetryCount >= 1", () => {
    expect(
      transition("review", { type: "REVIEW_COMPLETE", outcome: "needs_changes", summary: "fix it" }, 3, 1, 3).nextStage
    ).toBe("blocked");
  });

  it("respects custom maxReviewFixLoops", () => {
    // maxReviewFixLoops = 1: only 1 fix allowed, then dev retry
    expect(
      transition("review", { type: "REVIEW_COMPLETE", outcome: "needs_changes", summary: "fix" }, 0, 0, 1).nextStage
    ).toBe("fix");
    expect(
      transition("review", { type: "REVIEW_COMPLETE", outcome: "needs_changes", summary: "fix" }, 1, 0, 1).nextStage
    ).toBe("dev");
  });
});

describe("transition — BLOCKED and FAILED", () => {
  it("always routes to blocked regardless of stage", () => {
    expect(transition("dev",    { type: "BLOCKED", summary: "missing" }, 0, 0, 3).nextStage).toBe("blocked");
    expect(transition("review", { type: "FAILED",  summary: "crash"   }, 0, 0, 3).nextStage).toBe("blocked");
    expect(transition("fix",    { type: "BLOCKED", summary: "stuck"   }, 2, 1, 3).nextStage).toBe("blocked");
  });
});

describe("transition — summaryStatus", () => {
  it("returns completed only for done transitions", () => {
    expect(
      transition("review", { type: "REVIEW_COMPLETE", outcome: "approved", summary: "ok" }, 0, 0, 3).summaryStatus
    ).toBe("completed");
  });

  it("returns blocked for blocked transitions", () => {
    expect(
      transition("review", { type: "REVIEW_COMPLETE", outcome: "needs_changes", summary: "fix" }, 3, 1, 3).summaryStatus
    ).toBe("blocked");
    expect(
      transition("dev", { type: "BLOCKED", summary: "stuck" }, 0, 0, 3).summaryStatus
    ).toBe("blocked");
  });

  it("returns progress for all other transitions", () => {
    expect(
      transition("dev", { type: "DEV_COMPLETE", summary: "done" }, 0, 0, 3).summaryStatus
    ).toBe("progress");
  });
});
```

- [ ] **Step 2: Run tests to confirm they fail**

```bash
npx vitest run tests/state-machine.test.ts 2>&1 | tail -20
```

Expected: compile errors or test failures referencing missing exports `reviewLevel`, `fixLevel`, `selfFixLevel`.

- [ ] **Step 3: Replace `src/pipeline/state-machine.ts`**

```typescript
import type { AgentRole, AgentSignal, PipelineStage } from "../types.js";

export interface StageAction {
  nextStage: PipelineStage;
  nextRole: AgentRole | null;
  summaryStatus: "progress" | "blocked" | "completed";
}

const MAX_DEV_RETRIES = 1;

export function roleForStage(stage: PipelineStage): AgentRole | null {
  switch (stage) {
    case "brainstorm": return "brainstormer";
    case "design":     return "designer";
    case "plan":       return "planner";
    case "dev":        return "developer";
    case "review":     return "reviewer";
    case "fix":        return "fixer";
    default:           return null;
  }
}

export function transition(
  stage: PipelineStage,
  signal: AgentSignal,
  fixLoopCount: number,
  devRetryCount: number,
  maxReviewFixLoops: number
): StageAction {
  if (signal.type === "BLOCKED" || signal.type === "FAILED") {
    return { nextStage: "blocked", nextRole: null, summaryStatus: "blocked" };
  }

  switch (stage) {
    case "brainstorm": return { nextStage: "design",  nextRole: "designer",   summaryStatus: "progress" };
    case "design":     return { nextStage: "plan",    nextRole: "planner",    summaryStatus: "progress" };
    case "plan":       return { nextStage: "dev",     nextRole: "developer",  summaryStatus: "progress" };
    case "dev":        return { nextStage: "review",  nextRole: "reviewer",   summaryStatus: "progress" };
    case "fix":        return { nextStage: "review",  nextRole: "reviewer",   summaryStatus: "progress" };

    case "review": {
      if (signal.outcome === "approved") {
        return { nextStage: "done", nextRole: null, summaryStatus: "completed" };
      }
      if (signal.outcome === "needs_changes") {
        if (fixLoopCount < maxReviewFixLoops) {
          return { nextStage: "fix",     nextRole: "fixer",     summaryStatus: "progress" };
        }
        if (devRetryCount < MAX_DEV_RETRIES) {
          return { nextStage: "dev",     nextRole: "developer", summaryStatus: "progress" };
        }
        return { nextStage: "blocked", nextRole: null,         summaryStatus: "blocked" };
      }
      throw new Error(`review received unexpected outcome: ${signal.outcome ?? "(none)"}`);
    }

    default:
      throw new Error(`unsupported transition from ${stage}`);
  }
}
```

- [ ] **Step 4: Run tests to confirm they pass**

```bash
npx vitest run tests/state-machine.test.ts 2>&1 | tail -20
```

Expected: all tests pass.

- [ ] **Step 5: Commit**

```bash
git add src/pipeline/state-machine.ts tests/state-machine.test.ts
git commit -m "refactor(state-machine): flatten stages, new transition() signature"
```

---

## Task 3: Update labels and comments

**Files:**
- Modify: `src/github/labels.ts`
- Modify: `src/github/comments.ts`
- Modify: `tests/comments.test.ts`

- [ ] **Step 1: Write the new tests in `tests/comments.test.ts`**

Replace the entire file:

```typescript
import { describe, expect, it } from "vitest";
import { buildStageSummary, findAllReviewSummaries, findLatestReviewSummary } from "../src/github/comments.js";

describe("buildStageSummary", () => {
  it("renders a concise issue comment", () => {
    const summary = buildStageSummary("reviewer", "review", {
      type: "REVIEW_COMPLETE",
      outcome: "needs_changes",
      summary: "2 blockers found"
    });

    expect(summary).toContain("Status update: review");
    expect(summary).toContain("Outcome: needs_changes");
  });
});

describe("findLatestReviewSummary", () => {
  it("returns null for empty comment list", () => {
    expect(findLatestReviewSummary([])).toBeNull();
  });

  it("returns null when no comment has REVIEW_COMPLETE signal", () => {
    const comments = ["Status update: review\nRole: reviewer\nSignal: BLOCKED\nSummary: missing context"];
    expect(findLatestReviewSummary(comments)).toBeNull();
  });

  it("returns null when comment has REVIEW_COMPLETE but no review stage header", () => {
    const comments = ["Some other comment\nSignal: REVIEW_COMPLETE\nSummary: looks good"];
    expect(findLatestReviewSummary(comments)).toBeNull();
  });

  it("returns the matching review comment", () => {
    const comment = "Status update: review\nRole: reviewer\nSignal: REVIEW_COMPLETE\nOutcome: needs_changes\nSummary: fix the types";
    expect(findLatestReviewSummary([comment])).toBe(comment);
  });

  it("returns the latest review comment when multiple exist", () => {
    const r1 = "Status update: review\nRole: reviewer\nSignal: REVIEW_COMPLETE\nOutcome: approved\nSummary: ok";
    const r2 = "Status update: review\nRole: reviewer\nSignal: REVIEW_COMPLETE\nOutcome: needs_changes\nSummary: fix the return type";
    expect(findLatestReviewSummary([r1, r2])).toBe(r2);
  });

  it("handles old-style review_N comments for backward compat", () => {
    const old = "Status update: review_1\nRole: reviewer\nSignal: REVIEW_COMPLETE\nSummary: ok";
    expect(findLatestReviewSummary([old])).toBe(old);
  });
});

describe("findAllReviewSummaries", () => {
  it("returns empty array when no review comments exist", () => {
    expect(findAllReviewSummaries([])).toEqual([]);
    const nonReview = ["Status update: dev\nSignal: DEV_COMPLETE\nSummary: done"];
    expect(findAllReviewSummaries(nonReview)).toEqual([]);
  });

  it("returns all REVIEW_COMPLETE comments in order", () => {
    const r1 = "Status update: review\nSignal: REVIEW_COMPLETE\nOutcome: needs_changes\nSummary: fix A";
    const fix = "Status update: fix\nSignal: FIX_COMPLETE\nSummary: addressed";
    const r2 = "Status update: review\nSignal: REVIEW_COMPLETE\nOutcome: needs_changes\nSummary: fix B";
    expect(findAllReviewSummaries([r1, fix, r2])).toEqual([r1, r2]);
  });

  it("handles old-style review_N comments for backward compat", () => {
    const old = "Status update: review_1\nSignal: REVIEW_COMPLETE\nSummary: first pass";
    expect(findAllReviewSummaries([old])).toEqual([old]);
  });
});
```

- [ ] **Step 2: Run tests to confirm they fail**

```bash
npx vitest run tests/comments.test.ts 2>&1 | tail -20
```

Expected: failures — `findAllReviewSummaries` does not exist, and stage refs use old names.

- [ ] **Step 3: Update `src/github/labels.ts`**

Replace the `STAGE_ALIASES` map and add new entries:

```typescript
import type { PipelineStage } from "../types.js";

export const PIPELINE_PREFIX = "pipeline:";
export const PRIORITY_PREFIX = "priority:";

/**
 * Backward-compat alias map for old stage names stored in GitHub labels.
 * Keys are old names; values are the canonical new names.
 */
const STAGE_ALIASES: Record<string, PipelineStage> = {
  // Pre-flatten legacy names
  in_dev:        "dev",
  verifying:     "blocked",   // verify stage removed — route stuck issues to blocked
  fixing_1:      "fix",
  fixing_2:      "fix",
  fixing_3:      "fix",
  self_fixing_1: "dev",
  self_fixing_2: "dev",
  self_fixing_3: "dev",
  // Post-rename numbered suffixes
  review_1:      "review",
  review_2:      "review",
  review_3:      "review",
  fix_1:         "fix",
  fix_2:         "fix",
  fix_3:         "fix",
  self_fix_1:    "dev",
  self_fix_2:    "dev",
  self_fix_3:    "dev",
};

export function pipelineLabel(stage: PipelineStage): string {
  return `${PIPELINE_PREFIX}${stage}`;
}

export function isPipelineLabel(label: string): boolean {
  return label.startsWith(PIPELINE_PREFIX);
}

export function readPipelineStage(labels: string[]): PipelineStage | null {
  const stageLabel = labels.find(isPipelineLabel);
  if (!stageLabel) {
    return null;
  }

  const raw = stageLabel.slice(PIPELINE_PREFIX.length);
  return (STAGE_ALIASES[raw] ?? raw) as PipelineStage;
}

export function readPriorityRank(labels: string[]): number {
  if (labels.includes(`${PRIORITY_PREFIX}high`))   return 3;
  if (labels.includes(`${PRIORITY_PREFIX}medium`)) return 2;
  if (labels.includes(`${PRIORITY_PREFIX}low`))    return 1;
  return 0;
}
```

- [ ] **Step 4: Update `src/github/comments.ts`**

Replace the file:

```typescript
import type { Octokit } from "@octokit/rest";
import type { AppConfig } from "../config.js";
import type { AgentRole, AgentSignal, IssueRef, PipelineStage } from "../types.js";

export function buildStageSummary(role: AgentRole, stage: PipelineStage, signal: AgentSignal): string {
  return [
    `Status update: ${stage}`,
    "",
    `Role: ${role}`,
    `Signal: ${signal.type}`,
    `Summary: ${signal.summary}`,
    signal.outcome ? `Outcome: ${signal.outcome}` : null,
    signal.detailsUrl ? `Details: ${signal.detailsUrl}` : null
  ]
    .filter(Boolean)
    .join("\n");
}

export async function addIssueComment(
  client: Octokit,
  config: AppConfig,
  issue: IssueRef,
  body: string
): Promise<void> {
  await client.issues.createComment({
    owner: config.githubOwner,
    repo: config.githubRepo,
    issue_number: issue.number,
    body
  });
}

export async function listIssueComments(
  client: Octokit,
  config: AppConfig,
  issue: IssueRef
): Promise<string[]> {
  const response = await client.issues.listComments({
    owner: config.githubOwner,
    repo: config.githubRepo,
    issue_number: issue.number,
    per_page: 100
  });

  return response.data.map((comment) => comment.body ?? "").filter(Boolean);
}

function isReviewComment(body: string): boolean {
  return /Status update: review/.test(body) && body.includes("Signal: REVIEW_COMPLETE");
}

export function findLatestReviewSummary(comments: string[]): string | null {
  for (const body of [...comments].reverse()) {
    if (isReviewComment(body)) return body;
  }
  return null;
}

export function findAllReviewSummaries(comments: string[]): string[] {
  return comments.filter(isReviewComment);
}

export function buildRetrySummary(
  role: AgentRole,
  stage: PipelineStage,
  attempt: number,
  maxRetries: number,
  errorSummary: string
): string {
  return [
    `Status update: ${stage}`,
    "",
    `Role: ${role}`,
    "Signal: RETRYING",
    `Summary: Attempt ${attempt} of ${maxRetries} failed. ${errorSummary}`,
    "Coordinator will retry this stage automatically."
  ].join("\n");
}

export function buildBlockedFailureSummary(
  role: AgentRole,
  stage: PipelineStage,
  attempt: number,
  maxRetries: number,
  errorSummary: string
): string {
  return [
    `Status update: blocked`,
    "",
    `Role: ${role}`,
    "Signal: BLOCKED",
    `Summary: Stage ${stage} failed after ${attempt} of ${maxRetries} attempts. ${errorSummary}`,
    "Manual intervention required."
  ].join("\n");
}
```

> **Note:** Check that `buildBlockedFailureSummary` already exists in the original file before replacing — if it does, the above version replaces it.

- [ ] **Step 5: Run tests to confirm they pass**

```bash
npx vitest run tests/comments.test.ts 2>&1 | tail -20
```

Expected: all tests pass.

- [ ] **Step 6: Update `tests/labels.test.ts`**

Replace the entire file:

```typescript
import { describe, expect, it } from "vitest";
import { pipelineLabel, readPipelineStage, readPriorityRank } from "../src/github/labels.js";

describe("pipeline labels", () => {
  it("builds and reads pipeline labels", () => {
    expect(pipelineLabel("review")).toBe("pipeline:review");
    expect(readPipelineStage(["priority:high", "pipeline:fix"])).toBe("fix");
  });

  it("normalizes old numbered stage names to flat names", () => {
    expect(readPipelineStage(["pipeline:review_1"])).toBe("review");
    expect(readPipelineStage(["pipeline:review_2"])).toBe("review");
    expect(readPipelineStage(["pipeline:review_3"])).toBe("review");
    expect(readPipelineStage(["pipeline:fix_1"])).toBe("fix");
    expect(readPipelineStage(["pipeline:fix_2"])).toBe("fix");
    expect(readPipelineStage(["pipeline:fix_3"])).toBe("fix");
  });

  it("normalizes old legacy stage names", () => {
    expect(readPipelineStage(["pipeline:fixing_1"])).toBe("fix");
    expect(readPipelineStage(["pipeline:fixing_2"])).toBe("fix");
    expect(readPipelineStage(["pipeline:fixing_3"])).toBe("fix");
    expect(readPipelineStage(["pipeline:self_fixing_1"])).toBe("dev");
    expect(readPipelineStage(["pipeline:self_fixing_2"])).toBe("dev");
    expect(readPipelineStage(["pipeline:self_fixing_3"])).toBe("dev");
    expect(readPipelineStage(["pipeline:self_fix_1"])).toBe("dev");
    expect(readPipelineStage(["pipeline:self_fix_2"])).toBe("dev");
    expect(readPipelineStage(["pipeline:in_dev"])).toBe("dev");
    expect(readPipelineStage(["pipeline:verifying"])).toBe("blocked");
  });

  it("reads priority rank", () => {
    expect(readPriorityRank(["priority:medium"])).toBe(2);
    expect(readPriorityRank([])).toBe(0);
  });
});
```

- [ ] **Step 7: Run labels tests to confirm they pass**

```bash
npx vitest run tests/labels.test.ts 2>&1 | tail -20
```

Expected: all tests pass.

- [ ] **Step 8: Commit**

```bash
git add src/github/labels.ts src/github/comments.ts tests/comments.test.ts tests/labels.test.ts
git commit -m "refactor(labels,comments): update stage aliases, add findAllReviewSummaries"
```

---

## Task 4: Add completedDevRetries to TaskStore

**Files:**
- Modify: `src/storage/task-store.ts`
- Modify: `tests/task-store.test.ts`

- [ ] **Step 1: Add new tests at the end of `tests/task-store.test.ts`**

First, update the existing stage references in the file — replace all occurrences of `"fix_1"` with `"fix"` and `"fix_2"` with `"fix"`. Then add the new tests at the end of the `describe("TaskStore")` block, before the closing `});`:

```typescript
  it("completedDevRetries returns 0 when dev has never succeeded", () => {
    const store = new TaskStore(":memory:");
    expect(store.completedDevRetries(99)).toBe(0);
  });

  it("completedDevRetries returns 0 after first dev success (initial run is not a retry)", () => {
    const store = new TaskStore(":memory:");
    const t = store.createRunningTask(1, "dev", "developer", 1);
    store.markSucceeded(t.id, { type: "DEV_COMPLETE", summary: "done" });
    expect(store.completedDevRetries(1)).toBe(0);
  });

  it("completedDevRetries returns 1 after two dev successes", () => {
    const store = new TaskStore(":memory:");
    const t1 = store.createRunningTask(1, "dev", "developer", 1);
    store.markSucceeded(t1.id, { type: "DEV_COMPLETE", summary: "first run" });
    const t2 = store.createRunningTask(1, "dev", "developer", 1);
    store.markSucceeded(t2.id, { type: "DEV_COMPLETE", summary: "retry run" });
    expect(store.completedDevRetries(1)).toBe(1);
  });

  it("completedDevRetries does not count failed dev tasks", () => {
    const store = new TaskStore(":memory:");
    const t1 = store.createRunningTask(1, "dev", "developer", 1);
    store.markSucceeded(t1.id, { type: "DEV_COMPLETE", summary: "first" });
    const t2 = store.createRunningTask(1, "dev", "developer", 2);
    store.markFailed(t2.id, "crash");
    // Still only 1 succeed, so 0 retries
    expect(store.completedDevRetries(1)).toBe(0);
  });

  it("completedDevRetries is scoped to issue number", () => {
    const store = new TaskStore(":memory:");
    const t1 = store.createRunningTask(1, "dev", "developer", 1);
    store.markSucceeded(t1.id, { type: "DEV_COMPLETE", summary: "issue 1 first" });
    const t2 = store.createRunningTask(1, "dev", "developer", 1);
    store.markSucceeded(t2.id, { type: "DEV_COMPLETE", summary: "issue 1 retry" });
    const t3 = store.createRunningTask(2, "dev", "developer", 1);
    store.markSucceeded(t3.id, { type: "DEV_COMPLETE", summary: "issue 2 first" });
    expect(store.completedDevRetries(1)).toBe(1);
    expect(store.completedDevRetries(2)).toBe(0);
  });
```

Also update the existing `completedFixLoops` tests — replace `"fix_1"` with `"fix"` and `"fix_2"` with `"fix"` throughout the file. The test for `completedFixLoops` with separate stage counting will need adjustment since there's only one fix stage now (remove the `fix_2` assertion or update it to use a different stage like `"review"`).

Specifically, find:
```typescript
    // One succeeded fix_2 run (different stage, should NOT count)
    const t4 = store.createRunningTask(1, "fix_2", "fixer", 1);
    store.markSucceeded(t4.id, { type: "FIX_REVIEW_COMPLETE", summary: "fixed" });

    expect(store.completedFixLoops(1, "fix_1")).toBe(2);
```

Replace with:
```typescript
    // One succeeded dev run (different stage, should NOT count)
    const t4 = store.createRunningTask(1, "dev", "developer", 1);
    store.markSucceeded(t4.id, { type: "DEV_COMPLETE", summary: "done" });

    expect(store.completedFixLoops(1, "fix")).toBe(2);
```

Also update the signal type in the fix task successes from `FIX_REVIEW_COMPLETE` to `FIX_COMPLETE`:
```typescript
    store.markSucceeded(t1.id, { type: "FIX_COMPLETE", summary: "fixed" });
    store.markSucceeded(t2.id, { type: "FIX_COMPLETE", summary: "fixed again" });
```

And the `nextAttempt` test — replace `"fix_1"` with `"fix"` and `FIX_REVIEW_COMPLETE` with `FIX_COMPLETE`:
```typescript
  it("increments retry attempts after failures and resets after success", () => {
    const root = mkdtempSync(join(tmpdir(), "potts-task-store-"));
    const store = new TaskStore(join(root, "coordinator.sqlite"));

    const firstAttempt = store.nextAttempt(1, "fix", "fixer");
    expect(firstAttempt).toBe(1);

    const firstTask = store.createRunningTask(1, "fix", "fixer", firstAttempt);
    store.markFailed(firstTask.id, "timeout");
    expect(store.nextAttempt(1, "fix", "fixer")).toBe(2);

    const secondTask = store.createRunningTask(1, "fix", "fixer", 2);
    store.markSucceeded(secondTask.id, { type: "FIX_COMPLETE", summary: "fixed" });
    expect(store.nextAttempt(1, "fix", "fixer")).toBe(1);
  });
```

Also update the `completedFixLoops` "returns 0" test:
```typescript
  it("completedFixLoops returns 0 when no tasks exist", () => {
    const store = new TaskStore(":memory:");
    expect(store.completedFixLoops(1, "fix")).toBe(0);
  });
```

- [ ] **Step 2: Run tests to confirm they fail**

```bash
npx vitest run tests/task-store.test.ts 2>&1 | tail -20
```

Expected: `completedDevRetries is not a function` error.

- [ ] **Step 3: Add `completedDevRetries` to `src/storage/task-store.ts`**

Add after the `completedFixLoops` method (find the closing brace of `completedFixLoops`):

```typescript
  completedDevRetries(issueNumber: number): number {
    const row = this.db
      .prepare(
        `
          SELECT COUNT(*) as count
          FROM tasks
          WHERE issue_number = ? AND stage = 'dev' AND status = 'succeeded'
        `
      )
      .get(issueNumber) as { count: number };
    // First dev run is the initial run, not a retry. Retries start from the second success.
    return Math.max(0, row.count - 1);
  }
```

- [ ] **Step 4: Run tests to confirm they pass**

```bash
npx vitest run tests/task-store.test.ts 2>&1 | tail -20
```

Expected: all tests pass.

- [ ] **Step 5: Commit**

```bash
git add src/storage/task-store.ts tests/task-store.test.ts
git commit -m "feat(task-store): add completedDevRetries(); update stage refs to flat names"
```

---

## Task 5: Simplify config

**Files:**
- Modify: `src/config.ts`
- Modify: `tests/config.test.ts`

- [ ] **Step 1: Write the new config tests**

Replace the entire `tests/config.test.ts` with:

```typescript
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { describe, expect, it, afterEach } from "vitest";
import { loadConfig, BACKENDS } from "../src/config.js";

describe("loadConfig", () => {
  let tmpDir: string;

  afterEach(() => {
    if (tmpDir) rmSync(tmpDir, { recursive: true });
    delete process.env.GITHUB_TOKEN;
  });

  it("loads defaults from minimal TOML", () => {
    tmpDir = mkdtempSync(join(tmpdir(), "potts-test-"));
    writeFileSync(join(tmpDir, "potts.toml"), `
[github]
owner = "owner"
repo  = "repo"

[coordinator]
workspace = "/tmp/ws"

[agent]
backend = "codex"
`);
    process.env.GITHUB_TOKEN = "token";
    const config = loadConfig(join(tmpDir, "potts.toml"));

    expect(config.githubToken).toBe("token");
    expect(config.baseBranch).toBe("main");
    expect(config.gitRemote).toBe("origin");
    expect(config.pollIntervalMs).toBe(5000);
    expect(config.agentTimeoutMs).toBe(0);
    expect(config.agentIdleTimeoutMs).toBe(300000);
    expect(config.agentMaxRetries).toBe(3);
    expect(config.maxReviewFixLoops).toBe(3);
    expect(config.reviewCommand).toContain("codex");
    expect(config.fixCommand).toContain("codex");
  });

  it("per-stage model override applies to review and fix commands", () => {
    tmpDir = mkdtempSync(join(tmpdir(), "potts-test-"));
    writeFileSync(join(tmpDir, "potts.toml"), `
[github]
owner = "o"
repo  = "r"

[coordinator]
workspace = "/tmp/ws"
max_review_fix_loops = 2

[agent]
backend = "opencode"
model = "base/model"

[agent.review]
model = "premium/model"
`);
    process.env.GITHUB_TOKEN = "token";
    const config = loadConfig(join(tmpDir, "potts.toml"));

    expect(config.maxReviewFixLoops).toBe(2);
    expect(config.reviewCommand).toContain("premium/model");
    expect(config.fixCommand).toContain("base/model");
  });

  it("maxReviewFixLoops minimum is 1", () => {
    tmpDir = mkdtempSync(join(tmpdir(), "potts-test-"));
    writeFileSync(join(tmpDir, "potts.toml"), `
[github]
owner = "o"
repo  = "r"

[coordinator]
workspace = "/tmp/ws"
max_review_fix_loops = 0

[agent]
backend = "codex"
`);
    process.env.GITHUB_TOKEN = "token";
    const config = loadConfig(join(tmpDir, "potts.toml"));

    expect(config.maxReviewFixLoops).toBe(1);
  });
});

describe("BACKENDS", () => {
  it("exports all three backends", () => {
    expect(Object.keys(BACKENDS).sort()).toEqual(["claude", "codex", "opencode"]);
  });

  it("codex ignores model", () => {
    const cmd = BACKENDS.codex("anything");
    expect(cmd).toContain("codex exec");
    expect(cmd).toContain("$AGENT_PROMPT");
    expect(cmd).not.toContain("anything");
  });

  it("opencode includes model when provided", () => {
    const cmd = BACKENDS.opencode("claude-sonnet-4-6");
    expect(cmd).toContain("opencode run");
    expect(cmd).toContain("claude-sonnet-4-6");
    expect(cmd).toContain("$AGENT_PROMPT");
  });

  it("opencode omits --model when not provided", () => {
    const cmd = BACKENDS.opencode();
    expect(cmd).toContain("opencode run");
    expect(cmd).not.toContain("--model");
    expect(cmd).toContain("$AGENT_PROMPT");
  });

  it("claude includes model when provided", () => {
    const cmd = BACKENDS.claude("claude-opus-4-7");
    expect(cmd).toContain("claude");
    expect(cmd).toContain("--dangerously-skip-permissions");
    expect(cmd).toContain("claude-opus-4-7");
    expect(cmd).toContain("$AGENT_PROMPT");
  });

  it("claude omits --model when not provided", () => {
    const cmd = BACKENDS.claude();
    expect(cmd).toContain("claude");
    expect(cmd).toContain("--dangerously-skip-permissions");
    expect(cmd).not.toContain("--model");
    expect(cmd).toContain("$AGENT_PROMPT");
  });
});
```

- [ ] **Step 2: Run tests to confirm they fail**

```bash
npx vitest run tests/config.test.ts 2>&1 | tail -20
```

Expected: `reviewCommand` is not a property error (still using `reviewCommands` tuple).

- [ ] **Step 3: Update `src/config.ts`**

In the `TomlConfig` interface, update the `coordinator` section (remove `review_layers`) and the `agent` section (rename role keys). Find and replace the coordinator section:

```typescript
  coordinator?: {
    workspace: string;
    db_path?: string;
    poll_interval_ms?: number;
    agent_timeout_ms?: number;
    agent_idle_timeout_ms?: number;
    max_retries?: number;
    max_review_fix_loops?: number;
  };
  agent?: AgentRoleConfig & {
    dev?: AgentRoleConfig;
    review?: AgentRoleConfig;
    fix?: AgentRoleConfig;
  };
```

Do the same for the inner `projects` array entry — find the `coordinator` and `agent` sections nested inside `projects` and make the same changes.

Update the `AppConfig` interface — find the block containing `reviewLayers`, `reviewCommands`, `fixCommands`, `verifyCommand` and replace with:

```typescript
  maxReviewFixLoops: number;
  devCommand: string;
  reviewCommand: string;
  fixCommand: string;
```

(Remove `reviewLayers: number`, `reviewCommands: [string, string, string]`, `fixCommands: [string, string, string]`, `verifyCommand: string`.)

Update `buildAppConfig` — find the return statement and change the relevant fields:

```typescript
    maxReviewFixLoops: Math.max(1, coordinator.max_review_fix_loops ?? 3),
    devCommand: buildCommand(g.dev ?? {}, g),
    reviewCommand: buildCommand(g.review ?? {}, g),
    fixCommand: buildCommand(g.fix ?? {}, g),
```

(Remove the `reviewLayers`, `reviewCommands` array, `fixCommands` array, and `verifyCommand` lines.)

Update `loadAllProjects` — find the `for (const roleKey of [...])` loop and replace with:

```typescript
      for (const roleKey of ['dev', 'review', 'fix']) {
```

- [ ] **Step 4: Run tests to confirm they pass**

```bash
npx vitest run tests/config.test.ts 2>&1 | tail -20
```

Expected: all tests pass.

- [ ] **Step 5: Commit**

```bash
git add src/config.ts tests/config.test.ts
git commit -m "refactor(config): remove reviewLayers, flatten agent command config"
```

---

## Task 6: Simplify agent-runner and prompts

**Files:**
- Modify: `src/runner/agent-runner.ts`
- Modify: `src/runner/prompts.ts`
- Modify: `tests/prompts.test.ts`

- [ ] **Step 1: Write the new prompts tests**

Replace `tests/prompts.test.ts` with:

```typescript
import { describe, expect, it } from "vitest";
import { buildPrompt } from "../src/runner/prompts.js";

describe("buildPrompt", () => {
  it("builds a review prompt", () => {
    const prompt = buildPrompt("reviewer", "review", {
      number: 7,
      title: "Add coordinator",
      labels: ["pipeline:review"],
      createdAt: "2026-04-23T08:00:00Z",
      htmlUrl: "https://example.test/issues/7"
    });

    expect(prompt).toContain("Perform a concise code review");
    expect(prompt).toContain("REVIEW_COMPLETE");
    expect(prompt).toContain("Do not ask clarifying questions");
    expect(prompt).toContain('"type":"BLOCKED"');
  });

  it("builds a dev prompt", () => {
    const prompt = buildPrompt("developer", "dev", {
      number: 1,
      title: "Add hello endpoint",
      labels: ["pipeline:dev"],
      createdAt: "2026-04-23T08:00:00Z",
      htmlUrl: "https://example.test/issues/1"
    });

    expect(prompt).toContain("An empty or greenfield repository is not, by itself, a blocker.");
    expect(prompt).toContain("bootstrap the minimum project structure needed");
    expect(prompt).toContain("DEV_COMPLETE");
  });

  it("builds a fix prompt with injected review context", () => {
    const prompt = buildPrompt(
      "fixer",
      "fix",
      {
        number: 1,
        title: "Add hello endpoint",
        labels: ["pipeline:fix"],
        createdAt: "2026-04-23T08:00:00Z",
        htmlUrl: "https://example.test/issues/1"
      },
      "Latest review summary:\nStatus update: review"
    );

    expect(prompt).toContain("Latest review summary:");
    expect(prompt).toContain("Prefer using the provided review summary");
    expect(prompt).toContain("FIX_COMPLETE");
  });

  it("builds a verify prompt", () => {
    const prompt = buildPrompt("verifier", "dev", {
      number: 3,
      title: "Document local development startup",
      labels: ["pipeline:dev"],
      createdAt: "2026-04-24T02:00:00Z",
      htmlUrl: "https://example.test/issues/3"
    });

    // verifier role falls through to the default verification policy
    expect(prompt).toContain("Verification policy:");
    expect(prompt).toContain("PASS only when tests/verification commands pass");
    expect(prompt).toContain('"type":"VERIFY_COMPLETE"');
  });
});
```

- [ ] **Step 2: Run tests to confirm they fail**

```bash
npx vitest run tests/prompts.test.ts 2>&1 | tail -20
```

Expected: `FIX_REVIEW_COMPLETE` assertion fails (still in source), `self_fix_1` type error.

- [ ] **Step 3: Update `src/runner/prompts.ts`**

Replace the file contents:

```typescript
import type { AgentRole, IssueRef, PipelineStage } from "../types.js";

export function buildPrompt(
  role: AgentRole,
  stage: PipelineStage,
  issue: IssueRef,
  extraContext?: string
): string {
  const common = [
    "You are a non-interactive pipeline worker running under a local coordinator.",
    `Work on GitHub issue #${issue.number}: ${issue.title}.`,
    `Current pipeline stage: ${stage}.`,
    `Issue URL: ${issue.htmlUrl}.`,
    "Do not modify pipeline labels directly.",
    "Do not ask clarifying questions.",
    "Do not keep exploring once you know you are blocked.",
    "If you cannot safely continue because context is missing or the repo is not ready, emit a BLOCKED signal instead of asking a question.",
    "Your final response must contain exactly one structured signal block and no extra prose after it.",
    extraContext ?? null
  ].filter(Boolean);

  if (role === "brainstormer") {
    return [
      ...common,
      "Produce a brainstorm document covering problem space, possible approaches, and open questions.",
      "Write your output to docs/brainstorm.md and commit the file.",
      'If blocked, use: ```signal\n{"type":"BLOCKED","summary":"..."}\n```',
      'Otherwise use: ```signal\n{"type":"BRAINSTORM_COMPLETE","summary":"..."}\n```'
    ].join("\n");
  }

  if (role === "designer") {
    return [
      ...common,
      "Produce a design document defining architecture, key interfaces, and data flow.",
      "Write your output to docs/design.md and commit the file.",
      'If blocked, use: ```signal\n{"type":"BLOCKED","summary":"..."}\n```',
      'Otherwise use: ```signal\n{"type":"DESIGN_COMPLETE","summary":"..."}\n```'
    ].join("\n");
  }

  if (role === "planner") {
    return [
      ...common,
      "Produce a step-by-step implementation plan with file-level tasks.",
      "Write your output to docs/plan.md and commit the file.",
      'If blocked, use: ```signal\n{"type":"BLOCKED","summary":"..."}\n```',
      'Otherwise use: ```signal\n{"type":"PLAN_COMPLETE","summary":"..."}\n```'
    ].join("\n");
  }

  if (role === "developer") {
    return [
      ...common,
      "First inspect the repository with the minimum commands needed to decide whether implementation can start.",
      "An empty or greenfield repository is not, by itself, a blocker.",
      "If this appears to be the first issue in a new repository, bootstrap the minimum project structure needed to implement the issue and continue.",
      "Only emit BLOCKED when key requirements are missing or the issue depends on existing project context that is absent.",
      "When continuing, follow the spirit of superpowers:brainstorming, superpowers:writing-plans, superpowers:systematic-debugging, and superpowers:verification-before-completion without spending extra turns reading skill files unless strictly needed.",
      'If blocked, use: ```signal\n{"type":"BLOCKED","summary":"..."}\n```',
      'Otherwise use: ```signal\n{"type":"DEV_COMPLETE","summary":"..."}\n```'
    ].join("\n");
  }

  if (role === "reviewer") {
    return [
      ...common,
      "Perform a concise code review and decide whether the implementation is approved or needs changes.",
      'If blocked, use: ```signal\n{"type":"BLOCKED","summary":"..."}\n```',
      'Otherwise use: ```signal\n{"type":"REVIEW_COMPLETE","outcome":"approved|needs_changes","summary":"...","detailsUrl":"..."}\n```'
    ].join("\n");
  }

  if (role === "fixer") {
    return [
      ...common,
      "Apply the received review feedback and make the minimum necessary changes.",
      "Prefer using the provided review summary instead of re-querying remote metadata.",
      "If the root cause is unclear, use a brief systematic debugging approach.",
      'If blocked, use: ```signal\n{"type":"BLOCKED","summary":"..."}\n```',
      'Otherwise use: ```signal\n{"type":"FIX_COMPLETE","summary":"..."}\n```'
    ].join("\n");
  }

  return [
    ...common,
    "Verification policy:",
    "- PASS only when tests/verification commands pass and acceptance criteria are covered by evidence.",
    "- FAIL when tests fail or acceptance criteria are not met.",
    "- BLOCKED only for external constraints you cannot control (permissions/network/tooling), and only after attempting an equivalent local fallback.",
    "If local HTTP socket binding is denied, fallback to in-process app-boundary verification instead of returning BLOCKED.",
    "Do not treat socket bind restrictions as BLOCKED when a valid in-process verification path exists.",
    'If blocked, use: ```signal\n{"type":"BLOCKED","summary":"..."}\n```',
    'Otherwise use: ```signal\n{"type":"VERIFY_COMPLETE","outcome":"pass|fail","summary":"..."}\n```'
  ].join("\n");
}
```

- [ ] **Step 4: Update `src/runner/agent-runner.ts`**

Replace the file contents:

```typescript
import { readFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { BACKENDS } from "../config.js";
import type { AppConfig } from "../config.js";
import type { AgentDefinition } from "../storage/agent-store.js";
import type { PipelineStage } from "../types.js";

function commandForStage(config: AppConfig, stage: PipelineStage): string {
  switch (stage) {
    case "brainstorm":
    case "design":
    case "plan":
    case "dev":
      return config.devCommand;
    case "review":
      return config.reviewCommand;
    case "fix":
      return config.fixCommand;
    default:
      throw new Error(`no agent command for stage: ${stage}`);
  }
}

function buildPrompt(basePrompt: string, agent: AgentDefinition | undefined): string {
  const parts: string[] = [];

  if (agent?.skills?.length) {
    for (const skillPath of agent.skills) {
      try {
        const content = readFileSync(skillPath, "utf8");
        parts.push(`--- skill: ${skillPath} ---\n${content}`);
      } catch {
        // skill file missing — skip silently
      }
    }
  }

  if (agent?.prompt) {
    parts.push(agent.prompt);
  }

  parts.push(basePrompt);
  return parts.join("\n\n");
}

export async function runAgent(
  config: AppConfig,
  stage: PipelineStage,
  prompt: string,
  agent?: AgentDefinition
): Promise<string> {
  const command = agent
    ? (BACKENDS[agent.backend]?.(agent.model ?? undefined) ?? commandForStage(config, stage))
    : commandForStage(config, stage);

  const finalPrompt = buildPrompt(prompt, agent);
  const shell = process.env.SHELL || "/bin/zsh";

  return await new Promise((resolve, reject) => {
    const child = spawn(command, {
      cwd: config.workspacePath,
      shell,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, AGENT_PROMPT: finalPrompt }
    });

    let stdout = "";
    let stderr = "";
    let hardTimedOut = false;
    let idleTimedOut = false;

    const hardTimeout =
      config.agentTimeoutMs > 0
        ? setTimeout(() => { hardTimedOut = true; child.kill("SIGTERM"); }, config.agentTimeoutMs)
        : null;

    let idleTimeout: NodeJS.Timeout | null = null;
    const resetIdleTimeout = () => {
      if (config.agentIdleTimeoutMs <= 0) return;
      if (idleTimeout) clearTimeout(idleTimeout);
      idleTimeout = setTimeout(() => { idleTimedOut = true; child.kill("SIGTERM"); }, config.agentIdleTimeoutMs);
    };
    resetIdleTimeout();

    child.stdout.on("data", (chunk) => { stdout += chunk.toString(); resetIdleTimeout(); });
    child.stderr.on("data", (chunk) => { stderr += chunk.toString(); resetIdleTimeout(); });

    child.on("error", (error) => {
      if (hardTimeout) clearTimeout(hardTimeout);
      if (idleTimeout) clearTimeout(idleTimeout);
      reject(new Error(`agent process could not start with shell ${shell}: ${error.message}`));
    });

    child.on("exit", (code) => {
      if (hardTimeout) clearTimeout(hardTimeout);
      if (idleTimeout) clearTimeout(idleTimeout);
      if (hardTimedOut) {
        reject(new Error(`agent timed out after ${config.agentTimeoutMs}ms (hard limit)`));
        return;
      }
      if (idleTimedOut) {
        reject(new Error(`agent idle timeout after ${config.agentIdleTimeoutMs}ms`));
        return;
      }
      if (code !== 0) {
        reject(new Error(`agent exited with code ${code}. stderr: ${stderr.slice(-500)}`));
        return;
      }
      resolve(stdout);
    });
  });
}
```

> **Note:** The tail of `runAgent` (after `resetIdleTimeout`) may already be fully present in the original. Read the original file from line 80 onward and copy the unchanged exit/timeout logic verbatim rather than risk truncation.

- [ ] **Step 5: Run prompts tests to confirm they pass**

```bash
npx vitest run tests/prompts.test.ts 2>&1 | tail -20
```

Expected: all tests pass.

- [ ] **Step 6: Commit**

```bash
git add src/runner/agent-runner.ts src/runner/prompts.ts tests/prompts.test.ts
git commit -m "refactor(runner): remove level helpers, flatten stage commands, FIX_COMPLETE signal"
```

---

## Task 7: Update coordinator

**Files:**
- Modify: `src/coordinator.ts`

- [ ] **Step 1: Read the current coordinator.ts in full before editing**

```bash
cat /Users/rolex/Dev/workspace/ai/potts/src/coordinator.ts
```

Understand the full structure before making changes.

- [ ] **Step 2: Update imports at the top of `src/coordinator.ts`**

Find the line:
```typescript
import { fixLevel, reviewLevel, roleForStage, selfFixLevel, transition } from "./pipeline/state-machine.js";
```

Replace with:
```typescript
import { roleForStage, transition } from "./pipeline/state-machine.js";
```

Find the line:
```typescript
import {
  addIssueComment,
  buildBlockedFailureSummary,
  buildRetrySummary,
  buildStageSummary,
  findLatestReviewSummary,
  listIssueComments
} from "./github/comments.js";
```

Replace with:
```typescript
import {
  addIssueComment,
  buildBlockedFailureSummary,
  buildRetrySummary,
  buildStageSummary,
  findAllReviewSummaries,
  findLatestReviewSummary,
  listIssueComments
} from "./github/comments.js";
```

- [ ] **Step 3: Remove `pairedFixingStage` and simplify `isFixingStage`**

Find:
```typescript
function isFixingStage(stage: PipelineStage): boolean {
  return fixLevel(stage) !== null || selfFixLevel(stage) !== null;
}

function pairedFixingStage(stage: PipelineStage): PipelineStage | null {
  const rl = reviewLevel(stage);
  if (rl !== null) return `fix_${rl}` as PipelineStage;
  return null;
}
```

Replace with:
```typescript
function isFixingStage(stage: PipelineStage): boolean {
  return stage === "fix";
}
```

- [ ] **Step 4: Update `runActiveIssue` — replace context-building and fixLoopCount logic**

Find the block (approximately lines 130–165):
```typescript
    // Build extra context: PR link + review summary for fix and self_fix stages
    let extraContext: string | undefined;
    const pr = await findOpenPullRequest(client, this.config, branch);
    extraContext = pr ? `Working branch: ${branch}\nPull request: ${pr.url}` : `Working branch: ${branch}`;

    if (role === "fixer" || selfFixLevel(stage) !== null) {
      const comments = await listIssueComments(client, this.config, activeIssue);
      const latestReviewSummary = findLatestReviewSummary(comments);
      if (latestReviewSummary) {
        extraContext = [extraContext, "", `Latest review summary:\n${latestReviewSummary}`]
          .filter(Boolean)
          .join("\n");
      }
    }

    // For review stages, pre-compute how many fix loops have already completed
    const fixStage = pairedFixingStage(stage);
    const fixingLoopCount = fixStage
      ? this.taskStore.completedFixLoops(activeIssue.number, fixStage)
      : 0;
```

Replace with:
```typescript
    // Build extra context: PR link + review/fix history for relevant stages
    let comments: string[] = [];
    let extraContext: string | undefined;
    const pr = await findOpenPullRequest(client, this.config, branch);
    extraContext = pr ? `Working branch: ${branch}\nPull request: ${pr.url}` : `Working branch: ${branch}`;

    const devRetryCount = this.taskStore.completedDevRetries(activeIssue.number);

    // Load comments for stages that need review history
    if (role === "fixer" || (stage === "dev" && devRetryCount > 0)) {
      comments = await listIssueComments(client, this.config, activeIssue);
    }

    if (role === "fixer") {
      const latestReviewSummary = findLatestReviewSummary(comments);
      if (latestReviewSummary) {
        extraContext = [extraContext, "", `Latest review summary:\n${latestReviewSummary}`]
          .filter(Boolean)
          .join("\n");
      }
    }

    if (stage === "dev" && devRetryCount > 0 && comments.length > 0) {
      const allReviews = findAllReviewSummaries(comments);
      if (allReviews.length > 0) {
        extraContext = [extraContext, `Review history:\n${allReviews.join("\n---\n")}`]
          .filter(Boolean)
          .join("\n\n");
      }
    }

    // Count fix loops completed for this issue (used by transition() for review stage)
    const fixingLoopCount = stage === "review"
      ? this.taskStore.completedFixLoops(activeIssue.number, "fix")
      : 0;
```

- [ ] **Step 5: Update the first `transition()` call inside the try block**

Find (inside the try block, after commit/push):
```typescript
        const next = transition(
          stage,
          signal,
          this.config.reviewLayers,
          fixingLoopCount,
          this.config.maxReviewFixLoops
        );

        if (next.nextStage === "done" && (signal.outcome === "approved" || selfFixLevel(stage) !== null)) {
```

Replace with:
```typescript
        const next = transition(
          stage,
          signal,
          fixingLoopCount,
          devRetryCount,
          this.config.maxReviewFixLoops
        );

        if (next.nextStage === "done" && signal.outcome === "approved") {
```

- [ ] **Step 6: Update the second `transition()` call (in the catch block)**

Find (after the catch block's `signal = { type: "FAILED"... }`):
```typescript
    const next = transition(
      stage,
      signal,
      this.config.reviewLayers,
      fixingLoopCount,
      this.config.maxReviewFixLoops
    );
```

Replace with:
```typescript
    const next = transition(
      stage,
      signal,
      fixingLoopCount,
      devRetryCount,
      this.config.maxReviewFixLoops
    );
```

- [ ] **Step 7: Remove the verify-specific error handling in the catch block**

Find:
```typescript
      if (stage === "verify" && /not mergeable/i.test(errorSummary)) {
        signal = {
          type: "VERIFY_COMPLETE" as const,
          outcome: "fail" as const,
          summary: `PR merge failed because it is not mergeable. Resolve branch conflicts and re-run verification. ${errorSummary}`
        };
      } else {
```

Replace with just the `else` body (remove the verify-specific branch entirely, keep the error handling logic inside the else):

```typescript
      {
```

> **Note:** This removes the `if (stage === "verify" ...)` branch and unwraps the `else` body. The PR-not-mergeable error now results in a FAILED signal and blocks the issue, which is the correct behavior since verify is no longer a pipeline stage.

- [ ] **Step 8: Verify the file compiles**

```bash
npx tsc --noEmit 2>&1 | grep "src/coordinator.ts"
```

Expected: no errors from coordinator.ts. (Other files may still have errors until their tasks are complete.)

- [ ] **Step 9: Commit**

```bash
git add src/coordinator.ts
git commit -m "refactor(coordinator): use flat stages, devRetryCount, review-history injection"
```

---

## Task 8: Update coordinator-manager and Electron IPC

**Files:**
- Modify: `src/coordinator-manager.ts`
- Modify: `electron/ipc/ipc-types.ts`
- Modify: `electron/ipc/settings.ts`
- Modify: `electron/ipc/issues.ts`
- Modify: `renderer/components/views/Pipeline.tsx`

- [ ] **Step 1: Update `src/coordinator-manager.ts`**

Find `TOML_ROLE_TO_AGENT_ROLE`:
```typescript
const TOML_ROLE_TO_AGENT_ROLE: Record<string, AgentRole> = {
  dev:       'developer',
  review_1:  'reviewer',
  review_2:  'reviewer',
  review_3:  'reviewer',
  fixing_1:  'fixer',
  fixing_2:  'fixer',
  fixing_3:  'fixer',
  verify:    'verifier',
}
```

Replace with:
```typescript
const TOML_ROLE_TO_AGENT_ROLE: Record<string, AgentRole> = {
  dev:    'developer',
  review: 'reviewer',
  fix:    'fixer',
}
```

- [ ] **Step 2: Update `electron/ipc/ipc-types.ts`**

Find `AGENT_ROLES`:
```typescript
export const AGENT_ROLES = ['dev', 'review_1', 'review_2', 'review_3', 'fixing_1', 'fixing_2', 'fixing_3', 'verify'] as const
```

Replace with:
```typescript
export const AGENT_ROLES = ['dev', 'review', 'fix'] as const
```

Find `ProjectSettings` interface — remove `reviewLayers`:
```typescript
export interface ProjectSettings {
  reviewLayers: number
  maxReviewFixLoops: number
```

Replace with:
```typescript
export interface ProjectSettings {
  maxReviewFixLoops: number
```

- [ ] **Step 3: Update `electron/ipc/settings.ts`**

Find `ALLOWED_FIELDS`:
```typescript
const ALLOWED_FIELDS = new Set<keyof ProjectSettings>([
  'reviewLayers',
  'maxReviewFixLoops',
```

Replace with:
```typescript
const ALLOWED_FIELDS = new Set<keyof ProjectSettings>([
  'maxReviewFixLoops',
```

Find the `GET_SETTINGS` handler response object — remove `reviewLayers`:
```typescript
      return {
        reviewLayers: p.reviewLayers,
        maxReviewFixLoops: p.maxReviewFixLoops,
```

Replace with:
```typescript
      return {
        maxReviewFixLoops: p.maxReviewFixLoops,
```

Find `coordinatorFieldMap`:
```typescript
        const coordinatorFieldMap: Partial<Record<keyof ProjectSettings, string>> = {
          reviewLayers:       'review_layers',
          maxReviewFixLoops:  'max_review_fix_loops',
```

Replace with:
```typescript
        const coordinatorFieldMap: Partial<Record<keyof ProjectSettings, string>> = {
          maxReviewFixLoops:  'max_review_fix_loops',
```

- [ ] **Step 4: Update `electron/ipc/issues.ts`**

Find `toUiStatus`:
```typescript
  if (stage.startsWith('review') || stage.startsWith('self_fix') || stage.startsWith('self_fixing')) return 'review'
  if (stage.startsWith('fix') || stage.startsWith('fixing')) return 'fixing'
  if (stage === 'verify' || stage === 'verifying') return 'review'
```

Replace with:
```typescript
  if (stage === 'review' || stage.startsWith('review')) return 'review'
  if (stage === 'fix' || stage.startsWith('fix') || stage.startsWith('fixing')) return 'fixing'
```

- [ ] **Step 5: Update `renderer/components/views/Pipeline.tsx`**

Find `stageConfigKey`:
```typescript
  if (stageId === 'review') return issue.pipelineStage?.startsWith('review_') ? issue.pipelineStage : 'review_1'
  if (stageId === 'fixing') {
    if (issue.pipelineStage?.startsWith('fix_') || issue.pipelineStage?.startsWith('self_fix_')) return issue.pipelineStage
    return 'fix_1'
  }
```

Replace with:
```typescript
  if (stageId === 'review') return 'review'
  if (stageId === 'fixing') return 'fix'
```

- [ ] **Step 6: Verify TypeScript compilation**

```bash
npx tsc --noEmit 2>&1 | grep -v "^$" | head -30
```

Expected: only errors from test files not yet updated (they will be fixed in Task 9).

- [ ] **Step 7: Commit**

```bash
git add src/coordinator-manager.ts electron/ipc/ipc-types.ts electron/ipc/settings.ts electron/ipc/issues.ts renderer/components/views/Pipeline.tsx
git commit -m "refactor(ipc,renderer): remove reviewLayers, flatten AGENT_ROLES and stage refs"
```

---

## Task 9: Update remaining test files

**Files:**
- Modify: `tests/coordinator-flow.test.ts`
- Modify: `tests/manual-trigger.test.ts`

- [ ] **Step 1: Rewrite `tests/coordinator-flow.test.ts`**

Replace the entire file:

```typescript
import { describe, expect, it } from "vitest";
import { transition } from "../src/pipeline/state-machine.js";

describe("coordinator flow", () => {
  it("happy path: dev → review approved → done", () => {
    let stage = transition("dev", { type: "DEV_COMPLETE", summary: "done" }, 0, 0, 3).nextStage;
    expect(stage).toBe("review");
    stage = transition(stage, { type: "REVIEW_COMPLETE", outcome: "approved", summary: "good" }, 0, 0, 3).nextStage;
    expect(stage).toBe("done");
  });

  it("fix loop: dev → review → fix → review → approved → done", () => {
    let stage = transition("dev", { type: "DEV_COMPLETE", summary: "done" }, 0, 0, 3).nextStage;
    expect(stage).toBe("review");
    stage = transition(stage, { type: "REVIEW_COMPLETE", outcome: "needs_changes", summary: "fixes" }, 0, 0, 3).nextStage;
    expect(stage).toBe("fix");
    stage = transition(stage, { type: "FIX_COMPLETE", summary: "fixed" }, 1, 0, 3).nextStage;
    expect(stage).toBe("review");
    stage = transition(stage, { type: "REVIEW_COMPLETE", outcome: "approved", summary: "good" }, 1, 0, 3).nextStage;
    expect(stage).toBe("done");
  });

  it("fix loop exhausted, first dev retry: routes back to dev", () => {
    // 3 fix loops exhausted, no prior dev retries
    const stage = transition("review", { type: "REVIEW_COMPLETE", outcome: "needs_changes", summary: "still broken" }, 3, 0, 3).nextStage;
    expect(stage).toBe("dev");
  });

  it("fix loop exhausted, second time: routes to blocked", () => {
    // 3 fix loops exhausted, already retried dev once
    const stage = transition("review", { type: "REVIEW_COMPLETE", outcome: "needs_changes", summary: "still broken" }, 3, 1, 3).nextStage;
    expect(stage).toBe("blocked");
  });

  it("dev retry: dev → review → fix → ... → dev (retry) → review → approved → done", () => {
    // Simulate: first dev run completes, enters review-fix cycle, fix loop busts
    let stage = transition("dev", { type: "DEV_COMPLETE", summary: "done" }, 0, 0, 3).nextStage;
    expect(stage).toBe("review");
    // 3 fix loops done, no prior dev retries → back to dev
    stage = transition(stage, { type: "REVIEW_COMPLETE", outcome: "needs_changes", summary: "nope" }, 3, 0, 3).nextStage;
    expect(stage).toBe("dev");
    // dev retry completes → review again
    stage = transition(stage, { type: "DEV_COMPLETE", summary: "retried" }, 0, 1, 3).nextStage;
    expect(stage).toBe("review");
    // approved on retry
    stage = transition(stage, { type: "REVIEW_COMPLETE", outcome: "approved", summary: "ok now" }, 0, 1, 3).nextStage;
    expect(stage).toBe("done");
  });
});
```

- [ ] **Step 2: Update `tests/manual-trigger.test.ts`**

Find `testConfig` and update the shape — remove `reviewLayers`, `reviewCommands`, `fixCommands`, `verifyCommand`, and add `reviewCommand`, `fixCommand`:

Find:
```typescript
  reviewLayers: 1,
  maxReviewFixLoops: 3,
  devCommand: "echo dev",
  reviewCommands: ["echo rev1", "echo rev2", "echo rev3"] as [string, string, string],
  fixCommands: ["echo fix1", "echo fix2", "echo fix3"] as [string, string, string],
  verifyCommand: "echo verify",
```

Replace with:
```typescript
  maxReviewFixLoops: 3,
  devCommand: "echo dev",
  reviewCommand: "echo review",
  fixCommand: "echo fix",
```

- [ ] **Step 3: Run the full test suite to confirm everything passes**

```bash
npx vitest run 2>&1 | tail -30
```

Expected: all tests pass. If TypeScript compile errors remain, run:

```bash
npx tsc --noEmit 2>&1 | grep -v "dist/" | grep -v "out/" | head -30
```

and fix any remaining issues.

- [ ] **Step 4: Commit**

```bash
git add tests/coordinator-flow.test.ts tests/manual-trigger.test.ts
git commit -m "test: rewrite coordinator-flow and manual-trigger tests for flat pipeline"
```

---

## Task 10: Final verification

**Files:** none

- [ ] **Step 1: Run the full test suite**

```bash
npx vitest run 2>&1
```

Expected: all tests pass, zero failures.

- [ ] **Step 2: TypeScript full compile check**

```bash
npx tsc --noEmit 2>&1 | grep -v "dist/" | grep -v "out/"
```

Expected: no errors.

- [ ] **Step 3: Final commit**

```bash
git add -A
git status
git commit -m "chore: pipeline flatten — final cleanup"
```
