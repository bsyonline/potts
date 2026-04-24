# Multi-Level Review Pipeline Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the single review stage with a configurable 1-3 level review pipeline where each level can use a different model/backend; if a review-fix loop at any level exceeds `max_review_fix_loops`, the reviewer agent fixes the code directly and the pipeline advances to the next level.

**Architecture:** Stage names use TypeScript template literal types (`review_${1|2|3}`, `fixing_${1|2|3}`, `self_fixing_${1|2|3}`) so state machine logic is generic over N via regex helpers rather than repeated switch cases. `transition()` accepts `fixingLoopCount` and `maxReviewFixLoops`; when a review returns `needs_changes` and the loop count is exhausted, it routes to `self_fixing_N` (same reviewer command/model, direct-fix prompt) instead of `fixing_N`. Agent commands are stored in arrays (`reviewCommands[N-1]`, `fixCommands[N-1]`) for clean indexing. `TaskStore.completedFixLoops()` provides the read-only loop count.

**Tech Stack:** TypeScript, Vitest, smol-toml, @octokit/rest, Node.js built-in sqlite

---

## File Map

| File | Change |
|---|---|
| `src/types.ts` | Template literal `PipelineStage`, add `self_fixing_${ReviewLevel}` |
| `src/pipeline/state-machine.ts` | Regex helpers, `transition` gets `fixingLoopCount`+`maxReviewFixLoops`, self_fixing routing |
| `src/storage/task-store.ts` | Add `completedFixLoops(issueNumber, stage)` read-only method |
| `src/github/issues.ts` | Add colors for `self_fixing_1/2/3`, remove old `in_review`/`fixing_review` |
| `src/github/comments.ts` | Fix `findLatestReviewSummary` to match `review_1/2/3` instead of `in_review` |
| `src/config.ts` | `reviewCommands`/`fixCommands` arrays, add `maxReviewFixLoops`; remove old per-field commands |
| `src/runner/agent-runner.ts` | `commandForStage` uses array indexing + regex helpers, handles `self_fixing_N` |
| `src/runner/prompts.ts` | Add `self_fixing` branch before `review` branch |
| `src/coordinator.ts` | Query `completedFixLoops`, pass to `transition`; `isFixingStage` includes `self_fixing_N`; inject review context for self_fixing |
| `potts.toml` | Add `max_review_fix_loops`, `review_layers`; rename `[agent.review]` → `[agent.review_1]`; add `[agent.review_2/3]`, `[agent.fixing_1/2/3]` |
| `tests/state-machine.test.ts` | Full rewrite: regex helper tests + all multi-level + self_fix transitions |
| `tests/coordinator-flow.test.ts` | Rewrite: walk full 2-layer flow including self_fix takeover |
| `tests/config.test.ts` | Rewrite: TOML fixture, test `reviewCommands` array and `maxReviewFixLoops` |
| `tests/prompts.test.ts` | Update stage strings; add self_fix prompt test |
| `tests/task-store.test.ts` | Add `completedFixLoops` tests |

> **Migration note:** GitHub issues with `pipeline:in_review` or `pipeline:fixing_review` labels must be manually reset to `pipeline:todo` after deployment.

---

### Task 1: Update PipelineStage type

**Files:**
- Modify: `src/types.ts`

- [ ] **Step 1: Write failing test** — add to `tests/state-machine.test.ts` (import will fail to compile until types are updated):

```typescript
// Add at the top of the describe block
it("accepts self_fixing stages as valid PipelineStage", () => {
  // TypeScript compile-check: these must be assignable to PipelineStage
  const stages: import("../src/types.js").PipelineStage[] = [
    "self_fixing_1", "self_fixing_2", "self_fixing_3"
  ];
  expect(stages).toHaveLength(3);
});
```

- [ ] **Step 2: Run to verify it fails**

```bash
cd /Users/rolex/Dev/workspace/ai/potts && npm test -- tests/state-machine.test.ts 2>&1 | tail -15
```

Expected: TypeScript error — `"self_fixing_1"` is not assignable to `PipelineStage`.

- [ ] **Step 3: Replace `src/types.ts`**

```typescript
type ReviewLevel = 1 | 2 | 3;

export type PipelineStage =
  | "todo"
  | "in_dev"
  | `review_${ReviewLevel}`
  | `fixing_${ReviewLevel}`
  | `self_fixing_${ReviewLevel}`
  | "verifying"
  | "blocked"
  | "done";

export type AgentRole = "dev" | "review" | "fix" | "verify";

export type AgentSignalType =
  | "DEV_COMPLETE"
  | "REVIEW_COMPLETE"
  | "FIX_REVIEW_COMPLETE"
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

- [ ] **Step 4: Run tests**

```bash
cd /Users/rolex/Dev/workspace/ai/potts && npm test -- tests/state-machine.test.ts 2>&1 | tail -15
```

Expected: the new compile-check test passes; other tests may show TypeScript errors in other files (fine — will be fixed in later tasks).

- [ ] **Step 5: Commit**

```bash
cd /Users/rolex/Dev/workspace/ai/potts && git add src/types.ts tests/state-machine.test.ts && git commit -m "feat: add template literal PipelineStage with self_fixing levels"
```

---

### Task 2: Add TaskStore.completedFixLoops

**Files:**
- Modify: `src/storage/task-store.ts`
- Modify: `tests/task-store.test.ts`

`completedFixLoops` counts how many times a given stage has reached `status = 'succeeded'` for an issue. This is the review-fix loop counter — each successful fixing_N run represents one completed loop.

- [ ] **Step 1: Write failing test** — open `tests/task-store.test.ts` and add:

```typescript
it("completedFixLoops returns 0 when no tasks exist", () => {
  const store = new TaskStore(":memory:");
  expect(store.completedFixLoops(1, "fixing_1")).toBe(0);
});

it("completedFixLoops counts only succeeded tasks for the given stage", () => {
  const store = new TaskStore(":memory:");

  // Two succeeded fixing_1 runs
  const t1 = store.createRunningTask(1, "fixing_1", "fix", 1);
  store.markSucceeded(t1.id, { type: "FIX_REVIEW_COMPLETE", summary: "fixed" });
  const t2 = store.createRunningTask(1, "fixing_1", "fix", 2);
  store.markSucceeded(t2.id, { type: "FIX_REVIEW_COMPLETE", summary: "fixed again" });

  // One failed fixing_1 run (should NOT count)
  const t3 = store.createRunningTask(1, "fixing_1", "fix", 3);
  store.markFailed(t3.id, "crash");

  // One succeeded fixing_2 run (different stage, should NOT count)
  const t4 = store.createRunningTask(1, "fixing_2", "fix", 1);
  store.markSucceeded(t4.id, { type: "FIX_REVIEW_COMPLETE", summary: "fixed" });

  expect(store.completedFixLoops(1, "fixing_1")).toBe(2);
  expect(store.completedFixLoops(1, "fixing_2")).toBe(1);
});
```

- [ ] **Step 2: Run to verify failure**

```bash
cd /Users/rolex/Dev/workspace/ai/potts && npm test -- tests/task-store.test.ts 2>&1 | tail -15
```

Expected: `store.completedFixLoops is not a function`.

- [ ] **Step 3: Add method to `src/storage/task-store.ts`** — append after `getLatestTask`:

```typescript
  completedFixLoops(issueNumber: number, stage: PipelineStage): number {
    const row = this.db
      .prepare(
        `
          SELECT COUNT(*) as count
          FROM tasks
          WHERE issue_number = ? AND stage = ? AND status = 'succeeded'
        `
      )
      .get(issueNumber, stage) as { count: number };
    return row.count;
  }
```

- [ ] **Step 4: Run tests**

```bash
cd /Users/rolex/Dev/workspace/ai/potts && npm test -- tests/task-store.test.ts 2>&1 | tail -15
```

Expected: all task-store tests pass including the two new ones.

- [ ] **Step 5: Commit**

```bash
cd /Users/rolex/Dev/workspace/ai/potts && git add src/storage/task-store.ts tests/task-store.test.ts && git commit -m "feat: add TaskStore.completedFixLoops for review-fix loop counting"
```

---

### Task 3: Update state machine

**Files:**
- Modify: `src/pipeline/state-machine.ts`
- Modify: `tests/state-machine.test.ts`
- Modify: `tests/coordinator-flow.test.ts`

- [ ] **Step 1: Replace `tests/state-machine.test.ts` entirely**

```typescript
import { describe, expect, it } from "vitest";
import { fixingLevel, reviewLevel, roleForStage, selfFixingLevel, transition } from "../src/pipeline/state-machine.js";

describe("stage level helpers", () => {
  it("reviewLevel extracts level number from review stages", () => {
    expect(reviewLevel("review_1")).toBe(1);
    expect(reviewLevel("review_2")).toBe(2);
    expect(reviewLevel("review_3")).toBe(3);
    expect(reviewLevel("fixing_1")).toBeNull();
    expect(reviewLevel("in_dev")).toBeNull();
  });

  it("fixingLevel extracts level from fixing stages", () => {
    expect(fixingLevel("fixing_1")).toBe(1);
    expect(fixingLevel("fixing_3")).toBe(3);
    expect(fixingLevel("review_1")).toBeNull();
  });

  it("selfFixingLevel extracts level from self_fixing stages", () => {
    expect(selfFixingLevel("self_fixing_1")).toBe(1);
    expect(selfFixingLevel("self_fixing_2")).toBe(2);
    expect(selfFixingLevel("review_1")).toBeNull();
  });
});

describe("roleForStage", () => {
  it("maps all stages to correct roles", () => {
    expect(roleForStage("in_dev")).toBe("dev");
    expect(roleForStage("review_1")).toBe("review");
    expect(roleForStage("review_2")).toBe("review");
    expect(roleForStage("review_3")).toBe("review");
    expect(roleForStage("fixing_1")).toBe("fix");
    expect(roleForStage("fixing_2")).toBe("fix");
    expect(roleForStage("fixing_3")).toBe("fix");
    expect(roleForStage("self_fixing_1")).toBe("review");
    expect(roleForStage("self_fixing_2")).toBe("review");
    expect(roleForStage("self_fixing_3")).toBe("review");
    expect(roleForStage("verifying")).toBe("verify");
    expect(roleForStage("blocked")).toBeNull();
    expect(roleForStage("done")).toBeNull();
  });
});

describe("transition — single review layer", () => {
  it("in_dev → review_1", () => {
    expect(transition("in_dev", { type: "DEV_COMPLETE", summary: "done" }, 1, 0, 3).nextStage).toBe("review_1");
  });

  it("review_1 approved → done", () => {
    expect(
      transition("review_1", { type: "REVIEW_COMPLETE", outcome: "approved", summary: "ok" }, 1, 0, 3).nextStage
    ).toBe("done");
  });

  it("review_1 needs_changes, loops < max → fixing_1", () => {
    expect(
      transition("review_1", { type: "REVIEW_COMPLETE", outcome: "needs_changes", summary: "fix" }, 1, 2, 3).nextStage
    ).toBe("fixing_1");
  });

  it("review_1 needs_changes, loops >= max → self_fixing_1", () => {
    expect(
      transition("review_1", { type: "REVIEW_COMPLETE", outcome: "needs_changes", summary: "fix" }, 1, 3, 3).nextStage
    ).toBe("self_fixing_1");
  });

  it("fixing_1 → review_1", () => {
    expect(transition("fixing_1", { type: "FIX_REVIEW_COMPLETE", summary: "fixed" }, 1, 0, 3).nextStage).toBe("review_1");
  });

  it("self_fixing_1 (last layer) → done", () => {
    expect(
      transition("self_fixing_1", { type: "FIX_REVIEW_COMPLETE", summary: "self-fixed" }, 1, 0, 3).nextStage
    ).toBe("done");
  });
});

describe("transition — two review layers", () => {
  it("review_1 approved → review_2", () => {
    expect(
      transition("review_1", { type: "REVIEW_COMPLETE", outcome: "approved", summary: "ok" }, 2, 0, 3).nextStage
    ).toBe("review_2");
  });

  it("review_2 approved → done", () => {
    expect(
      transition("review_2", { type: "REVIEW_COMPLETE", outcome: "approved", summary: "ok" }, 2, 0, 3).nextStage
    ).toBe("done");
  });

  it("review_2 needs_changes, loops >= max → self_fixing_2", () => {
    expect(
      transition("review_2", { type: "REVIEW_COMPLETE", outcome: "needs_changes", summary: "fix" }, 2, 3, 3).nextStage
    ).toBe("self_fixing_2");
  });

  it("fixing_2 → review_2", () => {
    expect(transition("fixing_2", { type: "FIX_REVIEW_COMPLETE", summary: "fixed" }, 2, 0, 3).nextStage).toBe("review_2");
  });

  it("self_fixing_1 (not last layer) → review_2", () => {
    expect(
      transition("self_fixing_1", { type: "FIX_REVIEW_COMPLETE", summary: "self-fixed" }, 2, 0, 3).nextStage
    ).toBe("review_2");
  });

  it("self_fixing_2 (last layer) → done", () => {
    expect(
      transition("self_fixing_2", { type: "FIX_REVIEW_COMPLETE", summary: "self-fixed" }, 2, 0, 3).nextStage
    ).toBe("done");
  });
});

describe("transition — BLOCKED and FAILED", () => {
  it("always routes to blocked regardless of stage", () => {
    expect(transition("in_dev", { type: "BLOCKED", summary: "missing context" }, 1, 0, 3).nextStage).toBe("blocked");
    expect(transition("review_2", { type: "FAILED", summary: "crash" }, 2, 0, 3).nextStage).toBe("blocked");
    expect(transition("self_fixing_1", { type: "BLOCKED", summary: "blocked" }, 1, 0, 3).nextStage).toBe("blocked");
  });
});
```

- [ ] **Step 2: Replace `tests/coordinator-flow.test.ts`**

```typescript
import { describe, expect, it } from "vitest";
import { transition } from "../src/pipeline/state-machine.js";

describe("coordinator flow", () => {
  it("single layer: dev → review loop → done", () => {
    let stage = transition("in_dev", { type: "DEV_COMPLETE", summary: "done" }, 1, 0, 3).nextStage;
    expect(stage).toBe("review_1");
    stage = transition(stage, { type: "REVIEW_COMPLETE", outcome: "needs_changes", summary: "fixes" }, 1, 0, 3).nextStage;
    expect(stage).toBe("fixing_1");
    stage = transition(stage, { type: "FIX_REVIEW_COMPLETE", summary: "fixed" }, 1, 1, 3).nextStage;
    expect(stage).toBe("review_1");
    stage = transition(stage, { type: "REVIEW_COMPLETE", outcome: "approved", summary: "good" }, 1, 1, 3).nextStage;
    expect(stage).toBe("done");
  });

  it("single layer: reviewer self-fixes after max loops then done", () => {
    // 3 fix loops exhausted
    let stage = transition("review_1", { type: "REVIEW_COMPLETE", outcome: "needs_changes", summary: "fix" }, 1, 3, 3).nextStage;
    expect(stage).toBe("self_fixing_1");
    stage = transition(stage, { type: "FIX_REVIEW_COMPLETE", summary: "self-fixed" }, 1, 3, 3).nextStage;
    expect(stage).toBe("done");
  });

  it("two layers: review_1 passes to review_2, self_fixing_1 escalates to review_2", () => {
    // Normal path: review_1 approves → review_2
    let stage = transition("review_1", { type: "REVIEW_COMPLETE", outcome: "approved", summary: "ok" }, 2, 0, 3).nextStage;
    expect(stage).toBe("review_2");

    // Self-fix path: review_1 loops exhaust → self_fixing_1 → review_2
    stage = transition("review_1", { type: "REVIEW_COMPLETE", outcome: "needs_changes", summary: "fix" }, 2, 3, 3).nextStage;
    expect(stage).toBe("self_fixing_1");
    stage = transition(stage, { type: "FIX_REVIEW_COMPLETE", summary: "self-fixed" }, 2, 3, 3).nextStage;
    expect(stage).toBe("review_2");
  });
});
```

- [ ] **Step 3: Run to verify failures**

```bash
cd /Users/rolex/Dev/workspace/ai/potts && npm test -- tests/state-machine.test.ts tests/coordinator-flow.test.ts 2>&1 | tail -20
```

Expected: many failures — `reviewLevel`, `fixingLevel`, `selfFixingLevel` not exported; `transition` doesn't accept new params.

- [ ] **Step 4: Replace `src/pipeline/state-machine.ts`**

```typescript
import type { AgentRole, AgentSignal, PipelineStage } from "../types.js";

export interface StageAction {
  nextStage: PipelineStage;
  nextRole: AgentRole | null;
  summaryStatus: "progress" | "blocked" | "completed";
}

export function reviewLevel(stage: PipelineStage): number | null {
  const m = (stage as string).match(/^review_(\d+)$/);
  return m ? parseInt(m[1], 10) : null;
}

export function fixingLevel(stage: PipelineStage): number | null {
  const m = (stage as string).match(/^fixing_(\d+)$/);
  return m ? parseInt(m[1], 10) : null;
}

export function selfFixingLevel(stage: PipelineStage): number | null {
  const m = (stage as string).match(/^self_fixing_(\d+)$/);
  return m ? parseInt(m[1], 10) : null;
}

export function roleForStage(stage: PipelineStage): AgentRole | null {
  if (stage === "in_dev") return "dev";
  if (stage === "verifying") return "verify";
  if (reviewLevel(stage) !== null) return "review";
  if (fixingLevel(stage) !== null) return "fix";
  if (selfFixingLevel(stage) !== null) return "review";
  return null;
}

export function transition(
  stage: PipelineStage,
  signal: AgentSignal,
  reviewLayers: number,
  fixingLoopCount = 0,
  maxReviewFixLoops = 3
): StageAction {
  if (signal.type === "BLOCKED" || signal.type === "FAILED") {
    return { nextStage: "blocked", nextRole: null, summaryStatus: "blocked" };
  }

  const rl = reviewLevel(stage);
  if (rl !== null) {
    if (signal.outcome === "needs_changes") {
      return fixingLoopCount >= maxReviewFixLoops
        ? { nextStage: `self_fixing_${rl}` as PipelineStage, nextRole: "review", summaryStatus: "progress" }
        : { nextStage: `fixing_${rl}` as PipelineStage, nextRole: "fix", summaryStatus: "progress" };
    }
    return rl < reviewLayers
      ? { nextStage: `review_${rl + 1}` as PipelineStage, nextRole: "review", summaryStatus: "progress" }
      : { nextStage: "done", nextRole: null, summaryStatus: "completed" };
  }

  const fl = fixingLevel(stage);
  if (fl !== null) {
    return { nextStage: `review_${fl}` as PipelineStage, nextRole: "review", summaryStatus: "progress" };
  }

  const sfl = selfFixingLevel(stage);
  if (sfl !== null) {
    return sfl < reviewLayers
      ? { nextStage: `review_${sfl + 1}` as PipelineStage, nextRole: "review", summaryStatus: "progress" }
      : { nextStage: "done", nextRole: null, summaryStatus: "completed" };
  }

  switch (stage) {
    case "in_dev":
      return { nextStage: "review_1", nextRole: "review", summaryStatus: "progress" };
    case "verifying":
      return signal.outcome === "pass"
        ? { nextStage: "done", nextRole: null, summaryStatus: "completed" }
        : { nextStage: "fixing_1", nextRole: "fix", summaryStatus: "progress" };
    default:
      throw new Error(`unsupported transition from ${stage}`);
  }
}
```

- [ ] **Step 5: Run tests**

```bash
cd /Users/rolex/Dev/workspace/ai/potts && npm test -- tests/state-machine.test.ts tests/coordinator-flow.test.ts 2>&1 | tail -20
```

Expected: all state machine and flow tests pass.

- [ ] **Step 6: Commit**

```bash
cd /Users/rolex/Dev/workspace/ai/potts && git add src/pipeline/state-machine.ts tests/state-machine.test.ts tests/coordinator-flow.test.ts && git commit -m "feat: generic state machine with self_fixing takeover after max review-fix loops"
```

---

### Task 4: Update config

**Files:**
- Modify: `src/config.ts`
- Modify: `potts.toml`
- Modify: `tests/config.test.ts`

Commands are now stored in tuples (`reviewCommands`, `fixCommands`) indexed by level-1, eliminating 6 separate named fields.

- [ ] **Step 1: Write failing test** — replace `tests/config.test.ts` entirely:

```typescript
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { describe, expect, it, afterEach } from "vitest";
import { loadConfig } from "../src/config.js";

describe("loadConfig", () => {
  let tmpDir: string;

  afterEach(() => {
    if (tmpDir) rmSync(tmpDir, { recursive: true });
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
    expect(config.reviewLayers).toBe(1);
    expect(config.maxReviewFixLoops).toBe(3);
    expect(config.reviewCommands[0]).toContain("codex");
    expect(config.reviewCommands[1]).toContain("codex");
    expect(config.reviewCommands[2]).toContain("codex");
    expect(config.fixCommands[0]).toContain("codex");
  });

  it("per-level model overrides apply to the correct index", () => {
    tmpDir = mkdtempSync(join(tmpdir(), "potts-test-"));
    writeFileSync(join(tmpDir, "potts.toml"), `
[github]
owner = "o"
repo  = "r"

[coordinator]
workspace = "/tmp/ws"
review_layers = 2
max_review_fix_loops = 2

[agent]
backend = "opencode"
model = "base/model"

[agent.review_2]
model = "premium/model"
`);
    process.env.GITHUB_TOKEN = "token";
    const config = loadConfig(join(tmpDir, "potts.toml"));

    expect(config.reviewLayers).toBe(2);
    expect(config.maxReviewFixLoops).toBe(2);
    expect(config.reviewCommands[0]).toContain("base/model");
    expect(config.reviewCommands[1]).toContain("premium/model");
    expect(config.fixCommands[0]).toContain("base/model");
  });
});
```

- [ ] **Step 2: Run to verify failure**

```bash
cd /Users/rolex/Dev/workspace/ai/potts && npm test -- tests/config.test.ts 2>&1 | tail -15
```

Expected: errors — `reviewCommands`, `maxReviewFixLoops` do not exist on `AppConfig`.

- [ ] **Step 3: Replace `src/config.ts`**

```typescript
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parse } from "smol-toml";

interface AgentRoleConfig {
  backend?: string;
  model?: string;
  command?: string;
}

interface TomlConfig {
  github: {
    owner: string;
    repo: string;
    base_branch?: string;
    remote?: string;
  };
  coordinator: {
    workspace: string;
    db_path?: string;
    poll_interval_ms?: number;
    agent_timeout_ms?: number;
    agent_idle_timeout_ms?: number;
    max_retries?: number;
    review_layers?: number;
    max_review_fix_loops?: number;
  };
  agent: AgentRoleConfig & {
    dev?: AgentRoleConfig;
    review_1?: AgentRoleConfig;
    review_2?: AgentRoleConfig;
    review_3?: AgentRoleConfig;
    fixing_1?: AgentRoleConfig;
    fixing_2?: AgentRoleConfig;
    fixing_3?: AgentRoleConfig;
    verify?: AgentRoleConfig;
  };
}

const BACKENDS: Record<string, (model?: string) => string> = {
  codex: () => 'codex exec --ignore-user-config --ignore-rules --full-auto "$AGENT_PROMPT"',
  opencode: (model) =>
    model
      ? `opencode run --dangerously-skip-permissions --model ${model} "$AGENT_PROMPT"`
      : 'opencode run --dangerously-skip-permissions "$AGENT_PROMPT"'
};

function buildCommand(role: AgentRoleConfig, global: AgentRoleConfig): string {
  if (role.command) return role.command;
  const backend = role.backend ?? global.backend ?? "codex";
  const model = role.model ?? global.model;
  const factory = BACKENDS[backend];
  if (!factory) {
    throw new Error(`Unknown backend "${backend}". Supported: ${Object.keys(BACKENDS).join(", ")}`);
  }
  return factory(model);
}

export interface AppConfig {
  githubToken: string;
  githubOwner: string;
  githubRepo: string;
  baseBranch: string;
  gitRemote: string;
  pollIntervalMs: number;
  agentTimeoutMs: number;
  agentIdleTimeoutMs: number;
  agentMaxRetries: number;
  coordinatorDbPath: string;
  workspacePath: string;
  reviewLayers: number;
  maxReviewFixLoops: number;
  devCommand: string;
  reviewCommands: [string, string, string];
  fixCommands: [string, string, string];
  verifyCommand: string;
}

export function loadConfig(configPath = "potts.toml"): AppConfig {
  const toml = parse(readFileSync(resolve(configPath), "utf8")) as unknown as TomlConfig;

  const githubToken = process.env.GITHUB_TOKEN;
  if (!githubToken) throw new Error("GITHUB_TOKEN environment variable is required");

  const g = toml.agent ?? {};

  return {
    githubToken,
    githubOwner: toml.github.owner,
    githubRepo: toml.github.repo,
    baseBranch: toml.github.base_branch ?? "main",
    gitRemote: toml.github.remote ?? "origin",
    pollIntervalMs: toml.coordinator.poll_interval_ms ?? 5000,
    agentTimeoutMs: toml.coordinator.agent_timeout_ms ?? 0,
    agentIdleTimeoutMs: toml.coordinator.agent_idle_timeout_ms ?? 300_000,
    agentMaxRetries: toml.coordinator.max_retries ?? 3,
    coordinatorDbPath: toml.coordinator.db_path ?? ".potts/coordinator.sqlite",
    workspacePath: toml.coordinator.workspace,
    reviewLayers: Math.min(3, Math.max(1, toml.coordinator.review_layers ?? 1)),
    maxReviewFixLoops: Math.max(1, toml.coordinator.max_review_fix_loops ?? 3),
    devCommand: buildCommand(g.dev ?? {}, g),
    reviewCommands: [
      buildCommand(g.review_1 ?? {}, g),
      buildCommand(g.review_2 ?? {}, g),
      buildCommand(g.review_3 ?? {}, g)
    ],
    fixCommands: [
      buildCommand(g.fixing_1 ?? {}, g),
      buildCommand(g.fixing_2 ?? {}, g),
      buildCommand(g.fixing_3 ?? {}, g)
    ],
    verifyCommand: buildCommand(g.verify ?? {}, g)
  };
}
```

- [ ] **Step 4: Update `potts.toml`**

```toml
[github]
owner = "bsyonline"
repo  = "potts-spaces"
# base_branch = "main"
# remote      = "origin"

[coordinator]
workspace             = "/Users/rolex/Dev/workspace/ai/potts-spaces"
db_path               = "/Users/rolex/Dev/workspace/ai/potts/.potts/coordinator.sqlite"
poll_interval_ms      = 5000
# review_layers       = 1    # active review levels (1-3)
# max_review_fix_loops = 3   # loops before reviewer self-fixes
# agent_timeout_ms    = 0
agent_idle_timeout_ms = 3600000
# max_retries         = 3

[agent]
backend = "opencode"
model   = "bailian-coding-plan/glm-5"

[agent.dev]

[agent.review_1]
# First-pass reviewer. Inherits [agent] by default.
# model = "bailian-coding-plan/glm-5"

[agent.review_2]
# Second-pass reviewer — use a more capable model here.
# model = "anthropic/claude-sonnet-4-6"

[agent.review_3]
# Final approver — use the most capable model.
# model = "anthropic/claude-opus-4-7"

[agent.fixing_1]
[agent.fixing_2]
[agent.fixing_3]

[agent.verify]
# command = "my-custom-verify-script \"$AGENT_PROMPT\""
```

- [ ] **Step 5: Run config tests**

```bash
cd /Users/rolex/Dev/workspace/ai/potts && npm test -- tests/config.test.ts 2>&1 | tail -15
```

Expected: both config tests pass.

- [ ] **Step 6: Commit**

```bash
cd /Users/rolex/Dev/workspace/ai/potts && git add src/config.ts potts.toml tests/config.test.ts && git commit -m "feat: array-based review/fix commands and maxReviewFixLoops config"
```

---

### Task 5: Update label colors and review summary detection

**Files:**
- Modify: `src/github/issues.ts`
- Modify: `src/github/comments.ts`

`findLatestReviewSummary` currently looks for `"Status update: in_review"` — this must match the new stage names.

- [ ] **Step 1: Replace `pipelineLabelColors` in `src/github/issues.ts`** (lines 6-14):

```typescript
const pipelineLabelColors: Record<string, string> = {
  todo:          "d4c5f9",
  in_dev:        "0e8a16",
  review_1:      "fbca04",
  fixing_1:      "ff9500",
  self_fixing_1: "e6ac00",
  review_2:      "e4e669",
  fixing_2:      "ffa500",
  self_fixing_2: "cc8800",
  review_3:      "d93f0b",
  fixing_3:      "e11d48",
  self_fixing_3: "b91c1c",
  verifying:     "1d76db",
  blocked:       "b60205",
  done:          "5319e7"
};
```

Note: the type changes from `Record<PipelineStage, string>` to `Record<string, string>` because template literal types can't be used as index signatures at runtime. The values are still correct — any unknown stage will just create a label with no color (GitHub defaults to grey).

- [ ] **Step 2: Fix `findLatestReviewSummary` in `src/github/comments.ts`** — replace the body filter (lines 48-62):

```typescript
export function findLatestReviewSummary(comments: string[]): string | null {
  for (const body of [...comments].reverse()) {
    if (!/Status update: review_\d+/.test(body)) {
      continue;
    }

    if (!body.includes("Signal: REVIEW_COMPLETE")) {
      continue;
    }

    return body;
  }

  return null;
}
```

- [ ] **Step 3: Run the full test suite**

```bash
cd /Users/rolex/Dev/workspace/ai/potts && npm test 2>&1 | tail -20
```

Expected: `comments.test.ts` may need a stage string update (next step checks). No TypeScript errors from the color map change.

- [ ] **Step 4: Update `tests/comments.test.ts`** if it references `in_review` — open the file and replace any `"in_review"` or `"Status update: in_review"` with `"review_1"` and `"Status update: review_1"`:

```bash
grep -n "in_review" /Users/rolex/Dev/workspace/ai/potts/tests/comments.test.ts
```

If matches found, update them to use `review_1`.

- [ ] **Step 5: Run tests again to confirm pass**

```bash
cd /Users/rolex/Dev/workspace/ai/potts && npm test -- tests/comments.test.ts 2>&1 | tail -15
```

Expected: all comments tests pass.

- [ ] **Step 6: Commit**

```bash
cd /Users/rolex/Dev/workspace/ai/potts && git add src/github/issues.ts src/github/comments.ts tests/comments.test.ts && git commit -m "feat: add self_fixing label colors and fix review summary detection for new stage names"
```

---

### Task 6: Update agent runner

**Files:**
- Modify: `src/runner/agent-runner.ts`

`commandForStage` now uses `reviewCommands[rl-1]` / `fixCommands[fl-1]`. Self-fixing stages use `reviewCommands[sfl-1]` (same model as reviewer).

- [ ] **Step 1: Replace `src/runner/agent-runner.ts`**

```typescript
import { spawn } from "node:child_process";
import type { AppConfig } from "../config.js";
import type { PipelineStage } from "../types.js";
import { fixingLevel, reviewLevel, selfFixingLevel } from "../pipeline/state-machine.js";

function commandForStage(config: AppConfig, stage: PipelineStage): string {
  const rl = reviewLevel(stage);
  if (rl !== null) return config.reviewCommands[rl - 1];

  const fl = fixingLevel(stage);
  if (fl !== null) return config.fixCommands[fl - 1];

  const sfl = selfFixingLevel(stage);
  if (sfl !== null) return config.reviewCommands[sfl - 1]; // reviewer handles self-fix

  switch (stage) {
    case "in_dev":    return config.devCommand;
    case "verifying": return config.verifyCommand;
    default:          throw new Error(`no agent command for stage: ${stage}`);
  }
}

export async function runAgent(config: AppConfig, stage: PipelineStage, prompt: string): Promise<string> {
  const command = commandForStage(config, stage);
  const shell = process.env.SHELL || "/bin/zsh";

  return await new Promise((resolve, reject) => {
    const child = spawn(command, {
      cwd: config.workspacePath,
      shell,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, AGENT_PROMPT: prompt }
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
        const excerpt = [stderr, stdout].find(Boolean)?.slice(-1500) ?? "";
        reject(new Error(`agent process timed out after ${config.agentTimeoutMs}ms${excerpt ? `; recent output:\n${excerpt}` : ""}`));
        return;
      }
      if (idleTimedOut) {
        const excerpt = [stderr, stdout].find(Boolean)?.slice(-1500) ?? "";
        reject(new Error(`agent process idle timed out after ${config.agentIdleTimeoutMs}ms${excerpt ? `; recent output:\n${excerpt}` : ""}`));
        return;
      }
      if (code === 0) { resolve(stdout); return; }

      const output = stderr || stdout;
      reject(new Error(`agent process failed: ${output.slice(-1500)}`));
    });
  });
}
```

- [ ] **Step 2: Run the full test suite**

```bash
cd /Users/rolex/Dev/workspace/ai/potts && npm test 2>&1 | grep -E "FAIL|PASS|error TS" | head -20
```

Expected: TypeScript errors only in `coordinator.ts` (still calls old API). No new test failures.

- [ ] **Step 3: Commit**

```bash
cd /Users/rolex/Dev/workspace/ai/potts && git add src/runner/agent-runner.ts && git commit -m "feat: commandForStage uses array indexing and handles self_fixing via reviewer command"
```

---

### Task 7: Update prompts

**Files:**
- Modify: `src/runner/prompts.ts`
- Modify: `tests/prompts.test.ts`

`self_fixing_N` needs its own prompt branch. The check comes before the generic `role === "review"` branch since both have role `"review"`.

- [ ] **Step 1: Write failing test** — add to `tests/prompts.test.ts`:

```typescript
it("builds a self_fix prompt that tells reviewer to apply fixes directly", () => {
  const prompt = buildPrompt("review", "self_fixing_1", {
    number: 5,
    title: "Add caching layer",
    labels: ["pipeline:self_fixing_1"],
    createdAt: "2026-04-24T10:00:00Z",
    htmlUrl: "https://example.test/issues/5"
  });

  expect(prompt).toContain("directly applying your own review feedback");
  expect(prompt).toContain("FIX_REVIEW_COMPLETE");
  expect(prompt).not.toContain("Perform a concise code review");
});
```

Also update the existing review and fix test stage strings (`in_review` → `review_1`, `fixing_review` → `fixing_1`):

```typescript
// In the review test — change:
buildPrompt("review", "review_1", { ..., labels: ["pipeline:review_1"], ... })

// In the fix test — change:
buildPrompt("fix", "fixing_1", { ..., labels: ["pipeline:fixing_1"], ... },
  "Latest review summary:\nStatus update: review_1")
```

- [ ] **Step 2: Run to verify failure**

```bash
cd /Users/rolex/Dev/workspace/ai/potts && npm test -- tests/prompts.test.ts 2>&1 | tail -15
```

Expected: new self_fix test fails (prompt doesn't contain expected text); other tests may fail due to stage string mismatches.

- [ ] **Step 3: Replace `src/runner/prompts.ts`**

```typescript
import type { AgentRole, IssueRef, PipelineStage } from "../types.js";
import { selfFixingLevel } from "../pipeline/state-machine.js";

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

  if (role === "dev") {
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

  if (selfFixingLevel(stage) !== null) {
    return [
      ...common,
      "The fix agent was unable to resolve the issues you identified during code review after multiple attempts.",
      "You are now directly applying your own review feedback to the code.",
      "Make the minimum changes needed to address the issues you identified. Do not re-review — just fix.",
      "After making the fix, commit the changes.",
      'If blocked, use: ```signal\n{"type":"BLOCKED","summary":"..."}\n```',
      'Otherwise use: ```signal\n{"type":"FIX_REVIEW_COMPLETE","summary":"..."}\n```'
    ].join("\n");
  }

  if (role === "review") {
    return [
      ...common,
      "Perform a concise code review and decide whether the implementation is approved or needs changes.",
      'If blocked, use: ```signal\n{"type":"BLOCKED","summary":"..."}\n```',
      'Otherwise use: ```signal\n{"type":"REVIEW_COMPLETE","outcome":"approved|needs_changes","summary":"...","detailsUrl":"..."}\n```'
    ].join("\n");
  }

  if (role === "fix") {
    return [
      ...common,
      "Apply the received review feedback and make the minimum necessary changes.",
      "Prefer using the provided review summary instead of re-querying remote metadata.",
      "If the root cause is unclear, use a brief systematic debugging approach.",
      'If blocked, use: ```signal\n{"type":"BLOCKED","summary":"..."}\n```',
      'Otherwise use: ```signal\n{"type":"FIX_REVIEW_COMPLETE","summary":"..."}\n```'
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

- [ ] **Step 4: Replace `tests/prompts.test.ts` entirely**

```typescript
import { describe, expect, it } from "vitest";
import { buildPrompt } from "../src/runner/prompts.js";

describe("buildPrompt", () => {
  it("builds a review prompt", () => {
    const prompt = buildPrompt("review", "review_1", {
      number: 7,
      title: "Add coordinator",
      labels: ["pipeline:review_1"],
      createdAt: "2026-04-23T08:00:00Z",
      htmlUrl: "https://example.test/issues/7"
    });

    expect(prompt).toContain("Perform a concise code review");
    expect(prompt).toContain("REVIEW_COMPLETE");
    expect(prompt).toContain("Do not ask clarifying questions");
    expect(prompt).toContain("\"type\":\"BLOCKED\"");
  });

  it("builds a dev prompt", () => {
    const prompt = buildPrompt("dev", "in_dev", {
      number: 1,
      title: "Add hello endpoint",
      labels: ["pipeline:in_dev"],
      createdAt: "2026-04-23T08:00:00Z",
      htmlUrl: "https://example.test/issues/1"
    });

    expect(prompt).toContain("An empty or greenfield repository is not, by itself, a blocker.");
    expect(prompt).toContain("bootstrap the minimum project structure needed");
    expect(prompt).toContain("DEV_COMPLETE");
  });

  it("builds a fix prompt with injected review context", () => {
    const prompt = buildPrompt(
      "fix",
      "fixing_1",
      {
        number: 1,
        title: "Add hello endpoint",
        labels: ["pipeline:fixing_1"],
        createdAt: "2026-04-23T08:00:00Z",
        htmlUrl: "https://example.test/issues/1"
      },
      "Latest review summary:\nStatus update: review_1"
    );

    expect(prompt).toContain("Latest review summary:");
    expect(prompt).toContain("Prefer using the provided review summary");
    expect(prompt).toContain("FIX_REVIEW_COMPLETE");
  });

  it("builds a self_fix prompt that bypasses review and applies feedback directly", () => {
    const prompt = buildPrompt("review", "self_fixing_1", {
      number: 5,
      title: "Add caching layer",
      labels: ["pipeline:self_fixing_1"],
      createdAt: "2026-04-24T10:00:00Z",
      htmlUrl: "https://example.test/issues/5"
    });

    expect(prompt).toContain("directly applying your own review feedback");
    expect(prompt).toContain("FIX_REVIEW_COMPLETE");
    expect(prompt).not.toContain("Perform a concise code review");
  });

  it("builds a verify prompt", () => {
    const prompt = buildPrompt("verify", "verifying", {
      number: 3,
      title: "Document local development startup",
      labels: ["pipeline:verifying"],
      createdAt: "2026-04-24T02:00:00Z",
      htmlUrl: "https://example.test/issues/3"
    });

    expect(prompt).toContain("Verification policy:");
    expect(prompt).toContain("PASS only when tests/verification commands pass");
    expect(prompt).toContain("\"type\":\"VERIFY_COMPLETE\"");
  });
});
```

- [ ] **Step 5: Run prompts tests**

```bash
cd /Users/rolex/Dev/workspace/ai/potts && npm test -- tests/prompts.test.ts 2>&1 | tail -15
```

Expected: all 5 prompts tests pass.

- [ ] **Step 6: Commit**

```bash
cd /Users/rolex/Dev/workspace/ai/potts && git add src/runner/prompts.ts tests/prompts.test.ts && git commit -m "feat: add self_fix prompt branch for reviewer-as-fixer mode"
```

---

### Task 8: Update coordinator

**Files:**
- Modify: `src/coordinator.ts`

Three changes: (1) query `completedFixLoops` before running the agent; (2) `isFixingStage` includes `self_fixing_N`; (3) inject review context for self_fixing stages; (4) pass loop count to `transition`.

- [ ] **Step 1: Replace `src/coordinator.ts`**

```typescript
import type { AppConfig } from "./config.js";
import { checkoutBaseBranch, commitAllChanges, ensureBranch, issueBranchName, pushBranch } from "./git/workflow.js";
import { createGitHubClient } from "./github/client.js";
import {
  addIssueComment,
  buildBlockedFailureSummary,
  buildRetrySummary,
  buildStageSummary,
  findLatestReviewSummary,
  listIssueComments
} from "./github/comments.js";
import { findActiveIssue, listOpenIssues, pickNextTodoIssue, setPipelineStage } from "./github/issues.js";
import { ensurePullRequest, findOpenPullRequest, mergePullRequest } from "./github/pulls.js";
import { fixingLevel, reviewLevel, roleForStage, selfFixingLevel, transition } from "./pipeline/state-machine.js";
import { runAgent } from "./runner/agent-runner.js";
import { buildPrompt } from "./runner/prompts.js";
import { parseSignal } from "./signals/parser.js";
import type { PipelineStage } from "./types.js";
import { TaskStore } from "./storage/task-store.js";

function isFixingStage(stage: PipelineStage): boolean {
  return fixingLevel(stage) !== null || selfFixingLevel(stage) !== null;
}

function pairedFixingStage(stage: PipelineStage): PipelineStage | null {
  const rl = reviewLevel(stage);
  if (rl !== null) return `fixing_${rl}` as PipelineStage;
  return null;
}

export class Coordinator {
  private readonly taskStore: TaskStore;

  constructor(private readonly config: AppConfig) {
    this.taskStore = new TaskStore(config.coordinatorDbPath);
  }

  async tick(): Promise<void> {
    const client = createGitHubClient(this.config);
    const issues = await listOpenIssues(client, this.config);
    const activeIssue = findActiveIssue(issues);

    console.log("tick", {
      openIssues: issues.length,
      activeIssue: activeIssue?.number ?? null
    });

    if (!activeIssue) {
      const nextIssue = pickNextTodoIssue(issues);
      if (!nextIssue) {
        console.log("tick: no todo issues available");
        return;
      }

      console.log("tick: selecting next issue", {
        issueNumber: nextIssue.number,
        title: nextIssue.title,
        labels: nextIssue.labels
      });

      checkoutBaseBranch(this.config);
      const branch = issueBranchName(nextIssue);
      ensureBranch(this.config, branch);

      await setPipelineStage(client, this.config, nextIssue, "in_dev");
      await addIssueComment(
        client,
        this.config,
        nextIssue,
        [
          "Status update: in_dev",
          "",
          "Coordinator selected this issue as the next pipeline item.",
          `Working branch: ${branch}`
        ].join("\n")
      );
      console.log("tick: moved issue to in_dev", { issueNumber: nextIssue.number });
      return;
    }

    const stage = activeIssue.labels
      .find((label) => label.startsWith("pipeline:"))
      ?.slice("pipeline:".length) as PipelineStage | undefined;
    if (!stage) return;

    const role = roleForStage(stage);
    if (!role) {
      console.log("tick: active issue has no runnable role", { issueNumber: activeIssue.number, stage });
      return;
    }

    console.log("tick: running agent", { issueNumber: activeIssue.number, stage, role });

    const branch = issueBranchName(activeIssue);
    ensureBranch(this.config, branch);

    // Build extra context: PR link + review summary for fix and self_fix stages
    let extraContext: string | undefined;
    const pr = await findOpenPullRequest(client, this.config, branch);
    extraContext = pr ? `Working branch: ${branch}\nPull request: ${pr.url}` : `Working branch: ${branch}`;

    if (role === "fix" || selfFixingLevel(stage) !== null) {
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

    const attempt = this.taskStore.nextAttempt(activeIssue.number, stage, role);
    const task = this.taskStore.createRunningTask(activeIssue.number, stage, role, attempt);
    const prompt = buildPrompt(role, stage, activeIssue, extraContext);

    let signal;
    try {
      const output = await runAgent(this.config, stage, prompt);
      signal = parseSignal(output);

      if (signal.type === "BLOCKED") {
        this.taskStore.markBlocked(task.id, signal, stage);
      } else if (signal.type === "FAILED") {
        this.taskStore.markFailed(task.id, signal.summary);
      } else {
        if (stage === "in_dev" || isFixingStage(stage)) {
          const commitMessage =
            stage === "in_dev"
              ? `feat(issue-${activeIssue.number}): ${activeIssue.title}`
              : `fix(issue-${activeIssue.number}): address review feedback`;

          commitAllChanges(this.config, commitMessage);
          pushBranch(this.config, branch);
          await ensurePullRequest(client, this.config, activeIssue, branch);
        }

        const next = transition(
          stage,
          signal,
          this.config.reviewLayers,
          fixingLoopCount,
          this.config.maxReviewFixLoops
        );

        if (next.nextStage === "done" && signal.outcome === "approved") {
          const prRef = await ensurePullRequest(client, this.config, activeIssue, branch);
          await mergePullRequest(client, this.config, prRef.number);
          checkoutBaseBranch(this.config);
        }

        this.taskStore.markSucceeded(task.id, signal);

        console.log("tick: received signal", {
          issueNumber: activeIssue.number,
          stage,
          role,
          signalType: signal.type,
          outcome: signal.outcome ?? null,
          nextStage: next.nextStage
        });

        if (signal.type !== "FAILED") {
          await addIssueComment(client, this.config, activeIssue, buildStageSummary(role, stage, signal));
        }
        await setPipelineStage(client, this.config, activeIssue, next.nextStage);
        console.log("tick: updated issue stage", { issueNumber: activeIssue.number, nextStage: next.nextStage });
        return;
      }
    } catch (error) {
      const errorSummary = error instanceof Error ? error.message : String(error);
      this.taskStore.markFailed(task.id, errorSummary);

      if (stage === "verifying" && /not mergeable/i.test(errorSummary)) {
        signal = {
          type: "VERIFY_COMPLETE" as const,
          outcome: "fail" as const,
          summary: `PR merge failed because it is not mergeable. Resolve branch conflicts and re-run verification. ${errorSummary}`
        };
      } else {
        if (attempt < this.config.agentMaxRetries) {
          await addIssueComment(
            client,
            this.config,
            activeIssue,
            buildRetrySummary(role, stage, attempt, this.config.agentMaxRetries, errorSummary)
          );
          console.log("tick: retry scheduled", {
            issueNumber: activeIssue.number,
            stage,
            role,
            attempts: attempt,
            maxRetries: this.config.agentMaxRetries
          });
          return;
        }

        signal = {
          type: "FAILED" as const,
          summary: `Stage failed after ${attempt} attempts. ${errorSummary}`
        };
        this.taskStore.markBlockedFromFailure(task.id, stage, errorSummary);
        await addIssueComment(
          client,
          this.config,
          activeIssue,
          buildBlockedFailureSummary(role, stage, attempt, this.config.agentMaxRetries, errorSummary)
        );
      }
    }

    const next = transition(
      stage,
      signal,
      this.config.reviewLayers,
      fixingLoopCount,
      this.config.maxReviewFixLoops
    );

    console.log("tick: received signal", {
      issueNumber: activeIssue.number,
      stage,
      role,
      signalType: signal.type,
      outcome: signal.outcome ?? null,
      nextStage: next.nextStage
    });

    if (signal.type !== "FAILED") {
      await addIssueComment(client, this.config, activeIssue, buildStageSummary(role, stage, signal));
    }
    await setPipelineStage(client, this.config, activeIssue, next.nextStage);
    console.log("tick: updated issue stage", { issueNumber: activeIssue.number, nextStage: next.nextStage });
  }
}
```

- [ ] **Step 2: Run the full test suite — all tests should pass**

```bash
cd /Users/rolex/Dev/workspace/ai/potts && npm test 2>&1
```

Expected: all tests pass, 0 failures.

- [ ] **Step 3: TypeScript build clean check**

```bash
cd /Users/rolex/Dev/workspace/ai/potts && npm run build 2>&1
```

Expected: no errors.

- [ ] **Step 4: Commit**

```bash
cd /Users/rolex/Dev/workspace/ai/potts && git add src/coordinator.ts && git commit -m "feat: coordinator queries fix loop count and routes to self_fixing when loops exhausted"
```

---

### Task 9: Reset blocked issues and smoke test

**Files:** none

- [ ] **Step 1: Create new GitHub labels for multi-level stages**

```bash
for label in review_1 fixing_1 self_fixing_1 review_2 fixing_2 self_fixing_2 review_3 fixing_3 self_fixing_3; do
  gh label create "pipeline:${label}" --repo bsyonline/potts-spaces --color fbca04 --description "Pipeline stage: ${label}" 2>/dev/null || true
done
```

- [ ] **Step 2: Reset the 3 blocked issues to todo**

```bash
for n in 1 2 3; do
  gh issue edit $n --repo bsyonline/potts-spaces --remove-label "pipeline:blocked" --add-label "pipeline:todo"
done
```

- [ ] **Step 3: Start coordinator and verify it picks up issue → in_dev → review_1 (not in_review)**

```bash
cd /Users/rolex/Dev/workspace/ai/potts && npm run dev 2>&1 | head -60
```

Expected: logs show `nextStage: "review_1"` after dev completes, not `"in_review"`.

- [ ] **Step 4: Verify label on GitHub**

```bash
gh issue view 1 --repo bsyonline/potts-spaces --json labels
```

Expected: contains `"pipeline:review_1"`.
