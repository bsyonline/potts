# Custom Agents & Extended Pipeline — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace fixed TOML-based agent config with a custom SQLite-backed agent system, extend the pipeline with brainstorm/design/plan pre-dev stages, and build full CRUD UI for managing agents and pipeline configuration.

**Architecture:** New stage names and 7 agent roles are established first, then a new `AgentStore` SQLite class handles all agent CRUD and resolution. The coordinator uses it for agent dispatch (override → pipeline_config → TOML fallback). IPC and UI layers are built on top.

**Tech Stack:** Node.js/TypeScript, `node:sqlite` (`DatabaseSync`), Electron, React, Vitest

---

## File Map

| Action | File | Purpose |
|---|---|---|
| Modify | `src/types.ts` | New `PipelineStage`, `AgentRole`, add `AgentDefinition` |
| Modify | `src/pipeline/state-machine.ts` | Rename helpers, new stage transitions |
| Modify | `src/runner/prompts.ts` | Update role string literals |
| Modify | `src/github/labels.ts` | Backward-compat stage alias normalization |
| **Create** | `src/storage/agent-store.ts` | `AgentStore` class — agents, pipeline_config, issue_agent_override tables |
| Modify | `src/runner/agent-runner.ts` | Accept `AgentDefinition`, load skills, build compound prompt |
| Modify | `src/coordinator.ts` | Stage name fixes, agent resolution, pre-dev stage handling |
| Modify | `src/coordinator-manager.ts` | Instantiate `AgentStore`, expose `getAgentStore()`, pass to `Coordinator` |
| Modify | `electron/ipc/ipc-types.ts` | New IPC channels, `AgentDefinition`, `SkillInfo` types |
| Modify | `electron/ipc/agents.ts` | Full rewrite: CRUD + pipeline config + skills scanner |
| Modify | `electron/ipc/issues.ts` | `toUiStatus()` for new stage names |
| Modify | `electron/main.ts` | Pass agent store to `registerAgentsHandler()` |
| Modify | `electron/preload.ts` | Expose new agent CRUD, pipeline config, skills, issue override IPC |
| Modify | `renderer/hooks/useIpc.ts` | New hooks: `useAgentStore`, `usePipelineConfig`, `useSkills` |
| Modify | `renderer/components/views/Misc.tsx` | Rewrite `AgentsView` with full CRUD; add pipeline config to `SettingsView` |
| Modify | `renderer/components/views/Issues.tsx` | Update `AgentTriggerPanel` — role-filtered agents + write override |
| **Create** | `tests/agent-store.test.ts` | Unit tests for `AgentStore` CRUD + resolution |
| Modify | `tests/state-machine.test.ts` | Update for new stage names |
| Modify | `tests/labels.test.ts` | Add backward-compat alias tests |
| Modify | `tests/task-store.test.ts` | Update hardcoded old stage names |

---

### Task 1: Pipeline stage types + state machine

**Files:**
- Modify: `src/types.ts`
- Modify: `src/pipeline/state-machine.ts`
- Modify: `src/runner/prompts.ts`
- Modify: `tests/state-machine.test.ts`

- [ ] **Step 1: Write failing tests for new stage names**

Add to `tests/state-machine.test.ts` — these will fail until implementation:

```typescript
it("fixLevel extracts level from fix_N stages", () => {
  expect(fixLevel("fix_1")).toBe(1);
  expect(fixLevel("fix_3")).toBe(3);
  expect(fixLevel("review_1")).toBeNull();
  expect(fixLevel("fixing_1")).toBeNull(); // old name is not recognized
});

it("selfFixLevel extracts level from self_fix_N stages", () => {
  expect(selfFixLevel("self_fix_1")).toBe(1);
  expect(selfFixLevel("self_fix_2")).toBe(2);
  expect(selfFixLevel("self_fixing_1")).toBeNull(); // old name is not recognized
});

it("roleForStage maps all new stage names", () => {
  expect(roleForStage("brainstorm")).toBe("brainstormer");
  expect(roleForStage("design")).toBe("designer");
  expect(roleForStage("plan")).toBe("planner");
  expect(roleForStage("dev")).toBe("developer");
  expect(roleForStage("review_1")).toBe("reviewer");
  expect(roleForStage("fix_1")).toBe("fixer");
  expect(roleForStage("self_fix_1")).toBe("reviewer");
  expect(roleForStage("verify")).toBe("verifier");
  expect(roleForStage("blocked")).toBeNull();
  expect(roleForStage("todo")).toBeNull();
});

it("transition: brainstorm → design → plan → dev", () => {
  const sig = { type: "BRAINSTORM_COMPLETE" as const, summary: "done" };
  expect(transition("brainstorm", sig, 1).nextStage).toBe("design");
  const sig2 = { type: "DESIGN_COMPLETE" as const, summary: "done" };
  expect(transition("design", sig2, 1).nextStage).toBe("plan");
  const sig3 = { type: "PLAN_COMPLETE" as const, summary: "done" };
  expect(transition("plan", sig3, 1).nextStage).toBe("dev");
});

it("transition: dev → review_1", () => {
  const sig = { type: "DEV_COMPLETE" as const, summary: "done" };
  expect(transition("dev", sig, 1).nextStage).toBe("review_1");
});

it("transition: review needs_changes → fix_N", () => {
  const sig = { type: "REVIEW_COMPLETE" as const, outcome: "needs_changes" as const, summary: "issues" };
  expect(transition("review_1", sig, 1, 0, 3).nextStage).toBe("fix_1");
});

it("transition: fix_N → review_N", () => {
  const sig = { type: "FIX_REVIEW_COMPLETE" as const, summary: "fixed" };
  expect(transition("fix_1", sig, 1).nextStage).toBe("review_1");
});

it("transition: review approved last layer → done", () => {
  const sig = { type: "REVIEW_COMPLETE" as const, outcome: "approved" as const, summary: "lgtm" };
  expect(transition("review_1", sig, 1).nextStage).toBe("done");
});
```

- [ ] **Step 2: Run tests to confirm they fail**

```bash
cd /Users/rolex/Dev/workspace/ai/potts && npx vitest run tests/state-machine.test.ts
```

Expected: failures for `fixLevel`, `selfFixLevel`, new `roleForStage` assertions.

- [ ] **Step 3: Update `src/types.ts`**

Replace entire file:

```typescript
type ReviewLevel = 1 | 2 | 3;

export type PipelineStage =
  | "todo"
  | "brainstorm"
  | "design"
  | "plan"
  | "dev"
  | `review_${ReviewLevel}`
  | `fix_${ReviewLevel}`
  | `self_fix_${ReviewLevel}`
  | "verify"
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

- [ ] **Step 4: Update `src/pipeline/state-machine.ts`**

Replace entire file:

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

export function fixLevel(stage: PipelineStage): number | null {
  const m = (stage as string).match(/^fix_(\d+)$/);
  return m ? parseInt(m[1], 10) : null;
}

export function selfFixLevel(stage: PipelineStage): number | null {
  const m = (stage as string).match(/^self_fix_(\d+)$/);
  return m ? parseInt(m[1], 10) : null;
}

export function roleForStage(stage: PipelineStage): AgentRole | null {
  if (stage === "brainstorm") return "brainstormer";
  if (stage === "design") return "designer";
  if (stage === "plan") return "planner";
  if (stage === "dev") return "developer";
  if (stage === "verify") return "verifier";
  if (reviewLevel(stage) !== null) return "reviewer";
  if (fixLevel(stage) !== null) return "fixer";
  if (selfFixLevel(stage) !== null) return "reviewer";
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

  if (stage === "brainstorm") return { nextStage: "design",  nextRole: "designer", summaryStatus: "progress" };
  if (stage === "design")     return { nextStage: "plan",    nextRole: "planner",  summaryStatus: "progress" };
  if (stage === "plan")       return { nextStage: "dev",     nextRole: "developer",summaryStatus: "progress" };

  const rl = reviewLevel(stage);
  if (rl !== null) {
    if (signal.outcome === "needs_changes") {
      return fixingLoopCount >= maxReviewFixLoops
        ? { nextStage: `self_fix_${rl}` as PipelineStage, nextRole: "reviewer", summaryStatus: "progress" }
        : { nextStage: `fix_${rl}` as PipelineStage,      nextRole: "fixer",    summaryStatus: "progress" };
    }
    if (signal.outcome !== "approved") {
      throw new Error(`review_${rl} received unexpected outcome: ${signal.outcome ?? "(none)"}`);
    }
    return rl < reviewLayers
      ? { nextStage: `review_${rl + 1}` as PipelineStage, nextRole: "reviewer", summaryStatus: "progress" }
      : { nextStage: "done", nextRole: null, summaryStatus: "completed" };
  }

  const fl = fixLevel(stage);
  if (fl !== null) {
    return { nextStage: `review_${fl}` as PipelineStage, nextRole: "reviewer", summaryStatus: "progress" };
  }

  const sfl = selfFixLevel(stage);
  if (sfl !== null) {
    return sfl < reviewLayers
      ? { nextStage: `review_${sfl + 1}` as PipelineStage, nextRole: "reviewer", summaryStatus: "progress" }
      : { nextStage: "done", nextRole: null, summaryStatus: "completed" };
  }

  switch (stage) {
    case "dev":
      return { nextStage: "review_1", nextRole: "reviewer", summaryStatus: "progress" };
    case "verify":
      return signal.outcome === "pass"
        ? { nextStage: "done",   nextRole: null,    summaryStatus: "completed" }
        : { nextStage: "fix_1",  nextRole: "fixer", summaryStatus: "progress" };
    default:
      throw new Error(`unsupported transition from ${stage}`);
  }
}
```

- [ ] **Step 5: Update `src/runner/prompts.ts`** — change role string literals

Replace the role checks:
- `role === "dev"` → `role === "developer"`
- `role === "review"` → `role === "reviewer"`
- `role === "fix"` → `role === "fixer"`
- Also update the import: `selfFixingLevel` → `selfFixLevel`

Full file after changes:

```typescript
import type { AgentRole, IssueRef, PipelineStage } from "../types.js";
import { selfFixLevel } from "../pipeline/state-machine.js";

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

  if (selfFixLevel(stage) !== null) {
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
      'Otherwise use: ```signal\n{"type":"FIX_REVIEW_COMPLETE","summary":"..."}\n```'
    ].join("\n");
  }

  // verifier (default)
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

- [ ] **Step 6: Update existing state-machine tests** to use new names

In `tests/state-machine.test.ts`, update the old tests:
- `fixingLevel("fixing_1")` → `fixLevel("fix_1")`
- `selfFixingLevel("self_fixing_1")` → `selfFixLevel("self_fix_1")`
- `roleForStage("in_dev")` → `roleForStage("dev")`
- `roleForStage("verifying")` → `roleForStage("verify")`
- `roleForStage("fixing_1")` → `roleForStage("fix_1")`
- `roleForStage("self_fixing_1")` → `roleForStage("self_fix_1")`
- Old `fixingLevel`/`selfFixingLevel` import → `fixLevel`/`selfFixLevel`
- Old transition case `"in_dev"` → `"dev"`
- Role strings in `StageAction.nextRole`: `"review"` → `"reviewer"`, `"fix"` → `"fixer"`

- [ ] **Step 7: Run tests**

```bash
cd /Users/rolex/Dev/workspace/ai/potts && npx vitest run tests/state-machine.test.ts
```

Expected: all pass.

- [ ] **Step 8: Commit**

```bash
git add src/types.ts src/pipeline/state-machine.ts src/runner/prompts.ts tests/state-machine.test.ts
git commit -m "feat: rename pipeline stages (in_dev→dev, fixing_N→fix_N) and expand AgentRole to 7 roles"
```

---

### Task 2: Backward-compat label normalization

**Files:**
- Modify: `src/github/labels.ts`
- Modify: `tests/labels.test.ts`

- [ ] **Step 1: Write failing tests**

Add to `tests/labels.test.ts`:

```typescript
it("normalizes old stage names to new names", () => {
  expect(readPipelineStage(["pipeline:in_dev"])).toBe("dev");
  expect(readPipelineStage(["pipeline:verifying"])).toBe("verify");
  expect(readPipelineStage(["pipeline:fixing_1"])).toBe("fix_1");
  expect(readPipelineStage(["pipeline:fixing_3"])).toBe("fix_3");
  expect(readPipelineStage(["pipeline:self_fixing_1"])).toBe("self_fix_1");
  expect(readPipelineStage(["pipeline:self_fixing_2"])).toBe("self_fix_2");
});

it("passes new stage names through unchanged", () => {
  expect(readPipelineStage(["pipeline:dev"])).toBe("dev");
  expect(readPipelineStage(["pipeline:fix_1"])).toBe("fix_1");
  expect(readPipelineStage(["pipeline:self_fix_1"])).toBe("self_fix_1");
  expect(readPipelineStage(["pipeline:verify"])).toBe("verify");
  expect(readPipelineStage(["pipeline:brainstorm"])).toBe("brainstorm");
});
```

- [ ] **Step 2: Run to confirm failure**

```bash
cd /Users/rolex/Dev/workspace/ai/potts && npx vitest run tests/labels.test.ts
```

Expected: normalization tests fail.

- [ ] **Step 3: Update `src/github/labels.ts`**

Replace `readPipelineStage`:

```typescript
import type { PipelineStage } from "../types.js";

export const PIPELINE_PREFIX = "pipeline:";
export const PRIORITY_PREFIX = "priority:";

const STAGE_ALIASES: Record<string, string> = {
  in_dev:         "dev",
  verifying:      "verify",
  fixing_1:       "fix_1",
  fixing_2:       "fix_2",
  fixing_3:       "fix_3",
  self_fixing_1:  "self_fix_1",
  self_fixing_2:  "self_fix_2",
  self_fixing_3:  "self_fix_3",
};

export function pipelineLabel(stage: PipelineStage): string {
  return `${PIPELINE_PREFIX}${stage}`;
}

export function isPipelineLabel(label: string): boolean {
  return label.startsWith(PIPELINE_PREFIX);
}

export function readPipelineStage(labels: string[]): PipelineStage | null {
  const stageLabel = labels.find(isPipelineLabel);
  if (!stageLabel) return null;
  const raw = stageLabel.slice(PIPELINE_PREFIX.length);
  return (STAGE_ALIASES[raw] ?? raw) as PipelineStage;
}

export function readPriorityRank(labels: string[]): number {
  if (labels.includes(`${PRIORITY_PREFIX}high`)) return 3;
  if (labels.includes(`${PRIORITY_PREFIX}medium`)) return 2;
  if (labels.includes(`${PRIORITY_PREFIX}low`)) return 1;
  return 0;
}
```

- [ ] **Step 4: Update the existing label test** that checks `"fixing_1"` → it now returns `"fix_1"`:

In `tests/labels.test.ts`, change:
```typescript
// Before:
expect(readPipelineStage(["priority:high", "pipeline:fixing_1"])).toBe("fixing_1");
// After:
expect(readPipelineStage(["priority:high", "pipeline:fixing_1"])).toBe("fix_1");
```

- [ ] **Step 5: Run tests**

```bash
cd /Users/rolex/Dev/workspace/ai/potts && npx vitest run tests/labels.test.ts
```

Expected: all pass.

- [ ] **Step 6: Commit**

```bash
git add src/github/labels.ts tests/labels.test.ts
git commit -m "feat: normalize legacy pipeline stage names in label reader"
```

---

### Task 3: AgentStore — new SQLite class

**Files:**
- Create: `src/storage/agent-store.ts`
- Create: `tests/agent-store.test.ts`

- [ ] **Step 1: Write failing tests in `tests/agent-store.test.ts`**

```typescript
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { AgentStore } from "../src/storage/agent-store.js";

function makeTmp() {
  return join(mkdtempSync(join(tmpdir(), "potts-agent-store-")), "agents.sqlite");
}

describe("AgentStore CRUD", () => {
  it("creates and retrieves an agent", () => {
    const store = new AgentStore(makeTmp());
    const agent = store.createAgent({
      id: "a1",
      name: "Alice",
      role: "developer",
      model: "claude-sonnet-4-6",
      skills: [],
    });
    expect(agent.id).toBe("a1");
    expect(agent.name).toBe("Alice");
    expect(store.getAgent("a1")?.name).toBe("Alice");
  });

  it("updates an agent", () => {
    const store = new AgentStore(makeTmp());
    store.createAgent({ id: "a2", name: "Bob", role: "reviewer", skills: [] });
    const updated = store.updateAgent("a2", { name: "Robert", prompt: "Be strict." });
    expect(updated?.name).toBe("Robert");
    expect(updated?.prompt).toBe("Be strict.");
    expect(store.getAgent("a2")?.prompt).toBe("Be strict.");
  });

  it("deletes an agent", () => {
    const store = new AgentStore(makeTmp());
    store.createAgent({ id: "a3", name: "Carol", role: "fixer", skills: [] });
    expect(store.deleteAgent("a3")).toBe(true);
    expect(store.getAgent("a3")).toBeNull();
    expect(store.deleteAgent("a3")).toBe(false);
  });

  it("lists agents in creation order", () => {
    const store = new AgentStore(makeTmp());
    store.createAgent({ id: "b1", name: "First",  role: "developer", skills: [] });
    store.createAgent({ id: "b2", name: "Second", role: "reviewer",  skills: [] });
    const list = store.listAgents();
    expect(list.map(a => a.name)).toEqual(["First", "Second"]);
  });

  it("stores and retrieves skills as array", () => {
    const store = new AgentStore(makeTmp());
    store.createAgent({ id: "c1", name: "Dev", role: "developer", skills: ["/path/to/skill.md"] });
    expect(store.getAgent("c1")?.skills).toEqual(["/path/to/skill.md"]);
  });
});

describe("AgentStore pipeline_config", () => {
  it("sets and retrieves pipeline config", () => {
    const store = new AgentStore(makeTmp());
    store.createAgent({ id: "d1", name: "Dev", role: "developer", skills: [] });
    store.setPipelineConfig("proj-1", "dev", "d1");
    const configs = store.getPipelineConfig("proj-1");
    expect(configs).toHaveLength(1);
    expect(configs[0]).toEqual({ stage: "dev", agentId: "d1", enabled: true });
  });

  it("overwrites existing pipeline config entry", () => {
    const store = new AgentStore(makeTmp());
    store.createAgent({ id: "e1", name: "Dev1", role: "developer", skills: [] });
    store.createAgent({ id: "e2", name: "Dev2", role: "developer", skills: [] });
    store.setPipelineConfig("proj-2", "dev", "e1");
    store.setPipelineConfig("proj-2", "dev", "e2");
    const configs = store.getPipelineConfig("proj-2");
    expect(configs[0].agentId).toBe("e2");
  });
});

describe("AgentStore issue_agent_override", () => {
  it("sets and retrieves issue agent override", () => {
    const store = new AgentStore(makeTmp());
    store.createAgent({ id: "f1", name: "Specialist", role: "reviewer", skills: [] });
    store.setIssueAgentOverride("proj-1", 42, "review_1", "f1");
    const agent = store.getIssueAgentOverride("proj-1", 42, "review_1");
    expect(agent?.id).toBe("f1");
  });
});

describe("AgentStore.resolveAgent", () => {
  it("resolves via issue override first", () => {
    const store = new AgentStore(makeTmp());
    store.createAgent({ id: "g1", name: "Default", role: "reviewer", skills: [] });
    store.createAgent({ id: "g2", name: "Override", role: "reviewer", skills: [] });
    store.setPipelineConfig("proj-1", "review_1", "g1");
    store.setIssueAgentOverride("proj-1", 5, "review_1", "g2");
    expect(store.resolveAgent("proj-1", 5, "review_1")?.id).toBe("g2");
  });

  it("falls back to pipeline_config when no override", () => {
    const store = new AgentStore(makeTmp());
    store.createAgent({ id: "h1", name: "Pipeline", role: "developer", skills: [] });
    store.setPipelineConfig("proj-1", "dev", "h1");
    expect(store.resolveAgent("proj-1", 99, "dev")?.id).toBe("h1");
  });

  it("returns null when no agent configured", () => {
    const store = new AgentStore(makeTmp());
    expect(store.resolveAgent("proj-1", 1, "dev")).toBeNull();
  });
});
```

- [ ] **Step 2: Run tests to confirm they fail**

```bash
cd /Users/rolex/Dev/workspace/ai/potts && npx vitest run tests/agent-store.test.ts
```

Expected: import error — `agent-store.ts` does not exist yet.

- [ ] **Step 3: Create `src/storage/agent-store.ts`**

```typescript
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

export interface AgentDefinition {
  id: string;
  name: string;
  role: string;
  model?: string;
  backend?: string;
  command?: string;
  prompt?: string;
  skills: string[];
  createdAt: number;
}

type AgentRow = {
  id: string;
  name: string;
  role: string;
  model: string | null;
  backend: string | null;
  command: string | null;
  prompt: string | null;
  skills: string;
  created_at: number;
};

export class AgentStore {
  private readonly db: DatabaseSync;

  constructor(dbPath: string) {
    if (dbPath !== ":memory:") {
      mkdirSync(dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS agents (
        id          TEXT PRIMARY KEY,
        name        TEXT NOT NULL,
        role        TEXT NOT NULL,
        model       TEXT,
        backend     TEXT,
        command     TEXT,
        prompt      TEXT,
        skills      TEXT NOT NULL DEFAULT '[]',
        created_at  INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS pipeline_config (
        project_id  TEXT NOT NULL,
        stage       TEXT NOT NULL,
        agent_id    TEXT REFERENCES agents(id) ON DELETE SET NULL,
        enabled     INTEGER NOT NULL DEFAULT 1,
        PRIMARY KEY (project_id, stage)
      );
      CREATE TABLE IF NOT EXISTS issue_agent_override (
        project_id   TEXT NOT NULL,
        issue_number INTEGER NOT NULL,
        stage        TEXT NOT NULL,
        agent_id     TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
        PRIMARY KEY (project_id, issue_number, stage)
      );
    `);
  }

  private rowToAgent(row: AgentRow): AgentDefinition {
    return {
      id: row.id,
      name: row.name,
      role: row.role,
      model:    row.model    ?? undefined,
      backend:  row.backend  ?? undefined,
      command:  row.command  ?? undefined,
      prompt:   row.prompt   ?? undefined,
      skills:   JSON.parse(row.skills) as string[],
      createdAt: row.created_at,
    };
  }

  listAgents(): AgentDefinition[] {
    return (this.db.prepare("SELECT * FROM agents ORDER BY created_at ASC").all() as AgentRow[])
      .map((r) => this.rowToAgent(r));
  }

  getAgent(id: string): AgentDefinition | null {
    const row = this.db.prepare("SELECT * FROM agents WHERE id = ?").get(id) as AgentRow | undefined;
    return row ? this.rowToAgent(row) : null;
  }

  createAgent(agent: Omit<AgentDefinition, "createdAt">): AgentDefinition {
    const now = Date.now();
    this.db.prepare(
      `INSERT INTO agents (id, name, role, model, backend, command, prompt, skills, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      agent.id, agent.name, agent.role,
      agent.model ?? null, agent.backend ?? null, agent.command ?? null, agent.prompt ?? null,
      JSON.stringify(agent.skills),
      now
    );
    return { ...agent, createdAt: now };
  }

  updateAgent(id: string, patch: Partial<Omit<AgentDefinition, "id" | "createdAt">>): AgentDefinition | null {
    const existing = this.getAgent(id);
    if (!existing) return null;
    const merged = { ...existing, ...patch };
    this.db.prepare(
      `UPDATE agents SET name = ?, role = ?, model = ?, backend = ?, command = ?, prompt = ?, skills = ? WHERE id = ?`
    ).run(
      merged.name, merged.role,
      merged.model ?? null, merged.backend ?? null, merged.command ?? null, merged.prompt ?? null,
      JSON.stringify(merged.skills),
      id
    );
    return merged;
  }

  deleteAgent(id: string): boolean {
    const result = this.db.prepare("DELETE FROM agents WHERE id = ?").run(id);
    return (result.changes as number) > 0;
  }

  getPipelineConfig(projectId: string): Array<{ stage: string; agentId: string | null; enabled: boolean }> {
    type Row = { stage: string; agent_id: string | null; enabled: number };
    return (this.db.prepare(
      "SELECT stage, agent_id, enabled FROM pipeline_config WHERE project_id = ? ORDER BY stage"
    ).all(projectId) as Row[]).map((r) => ({
      stage: r.stage,
      agentId: r.agent_id,
      enabled: r.enabled === 1,
    }));
  }

  setPipelineConfig(projectId: string, stage: string, agentId: string | null): void {
    this.db.prepare(
      `INSERT INTO pipeline_config (project_id, stage, agent_id, enabled) VALUES (?, ?, ?, 1)
       ON CONFLICT(project_id, stage) DO UPDATE SET agent_id = excluded.agent_id`
    ).run(projectId, stage, agentId);
  }

  getIssueAgentOverride(projectId: string, issueNumber: number, stage: string): AgentDefinition | null {
    const row = this.db.prepare(
      `SELECT a.* FROM agents a
       JOIN issue_agent_override o ON a.id = o.agent_id
       WHERE o.project_id = ? AND o.issue_number = ? AND o.stage = ?`
    ).get(projectId, issueNumber, stage) as AgentRow | undefined;
    return row ? this.rowToAgent(row) : null;
  }

  setIssueAgentOverride(projectId: string, issueNumber: number, stage: string, agentId: string): void {
    this.db.prepare(
      `INSERT INTO issue_agent_override (project_id, issue_number, stage, agent_id) VALUES (?, ?, ?, ?)
       ON CONFLICT(project_id, issue_number, stage) DO UPDATE SET agent_id = excluded.agent_id`
    ).run(projectId, issueNumber, stage, agentId);
  }

  /** Resolution order: issue override → pipeline_config → null */
  resolveAgent(projectId: string, issueNumber: number, stage: string): AgentDefinition | null {
    const override = this.getIssueAgentOverride(projectId, issueNumber, stage);
    if (override) return override;

    const row = this.db.prepare(
      `SELECT a.* FROM agents a
       JOIN pipeline_config pc ON a.id = pc.agent_id
       WHERE pc.project_id = ? AND pc.stage = ? AND pc.enabled = 1`
    ).get(projectId, stage) as AgentRow | undefined;
    return row ? this.rowToAgent(row) : null;
  }
}
```

- [ ] **Step 4: Run tests**

```bash
cd /Users/rolex/Dev/workspace/ai/potts && npx vitest run tests/agent-store.test.ts
```

Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add src/storage/agent-store.ts tests/agent-store.test.ts
git commit -m "feat: add AgentStore SQLite class with CRUD, pipeline_config, and issue_agent_override"
```

---

### Task 4: Agent runner — AgentDefinition + skills injection

**Files:**
- Modify: `src/runner/agent-runner.ts`

- [ ] **Step 1: Update `src/runner/agent-runner.ts`**

Replace entire file:

```typescript
import { readFileSync } from "node:fs";
import { spawn } from "node:child_process";
import type { AppConfig } from "../config.js";
import type { PipelineStage } from "../types.js";
import type { AgentDefinition } from "../storage/agent-store.js";
import { fixLevel, reviewLevel, selfFixLevel } from "../pipeline/state-machine.js";

function commandForStage(config: AppConfig, stage: PipelineStage): string {
  const rl = reviewLevel(stage);
  if (rl !== null) return config.reviewCommands[rl - 1];

  const fl = fixLevel(stage);
  if (fl !== null) return config.fixCommands[fl - 1];

  const sfl = selfFixLevel(stage);
  if (sfl !== null) return config.reviewCommands[sfl - 1];

  switch (stage) {
    case "dev":
    case "brainstorm":
    case "design":
    case "plan":
      return config.devCommand;
    case "verify":
      return config.verifyCommand;
    default:
      throw new Error(`no agent command for stage: ${stage}`);
  }
}

function loadSkills(skillPaths: string[]): string {
  const parts: string[] = [];
  for (const p of skillPaths) {
    try {
      parts.push(readFileSync(p, "utf8"));
    } catch {
      console.warn(`[potts] skill not found, skipping: ${p}`);
    }
  }
  return parts.join("\n---\n");
}

export async function runAgent(
  config: AppConfig,
  stage: PipelineStage,
  taskPrompt: string,
  agent?: AgentDefinition
): Promise<string> {
  const command = agent?.command ?? commandForStage(config, stage);

  const parts: string[] = [];
  if (agent?.skills?.length) {
    const skillContent = loadSkills(agent.skills);
    if (skillContent) parts.push(skillContent);
  }
  if (agent?.prompt) parts.push(agent.prompt);
  parts.push(taskPrompt);
  const fullPrompt = parts.join("\n---\n");

  const shell = process.env.SHELL || "/bin/zsh";

  return await new Promise((resolve, reject) => {
    const child = spawn(command, {
      cwd: config.workspacePath,
      shell,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, AGENT_PROMPT: fullPrompt }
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

- [ ] **Step 2: Run all tests to confirm no regressions**

```bash
cd /Users/rolex/Dev/workspace/ai/potts && npx vitest run
```

Expected: all pass (agent-runner has no unit tests; the change is additive — existing callers pass no `agent` arg and get legacy behavior).

- [ ] **Step 3: Commit**

```bash
git add src/runner/agent-runner.ts
git commit -m "feat: agent-runner accepts AgentDefinition; injects skills and custom prompt before task prompt"
```

---

### Task 5: Coordinator — stage name fixes + agent resolution + pre-dev stages

**Files:**
- Modify: `src/coordinator.ts`
- Modify: `src/coordinator-manager.ts`
- Modify: `tests/task-store.test.ts` (old stage name strings)

- [ ] **Step 1: Update `tests/task-store.test.ts`** — fix old stage name strings

In the existing tests, replace:
- `"fixing_1"` → `"fix_1"` (stage string)
- `"in_dev"` → `"dev"` (stage string)

The role strings in task-store tests use `"fix"`, `"dev"` etc. — these are now `"fixer"`, `"developer"` in the updated `AgentRole` type but the task store stores them as raw TEXT so the strings can stay as any value. However, `AgentRole` type no longer has `"fix"` or `"dev"`, so the test type annotations need updating. Change role arguments to new values:
- `"fix"` → `"fixer"`
- `"dev"` → `"developer"`

```bash
cd /Users/rolex/Dev/workspace/ai/potts && npx vitest run tests/task-store.test.ts
```

Expected: all pass.

- [ ] **Step 2: Update `src/coordinator.ts`** — stage name references

Replace all occurrences:
- `"in_dev"` → `"dev"` (both in comments and code, 3 places: tick(), runActiveIssue(), tickForIssue())
- `fixingLevel` → `fixLevel` (import and usage)
- `selfFixingLevel` → `selfFixLevel` (import and usage)
- `"fixing_${rl}"` → `"fix_${rl}"` in `pairedFixingStage()`

Key changes to `coordinator.ts`:

In imports at top:
```typescript
import { fixLevel, reviewLevel, roleForStage, selfFixLevel, transition } from "./pipeline/state-machine.js";
import type { AgentDefinition } from "./storage/agent-store.js";
import type { AgentStore } from "./storage/agent-store.js";
```

Update constructor signature:
```typescript
constructor(
  private readonly projectId: string,
  private readonly config: AppConfig,
  private readonly agentStore: AgentStore | null,
  private readonly onEvent?: (event: CoordinatorEvent) => void
) {
  this.taskStore = new TaskStore(config.coordinatorDbPath);
}
```

Update `isFixingStage()`:
```typescript
function isFixingStage(stage: PipelineStage): boolean {
  return fixLevel(stage) !== null || selfFixLevel(stage) !== null;
}
```

Update `pairedFixingStage()`:
```typescript
function pairedFixingStage(stage: PipelineStage): PipelineStage | null {
  const rl = reviewLevel(stage);
  if (rl !== null) return `fix_${rl}` as PipelineStage;
  return null;
}
```

In `tick()`, change `"in_dev"` → first enabled stage:
```typescript
const firstStage = this.resolveFirstStage();
await setPipelineStage(client, this.config, nextIssue, firstStage);
await addIssueComment(client, this.config, nextIssue, [
  `Status update: ${firstStage}`,
  "",
  "Coordinator selected this issue as the next pipeline item.",
  `Working branch: ${branch}`
].join("\n"));
this.onEvent?.({ type: "stage-changed", issueNumber: nextIssue.number, from: stage ?? "todo", to: firstStage });
```

Add `resolveFirstStage()` method:
```typescript
private resolveFirstStage(): PipelineStage {
  if (!this.agentStore) return "dev";
  const predev: PipelineStage[] = ["brainstorm", "design", "plan"];
  const configs = this.agentStore.getPipelineConfig(this.projectId);
  for (const s of predev) {
    const cfg = configs.find(c => c.stage === s);
    if (cfg?.enabled && cfg.agentId) return s;
  }
  return "dev";
}
```

Add `skipUnassignedPredev()` method:
```typescript
private skipUnassignedPredev(nextStage: PipelineStage): PipelineStage {
  if (!this.agentStore) return nextStage;
  const predev: PipelineStage[] = ["brainstorm", "design", "plan"];
  const idx = predev.indexOf(nextStage);
  if (idx === -1) return nextStage; // not a pre-dev stage
  const configs = this.agentStore.getPipelineConfig(this.projectId);
  for (let i = idx; i < predev.length; i++) {
    const cfg = configs.find(c => c.stage === predev[i]);
    if (cfg?.enabled && cfg.agentId) return predev[i];
  }
  return "dev";
}
```

In `runActiveIssue()`, add agent resolution and use `skipUnassignedPredev()`:

After computing `role`, add:
```typescript
const agentDef = this.agentStore?.resolveAgent(this.projectId, activeIssue.number, stage) ?? undefined;
```

Change `runAgent` call:
```typescript
const output = await runAgent(this.config, stage, prompt, agentDef);
```

After computing `next` from `transition()`, apply the skip logic:
```typescript
const actualNextStage = this.skipUnassignedPredev(next.nextStage);
```
And use `actualNextStage` in `setPipelineStage` and `onEvent`.

For pre-dev stages, write output file and commit. After the agent succeeds and before `transition()`:
```typescript
if (stage === "brainstorm" || stage === "design" || stage === "plan") {
  const outFile = `docs/${stage}.md`;
  const { writeFileSync, mkdirSync } = await import("node:fs");
  const { join } = await import("node:path");
  mkdirSync(join(this.config.workspacePath, "docs"), { recursive: true });
  writeFileSync(join(this.config.workspacePath, outFile), output, "utf8");
  commitAllChanges(this.config, `docs(issue-${activeIssue.number}): add ${stage} document`);
}
```

In `tickForIssue()`, replace `"in_dev"` → `"dev"`:
```typescript
await setPipelineStage(client, this.config, issue, "dev");
await addIssueComment(client, this.config, issue, [
  "Status update: dev",
  "",
  "Manually triggered dev stage.",
  `Working branch: ${branch}`,
].join("\n"));
this.onEvent?.({ type: "stage-changed", issueNumber, from: stage ?? "todo", to: "dev" });
```

Also in `tickForIssue()`, the `selfFixingLevel(stage)` reference → `selfFixLevel(stage)`.

- [ ] **Step 3: Update `src/coordinator-manager.ts`** — add AgentStore

Add import:
```typescript
import { AgentStore } from './storage/agent-store.js'
import { resolve } from 'node:path'
```

Add field and initialize in constructor:
```typescript
private readonly agentStore: AgentStore

constructor(private readonly projects: ProjectConfig[]) {
  this.agentStore = new AgentStore(resolve(process.cwd(), '.potts/agents.sqlite'))
  for (const p of projects) {
    const taskStore = new TaskStore(p.coordinatorDbPath)
    const coordinator = new Coordinator(p.id, p, this.agentStore, (event) => {
      this.emit(p.id, event)
    })
    this.entries.set(p.id, { config: p, coordinator, taskStore, running: false, ticking: false, manualBusy: false })
  }
}
```

Update `addProject()` similarly:
```typescript
addProject(config: ProjectConfig): void {
  if (this.entries.has(config.id)) return
  const taskStore = new TaskStore(config.coordinatorDbPath)
  const coordinator = new Coordinator(config.id, config, this.agentStore, (event) => {
    this.emit(config.id, event)
  })
  this.entries.set(config.id, { config, coordinator, taskStore, running: false, ticking: false, manualBusy: false })
}
```

Update `reloadProjectConfig()`:
```typescript
entry.coordinator = new Coordinator(projectId, updated, this.agentStore, (event) => {
  this.emit(projectId, event)
})
```

Add accessor:
```typescript
getAgentStore(): AgentStore {
  return this.agentStore
}
```

- [ ] **Step 4: Run all tests**

```bash
cd /Users/rolex/Dev/workspace/ai/potts && npx vitest run
```

Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add src/coordinator.ts src/coordinator-manager.ts tests/task-store.test.ts
git commit -m "feat: coordinator uses new stage names, agent resolution, and pre-dev stage support"
```

---

### Task 6: IPC types + agent handler

**Files:**
- Modify: `electron/ipc/ipc-types.ts`
- Modify: `electron/ipc/agents.ts`
- Modify: `electron/ipc/issues.ts`
- Modify: `electron/main.ts`

- [ ] **Step 1: Update `electron/ipc/ipc-types.ts`**

Add new channels to `IPC` object:
```typescript
export const IPC = {
  // existing channels...
  GET_PROJECTS:         'potts:get-projects',
  GET_ISSUES:           'potts:get-issues',
  GET_TASKS:            'potts:get-tasks',
  GET_DIFF:             'potts:get-diff',
  GET_SETTINGS:         'potts:get-settings',
  UPDATE_SETTINGS:      'potts:update-settings',
  START_PROJECT:        'potts:start-project',
  STOP_PROJECT:         'potts:stop-project',
  WINDOW_CONTROL:       'potts:window-control',
  ADD_PROJECT:          'potts:add-project',
  DELETE_PROJECT:       'potts:delete-project',
  TRIGGER_MANUAL_STEP:  'potts:trigger-manual-step',

  // Agent CRUD (replaces old GET_AGENTS / UPDATE_AGENTS)
  GET_AGENTS:           'potts:get-agents',
  CREATE_AGENT:         'potts:create-agent',
  UPDATE_AGENT:         'potts:update-agent',
  DELETE_AGENT:         'potts:delete-agent',

  // Pipeline config
  GET_PIPELINE_CONFIG:  'potts:get-pipeline-config',
  SET_PIPELINE_CONFIG:  'potts:set-pipeline-config',

  // Issue agent override (manual trigger)
  SET_ISSUE_AGENT:      'potts:set-issue-agent',

  // Skills scanner
  LIST_SKILLS:          'potts:list-skills',

  // Push events
  TICK:                 'potts:tick',
  STAGE_CHANGED:        'potts:stage-changed',
} as const
```

Add new types (replace old `AGENT_ROLES`, `AgentRole`, `AgentRoleConfig`, `AgentsConfig`):
```typescript
export const AGENT_ROLES_NEW = [
  'developer', 'reviewer', 'fixer', 'verifier',
  'brainstormer', 'designer', 'planner'
] as const
export type AgentRoleNew = typeof AGENT_ROLES_NEW[number]

export interface AgentDefinition {
  id: string
  name: string
  role: AgentRoleNew
  model?: string
  backend?: string
  command?: string
  prompt?: string
  skills: string[]   // absolute file paths
}

export interface SkillInfo {
  id: string         // slug from filename
  name: string       // display name
  path: string       // absolute path
}

export interface PipelineStageConfig {
  stage: string
  agentId: string | null
  enabled: boolean
}
```

Keep `AGENT_ROLES`, `AgentRole`, `AgentRoleConfig`, `AgentsConfig` as deprecated types (don't delete yet — the settings handler still uses them until Task 9 cleanup). Mark with `// @deprecated`:
```typescript
/** @deprecated — use AgentDefinition */
export const AGENT_ROLES = ['dev', 'review_1', 'review_2', 'review_3', 'fixing_1', 'fixing_2', 'fixing_3', 'verify'] as const
/** @deprecated */
export type AgentRole = typeof AGENT_ROLES[number]
/** @deprecated */
export interface AgentRoleConfig { backend?: string; model?: string; command?: string }
/** @deprecated */
export interface AgentsConfig { defaults: AgentRoleConfig; roles: Partial<Record<AgentRole, AgentRoleConfig>> }
```

- [ ] **Step 2: Rewrite `electron/ipc/agents.ts`**

Replace entire file:

```typescript
import { ipcMain } from 'electron'
import { readdirSync, statSync } from 'node:fs'
import { join, basename } from 'node:path'
import { homedir } from 'node:os'
import type { AgentStore } from '../../src/storage/agent-store.js'
import { IPC } from './ipc-types.js'
import type { AgentDefinition, SkillInfo } from './ipc-types.js'
import { randomUUID } from 'node:crypto'

function scanSkillsDir(dir: string): SkillInfo[] {
  const skills: SkillInfo[] = []
  try {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry)
      try {
        if (statSync(full).isFile() && entry.endsWith('.md')) {
          const slug = entry.replace(/\.md$/, '')
          const name = slug.replace(/[-_]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
          skills.push({ id: slug, name, path: full })
        }
      } catch { /* skip unreadable entries */ }
    }
  } catch { /* dir not found */ }
  return skills
}

function listAllSkills(): SkillInfo[] {
  const base = join(homedir(), '.claude', 'plugins', 'cache', 'superpowers-marketplace', 'superpowers')
  const skills: SkillInfo[] = []
  try {
    for (const version of readdirSync(base)) {
      const skillsDir = join(base, version, 'skills')
      try {
        for (const skillName of readdirSync(skillsDir)) {
          const dir = join(skillsDir, skillName)
          if (statSync(dir).isDirectory()) {
            skills.push(...scanSkillsDir(dir))
          }
        }
      } catch { /* skip */ }
    }
  } catch { /* ~/.claude/plugins not found */ }
  return skills
}

export function registerAgentsHandler(agentStore: AgentStore): void {
  // ── GET all agents ──────────────────────────────────────────────
  ipcMain.handle(IPC.GET_AGENTS, (): AgentDefinition[] => {
    return agentStore.listAgents() as AgentDefinition[]
  })

  // ── CREATE agent ────────────────────────────────────────────────
  ipcMain.handle(
    IPC.CREATE_AGENT,
    (_, input: Omit<AgentDefinition, 'id'>): AgentDefinition => {
      const agent = agentStore.createAgent({ id: randomUUID(), ...input })
      return agent as AgentDefinition
    }
  )

  // ── UPDATE agent ────────────────────────────────────────────────
  ipcMain.handle(
    IPC.UPDATE_AGENT,
    (_, { id, patch }: { id: string; patch: Partial<Omit<AgentDefinition, 'id'>> }): AgentDefinition | null => {
      return agentStore.updateAgent(id, patch) as AgentDefinition | null
    }
  )

  // ── DELETE agent ────────────────────────────────────────────────
  ipcMain.handle(
    IPC.DELETE_AGENT,
    (_, id: string): { ok: boolean } => {
      return { ok: agentStore.deleteAgent(id) }
    }
  )

  // ── GET pipeline config ─────────────────────────────────────────
  ipcMain.handle(
    IPC.GET_PIPELINE_CONFIG,
    (_, projectId: string) => agentStore.getPipelineConfig(projectId)
  )

  // ── SET pipeline config ─────────────────────────────────────────
  ipcMain.handle(
    IPC.SET_PIPELINE_CONFIG,
    (_, { projectId, stage, agentId }: { projectId: string; stage: string; agentId: string | null }) => {
      agentStore.setPipelineConfig(projectId, stage, agentId)
      return { ok: true }
    }
  )

  // ── SET issue agent override ────────────────────────────────────
  ipcMain.handle(
    IPC.SET_ISSUE_AGENT,
    (_, { projectId, issueNumber, stage, agentId }: { projectId: string; issueNumber: number; stage: string; agentId: string }) => {
      agentStore.setIssueAgentOverride(projectId, issueNumber, stage, agentId)
      return { ok: true }
    }
  )

  // ── LIST skills ─────────────────────────────────────────────────
  ipcMain.handle(IPC.LIST_SKILLS, (): SkillInfo[] => {
    return listAllSkills()
  })
}
```

- [ ] **Step 3: Update `electron/ipc/issues.ts`** — `toUiStatus()` for new stage names

```typescript
function toUiStatus(stage: string | null): IssueUI['status'] {
  if (!stage || stage === 'todo') return 'queued'
  if (stage === 'done') return 'merged'
  if (stage === 'blocked') return 'blocked'
  if (stage === 'dev' || stage === 'brainstorm' || stage === 'design' || stage === 'plan') return 'dev'
  if (stage.startsWith('review') || stage.startsWith('self_fix')) return 'review'
  if (stage.startsWith('fix')) return 'fixing'
  if (stage === 'verify') return 'review'
  return 'queued'
}
```

- [ ] **Step 4: Update `electron/main.ts`** — pass agent store

Change:
```typescript
// Before:
registerAgentsHandler()

// After:
registerAgentsHandler(manager.getAgentStore())
```

- [ ] **Step 5: Build the Electron main process to confirm type errors are resolved**

```bash
cd /Users/rolex/Dev/workspace/ai/potts && npx tsc --noEmit
```

Fix any type errors.

- [ ] **Step 6: Commit**

```bash
git add electron/ipc/ipc-types.ts electron/ipc/agents.ts electron/ipc/issues.ts electron/main.ts
git commit -m "feat: IPC layer — agent CRUD, pipeline config, skills scanner, new stage names"
```

---

### Task 7: Preload + React hooks

**Files:**
- Modify: `electron/preload.ts`
- Modify: `renderer/hooks/useIpc.ts`

- [ ] **Step 1: Update `electron/preload.ts`**

Add new imports and replace old `getAgents`/`updateAgents` with new agent CRUD methods:

```typescript
import { contextBridge, ipcRenderer } from 'electron'
import { IPC } from './ipc/ipc-types.js'
import type {
  ProjectInfo, IssueUI, TaskRecord, DiffData, ProjectSettings,
  AgentDefinition, SkillInfo, PipelineStageConfig, TickEvent, AddProjectInput
} from './ipc/ipc-types.js'

contextBridge.exposeInMainWorld('potts', {
  // ─── Existing ────────────────────────────────────────────────
  getProjects: (): Promise<ProjectInfo[]> =>
    ipcRenderer.invoke(IPC.GET_PROJECTS),

  getIssues: (projectId: string): Promise<IssueUI[]> =>
    ipcRenderer.invoke(IPC.GET_ISSUES, projectId),

  getTasks: (projectId: string, issueNumber?: number): Promise<TaskRecord[]> =>
    ipcRenderer.invoke(IPC.GET_TASKS, { projectId, issueNumber }),

  getDiff: (projectId: string, prNumber: number): Promise<DiffData | null> =>
    ipcRenderer.invoke(IPC.GET_DIFF, { projectId, prNumber }),

  getSettings: (projectId: string): Promise<ProjectSettings | null> =>
    ipcRenderer.invoke(IPC.GET_SETTINGS, projectId),

  updateSettings: (projectId: string, patch: Partial<ProjectSettings>): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke(IPC.UPDATE_SETTINGS, { projectId, patch }),

  startProject: (projectId: string): Promise<{ running: boolean }> =>
    ipcRenderer.invoke(IPC.START_PROJECT, projectId),

  stopProject: (projectId: string): Promise<{ running: boolean }> =>
    ipcRenderer.invoke(IPC.STOP_PROJECT, projectId),

  addProject: (input: AddProjectInput): Promise<{ ok: boolean; projectId?: string; error?: string }> =>
    ipcRenderer.invoke(IPC.ADD_PROJECT, input),

  deleteProject: (projectId: string): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke(IPC.DELETE_PROJECT, projectId),

  triggerManualStep: (projectId: string, issueNumber: number): Promise<void> =>
    ipcRenderer.invoke(IPC.TRIGGER_MANUAL_STEP, { projectId, issueNumber }),

  windowControl: (action: 'close' | 'minimize' | 'maximize'): void =>
    ipcRenderer.send(IPC.WINDOW_CONTROL, action),

  // ─── Agent CRUD ───────────────────────────────────────────────
  getAgents: (): Promise<AgentDefinition[]> =>
    ipcRenderer.invoke(IPC.GET_AGENTS),

  createAgent: (input: Omit<AgentDefinition, 'id'>): Promise<AgentDefinition> =>
    ipcRenderer.invoke(IPC.CREATE_AGENT, input),

  updateAgent: (id: string, patch: Partial<Omit<AgentDefinition, 'id'>>): Promise<AgentDefinition | null> =>
    ipcRenderer.invoke(IPC.UPDATE_AGENT, { id, patch }),

  deleteAgent: (id: string): Promise<{ ok: boolean }> =>
    ipcRenderer.invoke(IPC.DELETE_AGENT, id),

  // ─── Pipeline config ──────────────────────────────────────────
  getPipelineConfig: (projectId: string): Promise<PipelineStageConfig[]> =>
    ipcRenderer.invoke(IPC.GET_PIPELINE_CONFIG, projectId),

  setPipelineConfig: (projectId: string, stage: string, agentId: string | null): Promise<{ ok: boolean }> =>
    ipcRenderer.invoke(IPC.SET_PIPELINE_CONFIG, { projectId, stage, agentId }),

  // ─── Issue agent override ─────────────────────────────────────
  setIssueAgent: (projectId: string, issueNumber: number, stage: string, agentId: string): Promise<{ ok: boolean }> =>
    ipcRenderer.invoke(IPC.SET_ISSUE_AGENT, { projectId, issueNumber, stage, agentId }),

  // ─── Skills ───────────────────────────────────────────────────
  listSkills: (): Promise<SkillInfo[]> =>
    ipcRenderer.invoke(IPC.LIST_SKILLS),

  // ─── Push subscriptions ───────────────────────────────────────
  onTick: (cb: (event: TickEvent) => void): (() => void) => {
    const listener = (_: unknown, event: TickEvent) => cb(event)
    ipcRenderer.on(IPC.TICK, listener)
    return () => ipcRenderer.removeListener(IPC.TICK, listener)
  },

  onStageChanged: (cb: (event: TickEvent) => void): (() => void) => {
    const listener = (_: unknown, event: TickEvent) => cb(event)
    ipcRenderer.on(IPC.STAGE_CHANGED, listener)
    return () => ipcRenderer.removeListener(IPC.STAGE_CHANGED, listener)
  },
})
```

- [ ] **Step 2: Update `renderer/hooks/useIpc.ts`**

Update `Window.potts` type declaration and add new hooks. Replace the whole file:

```typescript
import { useState, useEffect, useCallback } from 'react'
import type {
  ProjectInfo, IssueUI, TaskRecord, DiffData, ProjectSettings,
  AgentDefinition, SkillInfo, PipelineStageConfig, AddProjectInput
} from '../../electron/ipc/ipc-types'

declare global {
  interface Window {
    potts: {
      getProjects: () => Promise<ProjectInfo[]>
      getIssues: (projectId: string) => Promise<IssueUI[]>
      getTasks: (projectId: string, issueNumber?: number) => Promise<TaskRecord[]>
      getDiff: (projectId: string, prNumber: number) => Promise<DiffData | null>
      getSettings: (projectId: string) => Promise<ProjectSettings | null>
      updateSettings: (projectId: string, patch: Partial<ProjectSettings>) => Promise<{ ok: boolean; error?: string }>
      startProject: (projectId: string) => Promise<{ running: boolean }>
      stopProject: (projectId: string) => Promise<{ running: boolean }>
      addProject: (input: AddProjectInput) => Promise<{ ok: boolean; projectId?: string; error?: string }>
      deleteProject: (projectId: string) => Promise<{ ok: boolean; error?: string }>
      triggerManualStep: (projectId: string, issueNumber: number) => Promise<void>
      windowControl: (action: 'close' | 'minimize' | 'maximize') => void
      getAgents: () => Promise<AgentDefinition[]>
      createAgent: (input: Omit<AgentDefinition, 'id'>) => Promise<AgentDefinition>
      updateAgent: (id: string, patch: Partial<Omit<AgentDefinition, 'id'>>) => Promise<AgentDefinition | null>
      deleteAgent: (id: string) => Promise<{ ok: boolean }>
      getPipelineConfig: (projectId: string) => Promise<PipelineStageConfig[]>
      setPipelineConfig: (projectId: string, stage: string, agentId: string | null) => Promise<{ ok: boolean }>
      setIssueAgent: (projectId: string, issueNumber: number, stage: string, agentId: string) => Promise<{ ok: boolean }>
      listSkills: () => Promise<SkillInfo[]>
      onTick: (cb: (event: import('../../electron/ipc/ipc-types').TickEvent) => void) => () => void
      onStageChanged: (cb: (event: import('../../electron/ipc/ipc-types').TickEvent) => void) => () => void
    }
  }
}

export const isElectron = typeof window !== 'undefined' && !!window.potts

// ── Existing hooks (unchanged) ────────────────────────────────────
export function useProjects() { /* same as before */ }
export function useIssues(projectId: string | null) { /* same as before */ }
export function useAddProject() { /* same as before */ }
export function useDeleteProject() { /* same as before */ }
export function useDiff(projectId: string | null, prNumber: number | null) { /* same as before */ }
export function useSettings(projectId: string | null) { /* same as before */ }

// ── New agent hooks ───────────────────────────────────────────────

export function useAgentStore() {
  const [agents, setAgents] = useState<AgentDefinition[]>([])
  const [loading, setLoading] = useState(true)

  const reload = useCallback(async () => {
    if (!isElectron) { setLoading(false); return }
    const data = await window.potts.getAgents().catch(() => [])
    setAgents(data)
    setLoading(false)
  }, [])

  useEffect(() => { reload() }, [reload])

  const createAgent = useCallback(async (input: Omit<AgentDefinition, 'id'>) => {
    if (!isElectron) return null
    const agent = await window.potts.createAgent(input)
    setAgents((prev) => [...prev, agent])
    return agent
  }, [])

  const updateAgent = useCallback(async (id: string, patch: Partial<Omit<AgentDefinition, 'id'>>) => {
    if (!isElectron) return null
    const updated = await window.potts.updateAgent(id, patch)
    if (updated) setAgents((prev) => prev.map((a) => a.id === id ? updated : a))
    return updated
  }, [])

  const deleteAgent = useCallback(async (id: string) => {
    if (!isElectron) return false
    const { ok } = await window.potts.deleteAgent(id)
    if (ok) setAgents((prev) => prev.filter((a) => a.id !== id))
    return ok
  }, [])

  return { agents, loading, reload, createAgent, updateAgent, deleteAgent }
}

export function usePipelineConfig(projectId: string | null) {
  const [config, setConfig] = useState<PipelineStageConfig[]>([])

  const reload = useCallback(async () => {
    if (!isElectron || !projectId) return
    const data = await window.potts.getPipelineConfig(projectId).catch(() => [])
    setConfig(data)
  }, [projectId])

  useEffect(() => { reload() }, [reload])

  const setStageAgent = useCallback(async (stage: string, agentId: string | null) => {
    if (!isElectron || !projectId) return
    await window.potts.setPipelineConfig(projectId, stage, agentId)
    reload()
  }, [projectId, reload])

  return { config, reload, setStageAgent }
}

export function useSkills() {
  const [skills, setSkills] = useState<SkillInfo[]>([])

  useEffect(() => {
    if (!isElectron) return
    window.potts.listSkills().then(setSkills).catch(() => {})
  }, [])

  return skills
}
```

Note: for `useProjects`, `useIssues`, `useAddProject`, `useDeleteProject`, `useDiff`, `useSettings` — keep the existing implementations from the current file exactly as-is. Only add the new hooks below them.

- [ ] **Step 3: Build renderer types**

```bash
cd /Users/rolex/Dev/workspace/ai/potts && npx tsc --noEmit
```

Fix any remaining type errors.

- [ ] **Step 4: Commit**

```bash
git add electron/preload.ts renderer/hooks/useIpc.ts
git commit -m "feat: preload + hooks for agent CRUD, pipeline config, skills, and issue override"
```

---

### Task 8: Agents CRUD view

**Files:**
- Modify: `renderer/components/views/Misc.tsx`

- [ ] **Step 1: Rewrite `AgentsView` in `renderer/components/views/Misc.tsx`**

The view is currently a TOML-based role-config card grid. Replace `AgentsView` with a full CRUD implementation. Keep `ActivityView` and `SettingsView` unchanged for now.

New `AgentsView`:

```tsx
// ── Role meta ─────────────────────────────────────────────────────
const ROLE_META: Record<string, { label: string; color: string }> = {
  developer:   { label: 'Developer',   color: 'oklch(62% 0.16 265)' },
  reviewer:    { label: 'Reviewer',    color: 'oklch(64% 0.14 25)' },
  fixer:       { label: 'Fixer',       color: 'oklch(60% 0.16 45)' },
  verifier:    { label: 'Verifier',    color: 'oklch(58% 0.14 155)' },
  brainstormer:{ label: 'Brainstormer',color: 'oklch(65% 0.14 290)' },
  designer:    { label: 'Designer',    color: 'oklch(62% 0.15 210)' },
  planner:     { label: 'Planner',     color: 'oklch(60% 0.14 130)' },
}

const ROLE_OPTIONS = Object.entries(ROLE_META).map(([value, m]) => ({ value, label: m.label }))

interface AgentFormState {
  name: string
  role: string
  model: string
  backend: string
  command: string
  prompt: string
  skills: string[]  // paths
}

const EMPTY_FORM: AgentFormState = {
  name: '', role: 'developer', model: '', backend: '', command: '', prompt: '', skills: []
}

export const AgentsView = ({ projectId }: { projectId: string | null; agents?: SimAgent[]; issues?: IssueUI[] }) => {
  const { agents, createAgent, updateAgent, deleteAgent } = useAgentStore()
  const skills = useSkills()
  const [roleFilter, setRoleFilter] = useState<string>('all')
  const [modal, setModal] = useState<{ mode: 'create' | 'edit'; agentId?: string } | null>(null)
  const [form, setForm] = useState<AgentFormState>(EMPTY_FORM)
  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const roles = ['all', ...Object.keys(ROLE_META)]
  const visible = roleFilter === 'all' ? agents : agents.filter(a => a.role === roleFilter)

  function openCreate() {
    setForm(EMPTY_FORM)
    setModal({ mode: 'create' })
  }

  function openEdit(agent: AgentDefinition) {
    setForm({
      name: agent.name,
      role: agent.role,
      model: agent.model ?? '',
      backend: agent.backend ?? '',
      command: agent.command ?? '',
      prompt: agent.prompt ?? '',
      skills: agent.skills,
    })
    setModal({ mode: 'edit', agentId: agent.id })
  }

  async function handleSave() {
    setSaving(true)
    const input = {
      name: form.name,
      role: form.role,
      model: form.model || undefined,
      backend: form.backend || undefined,
      command: form.command || undefined,
      prompt: form.prompt || undefined,
      skills: form.skills,
    }
    if (modal?.mode === 'create') {
      await createAgent(input as Omit<AgentDefinition, 'id'>)
    } else if (modal?.agentId) {
      await updateAgent(modal.agentId, input)
    }
    setSaving(false)
    setModal(null)
  }

  async function handleDelete(id: string) {
    await deleteAgent(id)
    setDeleteConfirm(null)
  }

  function toggleSkill(path: string) {
    setForm(f => ({
      ...f,
      skills: f.skills.includes(path) ? f.skills.filter(s => s !== path) : [...f.skills, path]
    }))
  }

  return (
    <div className="view view-agents">
      <Topbar
        title="Agents"
        subtitle={`${agents.length} agent${agents.length !== 1 ? 's' : ''}`}
        actions={
          <button className="btn btn-primary" onClick={openCreate}>
            <Icon name="plus" size={14} /> Add agent
          </button>
        }
      />

      {/* Role filter tabs */}
      <div className="agent-role-tabs">
        {roles.map(r => (
          <button
            key={r}
            className={`agent-role-tab${roleFilter === r ? ' active' : ''}`}
            onClick={() => setRoleFilter(r)}
          >
            {r === 'all' ? 'All' : (ROLE_META[r]?.label ?? r)}
          </button>
        ))}
      </div>

      {/* Agent cards grid */}
      <div className="agents-grid">
        {visible.length === 0 && (
          <div className="muted-text" style={{ gridColumn: '1/-1', padding: '32px', textAlign: 'center' }}>
            No agents yet. Click "Add agent" to create one.
          </div>
        )}
        {visible.map(agent => {
          const meta = ROLE_META[agent.role]
          return (
            <div key={agent.id} className="agent-card">
              <div className="agent-card-header">
                <div className="agent-avatar" style={{ background: meta?.color }}>
                  {agent.name[0]?.toUpperCase() ?? '?'}
                </div>
                <div className="agent-card-info">
                  <div className="agent-name">{agent.name}</div>
                  <Pill tone="neutral">{meta?.label ?? agent.role}</Pill>
                </div>
              </div>
              {agent.model && <div className="agent-detail">Model: {agent.model}</div>}
              {agent.skills.length > 0 && (
                <div className="agent-detail">{agent.skills.length} skill{agent.skills.length !== 1 ? 's' : ''}</div>
              )}
              <div className="agent-card-actions">
                {deleteConfirm === agent.id ? (
                  <span className="delete-confirm">
                    Delete?
                    <button className="btn btn-danger btn-xs" onClick={() => handleDelete(agent.id)}>Yes</button>
                    <button className="btn btn-xs" onClick={() => setDeleteConfirm(null)}>No</button>
                  </span>
                ) : (
                  <>
                    <button className="btn btn-xs" onClick={() => openEdit(agent)}>Edit</button>
                    <button className="btn btn-xs btn-danger-ghost" onClick={() => setDeleteConfirm(agent.id)}>Delete</button>
                  </>
                )}
              </div>
            </div>
          )
        })}
      </div>

      {/* Create/Edit modal */}
      {modal && (
        <div className="modal-backdrop" onClick={() => setModal(null)}>
          <div className="modal" onClick={e => e.stopPropagation()}>
            <div className="modal-title">{modal.mode === 'create' ? 'Add agent' : 'Edit agent'}</div>

            <label className="form-label">Name</label>
            <input className="form-input" value={form.name} onChange={e => setForm(f => ({...f, name: e.target.value}))} placeholder="e.g. Alice" />

            <label className="form-label">Role</label>
            <select className="form-select" value={form.role} onChange={e => setForm(f => ({...f, role: e.target.value}))}>
              {ROLE_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>

            <label className="form-label">Model <span className="form-hint">(optional)</span></label>
            <input className="form-input" value={form.model} onChange={e => setForm(f => ({...f, model: e.target.value}))} placeholder="e.g. claude-sonnet-4-6" />

            <label className="form-label">Backend <span className="form-hint">(optional)</span></label>
            <input className="form-input" value={form.backend} onChange={e => setForm(f => ({...f, backend: e.target.value}))} placeholder="e.g. opencode" />

            <label className="form-label">Command override <span className="form-hint">(optional — overrides model/backend)</span></label>
            <input className="form-input" value={form.command} onChange={e => setForm(f => ({...f, command: e.target.value}))} placeholder="e.g. claude --model claude-opus-4-7" />

            <label className="form-label">Custom prompt <span className="form-hint">(prepended to every task)</span></label>
            <textarea className="form-textarea" rows={3} value={form.prompt} onChange={e => setForm(f => ({...f, prompt: e.target.value}))} placeholder="Extra instructions for this agent..." />

            <label className="form-label">Skills</label>
            <div className="skills-list">
              {skills.length === 0 && <div className="muted-text">No skills found in ~/.claude/plugins</div>}
              {skills.map(skill => (
                <label key={skill.path} className="skill-checkbox">
                  <input
                    type="checkbox"
                    checked={form.skills.includes(skill.path)}
                    onChange={() => toggleSkill(skill.path)}
                  />
                  {skill.name}
                </label>
              ))}
            </div>

            <div className="modal-actions">
              <button className="btn" onClick={() => setModal(null)}>Cancel</button>
              <button className="btn btn-primary" onClick={handleSave} disabled={saving || !form.name}>
                {saving ? 'Saving…' : 'Save'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
```

Add missing imports at the top of `Misc.tsx`:
```tsx
import { useAgentStore, useSkills, usePipelineConfig, isElectron } from '../../hooks/useIpc'
import type { AgentDefinition } from '../../../electron/ipc/ipc-types'
```

- [ ] **Step 2: Add CSS for new agent view components** to `renderer/styles.css`

```css
/* Agent cards */
.view-agents { display: flex; flex-direction: column; height: 100%; }
.agent-role-tabs { display: flex; gap: 4px; padding: 0 20px 12px; border-bottom: 1px solid var(--border); flex-shrink: 0; }
.agent-role-tab { padding: 4px 12px; border-radius: 6px; font-size: 12px; background: transparent; border: 1px solid transparent; color: var(--text-2); cursor: pointer; }
.agent-role-tab:hover { background: var(--surface-2); }
.agent-role-tab.active { background: var(--surface-2); border-color: var(--border); color: var(--text-1); }
.agents-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 16px; padding: 20px; overflow-y: auto; }
.agent-card { background: var(--surface-1); border: 1px solid var(--border); border-radius: 10px; padding: 16px; display: flex; flex-direction: column; gap: 8px; }
.agent-card-header { display: flex; gap: 10px; align-items: flex-start; }
.agent-avatar { width: 36px; height: 36px; border-radius: 8px; display: flex; align-items: center; justify-content: center; font-weight: 700; color: #fff; font-size: 16px; flex-shrink: 0; }
.agent-card-info { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.agent-name { font-weight: 600; font-size: 14px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.agent-detail { font-size: 12px; color: var(--text-3); }
.agent-card-actions { display: flex; gap: 6px; margin-top: 4px; }
.btn-xs { font-size: 11px; padding: 3px 8px; border-radius: 5px; }
.btn-danger-ghost { color: oklch(55% 0.2 25); background: transparent; border: 1px solid transparent; }
.btn-danger-ghost:hover { background: oklch(96% 0.03 25); border-color: oklch(80% 0.1 25); }

/* Modal */
.modal-backdrop { position: fixed; inset: 0; background: rgba(0,0,0,0.4); display: flex; align-items: center; justify-content: center; z-index: 100; }
.modal { background: var(--surface-1); border: 1px solid var(--border); border-radius: 12px; padding: 24px; width: 480px; max-height: 80vh; overflow-y: auto; display: flex; flex-direction: column; gap: 12px; box-shadow: var(--shadow-lg); }
.modal-title { font-size: 16px; font-weight: 700; margin-bottom: 4px; }
.modal-actions { display: flex; gap: 8px; justify-content: flex-end; margin-top: 8px; }
.form-label { font-size: 12px; font-weight: 600; color: var(--text-2); }
.form-hint { font-weight: 400; color: var(--text-3); }
.form-input, .form-select, .form-textarea { width: 100%; padding: 7px 10px; background: var(--surface-2); border: 1px solid var(--border); border-radius: 6px; font-size: 13px; color: var(--text-1); font-family: inherit; resize: none; }
.form-input:focus, .form-select:focus, .form-textarea:focus { outline: 2px solid var(--accent); outline-offset: -1px; }
.skills-list { display: flex; flex-direction: column; gap: 6px; max-height: 180px; overflow-y: auto; border: 1px solid var(--border); border-radius: 6px; padding: 8px 10px; background: var(--surface-2); }
.skill-checkbox { display: flex; align-items: center; gap: 8px; font-size: 13px; cursor: pointer; }
```

- [ ] **Step 3: Start the app and test manually**

```bash
cd /Users/rolex/Dev/workspace/ai/potts && npm run app:dev
```

Test:
- Navigate to Agents view
- Create an agent (name, role, model, skills)
- Edit the agent (change name, add prompt)
- Delete the agent (confirm dialog)
- Verify role filter tabs work

- [ ] **Step 4: Commit**

```bash
git add renderer/components/views/Misc.tsx renderer/styles.css
git commit -m "feat: Agents CRUD view with create/edit/delete modal and skills multi-select"
```

---

### Task 9: Pipeline settings + Manual trigger panel

**Files:**
- Modify: `renderer/components/views/Misc.tsx` (add pipeline config section to `SettingsView`)
- Modify: `renderer/components/views/Issues.tsx` (update `AgentTriggerPanel`)

- [ ] **Step 1: Add pipeline config section to `SettingsView`**

Find the `SettingsView` component in `Misc.tsx` and add a pipeline config section below the existing settings fields:

```tsx
// Add near top of SettingsView:
const { config: pipelineConfig, setStageAgent } = usePipelineConfig(project?.id ?? null)
const { agents } = useAgentStore()

// Pipeline stages in order with their roles
const PIPELINE_STAGES = [
  { stage: 'brainstorm', role: 'brainstormer', label: 'Brainstorm', optional: true },
  { stage: 'design',     role: 'designer',     label: 'Design',     optional: true },
  { stage: 'plan',       role: 'planner',      label: 'Plan',       optional: true },
  { stage: 'dev',        role: 'developer',    label: 'Dev',        optional: false },
  { stage: 'review_1',   role: 'reviewer',     label: 'Review 1',   optional: false },
  { stage: 'review_2',   role: 'reviewer',     label: 'Review 2',   optional: false },
  { stage: 'review_3',   role: 'reviewer',     label: 'Review 3',   optional: false },
  { stage: 'fix_1',      role: 'fixer',        label: 'Fix 1',      optional: false },
  { stage: 'fix_2',      role: 'fixer',        label: 'Fix 2',      optional: false },
  { stage: 'verify',     role: 'verifier',     label: 'Verify',     optional: false },
]

// Render pipeline config section in the JSX:
<section className="settings-section">
  <div className="settings-section-title">Pipeline Agents</div>
  <div className="settings-description">
    Assign an agent to each stage. Pre-dev stages (Brainstorm, Design, Plan) are skipped if no agent is assigned.
  </div>
  <div className="pipeline-stage-list">
    {PIPELINE_STAGES.map(({ stage, role, label, optional }) => {
      const cfg = pipelineConfig.find(c => c.stage === stage)
      const eligibleAgents = agents.filter(a => a.role === role)
      return (
        <div key={stage} className="pipeline-stage-row">
          <div className="pipeline-stage-label">
            <span>{label}</span>
            {optional && <span className="pipeline-optional-badge">optional</span>}
          </div>
          <select
            className="form-select pipeline-agent-select"
            value={cfg?.agentId ?? ''}
            onChange={e => setStageAgent(stage, e.target.value || null)}
          >
            <option value="">— skip —</option>
            {eligibleAgents.map(a => (
              <option key={a.id} value={a.id}>{a.name}</option>
            ))}
          </select>
        </div>
      )
    })}
  </div>
</section>
```

Add CSS to `renderer/styles.css`:
```css
.pipeline-stage-list { display: flex; flex-direction: column; gap: 8px; }
.pipeline-stage-row { display: flex; align-items: center; gap: 12px; }
.pipeline-stage-label { width: 120px; font-size: 13px; display: flex; align-items: center; gap: 6px; flex-shrink: 0; }
.pipeline-optional-badge { font-size: 10px; color: var(--text-3); background: var(--surface-3); padding: 2px 6px; border-radius: 4px; }
.pipeline-agent-select { flex: 1; }
```

- [ ] **Step 2: Find `AgentTriggerPanel` in `Issues.tsx` and update it**

The current panel shows a single "Trigger" button. Update it to show all agents whose role matches the current stage, let the user select one, and write the selection to `issue_agent_override` before triggering:

```tsx
// Add import at top of Issues.tsx:
import { useAgentStore, isElectron } from '../../hooks/useIpc'

// In AgentTriggerPanel (or wherever the manual trigger button is):
const { agents } = useAgentStore()
const [selectedAgentId, setSelectedAgentId] = useState<string>('')

// Get role for current stage
const stageRole = issue?.pipelineStage ? getRoleForStageStr(issue.pipelineStage) : null
const eligibleAgents = stageRole ? agents.filter(a => a.role === stageRole) : []

// When triggering:
async function handleTrigger() {
  if (!project?.id || !issue) return
  if (selectedAgentId && isElectron) {
    await window.potts.setIssueAgent(project.id, issue.number, issue.pipelineStage, selectedAgentId)
  }
  await triggerManualStep()
}

// Helper: map stage string to role
function getRoleForStageStr(stage: string): string | null {
  if (stage === 'dev' || stage === 'brainstorm' || stage === 'design' || stage === 'plan') return stage === 'dev' ? 'developer' : stage + 'r'
  if (stage.startsWith('review_') || stage.startsWith('self_fix_')) return 'reviewer'
  if (stage.startsWith('fix_')) return 'fixer'
  if (stage === 'verify') return 'verifier'
  return null
}
```

Render a dropdown when eligible agents exist:
```tsx
{eligibleAgents.length > 0 && (
  <select
    className="form-select"
    value={selectedAgentId}
    onChange={e => setSelectedAgentId(e.target.value)}
    style={{ marginBottom: 8 }}
  >
    <option value="">Default agent</option>
    {eligibleAgents.map(a => (
      <option key={a.id} value={a.id}>{a.name}</option>
    ))}
  </select>
)}
<button className="btn btn-primary" onClick={handleTrigger} disabled={triggering}>
  {triggering ? 'Running…' : 'Trigger'}
</button>
```

- [ ] **Step 3: Manually test pipeline settings and manual trigger**

Start the app:
```bash
cd /Users/rolex/Dev/workspace/ai/potts && npm run app:dev
```

Test:
- Go to Settings → verify pipeline stage list appears
- Assign an agent to `dev` stage → confirm the dropdown saves
- Go to Issues → select an issue in `dev` stage → open trigger panel → confirm agent dropdown appears
- Select a specific agent and trigger → verify `issue_agent_override` is written (check via SQLite browser or add a log)

- [ ] **Step 4: Commit**

```bash
git add renderer/components/views/Misc.tsx renderer/components/views/Issues.tsx renderer/styles.css
git commit -m "feat: pipeline config UI in Settings; manual trigger panel shows role-matched agents"
```

---

### Task 10: TOML backward-compat migration on startup

**Files:**
- Modify: `src/coordinator-manager.ts`

On first startup after upgrade, read `[agent.*]` sections from `potts.toml` and create corresponding agents in `AgentStore`. This ensures existing configs keep working.

- [ ] **Step 1: Add migration to `src/coordinator-manager.ts`**

Add migration method and call it in the constructor:

```typescript
import { existsSync, readFileSync } from 'node:fs'
import { parse } from 'smol-toml'

// In CoordinatorManager constructor, after agentStore is created:
this.migrateTomlAgents()

// New method:
private migrateTomlAgents(): void {
  // Skip if migration already ran (any agents exist in the store)
  if (this.agentStore.listAgents().length > 0) return

  const tomlPath = resolve(process.cwd(), 'potts.toml')
  if (!existsSync(tomlPath)) return

  let toml: Record<string, unknown>
  try {
    toml = parse(readFileSync(tomlPath, 'utf8')) as Record<string, unknown>
  } catch {
    return
  }

  const agentSection = toml.agent as Record<string, unknown> | undefined
  if (!agentSection) return

  const ROLE_MAP: Record<string, string> = {
    dev:      'developer',
    review_1: 'reviewer', review_2: 'reviewer', review_3: 'reviewer',
    fixing_1: 'fixer',    fixing_2: 'fixer',    fixing_3: 'fixer',
    verify:   'verifier',
  }

  // Create a single "default" agent from top-level [agent] section
  const defaults = {
    backend: agentSection.backend as string | undefined,
    model:   agentSection.model   as string | undefined,
    command: agentSection.command as string | undefined,
  }
  const hasDefault = defaults.backend || defaults.model || defaults.command
  if (hasDefault) {
    this.agentStore.createAgent({
      id: 'migrated-default',
      name: 'Default Agent',
      role: 'developer',
      model: defaults.model,
      backend: defaults.backend,
      command: defaults.command,
      skills: [],
    })
  }

  // Create per-role agents
  for (const [key, newRole] of Object.entries(ROLE_MAP)) {
    const roleSection = agentSection[key] as Record<string, unknown> | undefined
    if (!roleSection) continue
    const cfg = {
      backend: roleSection.backend as string | undefined,
      model:   roleSection.model   as string | undefined,
      command: roleSection.command as string | undefined,
    }
    if (!cfg.backend && !cfg.model && !cfg.command) continue
    const agentId = `migrated-${key}`
    this.agentStore.createAgent({
      id: agentId,
      name: `${newRole.charAt(0).toUpperCase() + newRole.slice(1)} (migrated)`,
      role: newRole,
      model: cfg.model,
      backend: cfg.backend,
      command: cfg.command,
      skills: [],
    })
    // Assign migrated agents to pipeline stages for all projects
    for (const p of this.projects) {
      const stage = key.replace('fixing_', 'fix_')  // normalize stage name
      this.agentStore.setPipelineConfig(p.id, stage, agentId)
    }
  }

  console.log('[potts] Migrated TOML agent config to SQLite agent store')
}
```

- [ ] **Step 2: Test migration**

With an existing `potts.toml` that has `[agent.dev]`, `[agent.review_1]` etc.:
1. Delete `.potts/agents.sqlite` if it exists
2. Start the app
3. Go to Agents view → confirm migrated agents appear
4. Restart the app → confirm migration does NOT run again (idempotent)

- [ ] **Step 3: Run all tests**

```bash
cd /Users/rolex/Dev/workspace/ai/potts && npx vitest run
```

Expected: all pass.

- [ ] **Step 4: Commit**

```bash
git add src/coordinator-manager.ts
git commit -m "feat: migrate existing TOML [agent.*] config to SQLite AgentStore on first startup"
```

---

## Self-Review

**Spec coverage check:**

| Requirement | Covered by |
|---|---|
| Named agents with role, model, backend, command, prompt, skills | Tasks 1, 3, 8 |
| 7 roles (developer/reviewer/fixer/verifier/brainstormer/designer/planner) | Task 1 |
| Brainstorm/design/plan pre-dev stages | Tasks 1, 5 |
| Skills injected into prompt | Task 4 |
| Skills discovery from `~/.claude/plugins` | Task 6 |
| SQLite schema (agents, pipeline_config, issue_agent_override) | Task 3 |
| Agent resolution: override → pipeline_config → TOML fallback | Tasks 3, 5 |
| Stage without agent → skip | Task 5 |
| Pre-dev output committed as docs/{stage}.md | Task 5 |
| IPC: CRUD + pipeline config + issue override + skills | Tasks 6, 7 |
| Agents CRUD view | Task 8 |
| Pipeline settings UI | Task 9 |
| Manual trigger shows role-matched agents + writes override | Task 9 |
| TOML backward compat migration | Task 10 |
| Backward-compat label normalization | Task 2 |

**Type consistency check:**
- `AgentDefinition.id` is required in `ipc-types.ts`, but `createAgent` input type is `Omit<AgentDefinition, 'id'>` — server generates the ID. ✓
- `fixLevel` / `selfFixLevel` used consistently in state-machine, coordinator, and agent-runner. ✓
- `AgentRole` in `src/types.ts` is the 7-value type. `AgentRoleNew` in `ipc-types.ts` is the same — they're separate declarations (no circular import). ✓
- `coordinator.ts` constructor now takes `(projectId, config, agentStore, onEvent)` — `coordinator-manager.ts` passes all four. ✓
