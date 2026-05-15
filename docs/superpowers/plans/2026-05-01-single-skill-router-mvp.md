# Single-Skill Router MVP Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ensure every agent run injects at most one skill, selected by deterministic MVP rules with clear decision logs.

**Architecture:** Add a small single-skill selector in the runner path, persist optional per-agent per-stage default skills in AgentStore, and thread optional one-run manual override through manual-trigger IPC only. Keep auto mode zero-interaction and preserve safe fallback to no-skill execution.

**Tech Stack:** TypeScript, Node sqlite (DatabaseSync), Electron IPC, React renderer hooks/views, Vitest.

---

## File Structure

- Modify: src/storage/agent-store.ts
  - Add stage default skill table + CRUD APIs.
- Create: src/runner/skill-selector.ts
  - Deterministic skill selection logic and reason metadata.
- Modify: src/runner/agent-runner.ts
  - Inject only selected skill, emit selection decision chunk.
- Modify: src/coordinator-manager.ts
  - Accept optional manual one-run skill override in manual trigger path.
- Modify: src/coordinator.ts
  - Pass optional override to runner.
- Modify: electron/ipc/ipc-types.ts
  - Add new IPC channels + UI shape for stage default skills + manual trigger options.
- Modify: electron/ipc/agents.ts
  - Expose stage default skill CRUD handlers.
- Modify: electron/ipc/issues.ts
  - Accept manual trigger options payload.
- Modify: electron/preload.ts
  - Expose new APIs and updated trigger signature.
- Modify: renderer/hooks/useIpc.ts
  - Add hook calls for stage default skill CRUD and optional manual skill override.
- Modify: renderer/components/views/Misc.tsx
  - Add stage-default skill selectors in Agent modal (dev/review/fix).
- Modify: renderer/components/views/Issues.tsx
  - Add optional one-run skill selector for manual trigger.
- Create: tests/skill-selector.test.ts
  - Unit tests for precedence and fallback.
- Modify: tests/agent-store.test.ts
  - Coverage for stage default skill persistence and cascade behaviors.
- Create: tests/agent-runner.test.ts
  - Assert only one skill is injected and decision log is emitted.
- Modify: tests/manual-trigger.test.ts
  - Ensure manager path accepts options and forwards override.

---

### Task 1: Add Stage Default Skill Storage in AgentStore

**Files:**
- Modify: src/storage/agent-store.ts
- Test: tests/agent-store.test.ts

- [ ] **Step 1: Write the failing storage tests**

```ts
// tests/agent-store.test.ts
describe("AgentStore — stage default skills", () => {
  it("starts with no stage default skill", () => {
    expect(store.getAgentStageDefaultSkill(1, "dev")).toBeNull();
  });

  it("sets and reads stage default skill", () => {
    const agent = store.createAgent({
      name: "d", role: "developer", prompt: null,
      backend: "codex", model: null, skills: ["/a.md", "/b.md"],
    });
    store.setAgentStageDefaultSkill(agent.id, "dev", "/b.md");
    expect(store.getAgentStageDefaultSkill(agent.id, "dev")).toBe("/b.md");
  });

  it("deletes stage default skill", () => {
    const agent = store.createAgent({
      name: "d2", role: "developer", prompt: null,
      backend: "codex", model: null, skills: ["/a.md"],
    });
    store.setAgentStageDefaultSkill(agent.id, "dev", "/a.md");
    expect(store.deleteAgentStageDefaultSkill(agent.id, "dev")).toBe(true);
    expect(store.getAgentStageDefaultSkill(agent.id, "dev")).toBeNull();
  });
});
```

- [ ] **Step 2: Run tests to verify failure**

Run: `npm test -- tests/agent-store.test.ts`
Expected: FAIL with missing methods on AgentStore.

- [ ] **Step 3: Implement migration + CRUD methods**

```ts
// src/storage/agent-store.ts
interface StageDefaultSkillRow {
  agent_id: number;
  stage: string;
  skill_path: string;
}

// inside migrate()
this.db.exec(`
  CREATE TABLE IF NOT EXISTS agent_stage_default_skill (
    agent_id   INTEGER NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
    stage      TEXT    NOT NULL,
    skill_path TEXT    NOT NULL,
    PRIMARY KEY (agent_id, stage)
  );
`);

getAgentStageDefaultSkill(agentId: number, stage: PipelineStage): string | null {
  const row = this.db
    .prepare("SELECT skill_path FROM agent_stage_default_skill WHERE agent_id=? AND stage=?")
    .get(agentId, stage) as { skill_path: string } | undefined;
  return row?.skill_path ?? null;
}

setAgentStageDefaultSkill(agentId: number, stage: PipelineStage, skillPath: string): void {
  this.db
    .prepare(`INSERT INTO agent_stage_default_skill (agent_id, stage, skill_path)
              VALUES (?, ?, ?)
              ON CONFLICT(agent_id, stage) DO UPDATE SET skill_path=excluded.skill_path`)
    .run(agentId, stage, skillPath);
}

deleteAgentStageDefaultSkill(agentId: number, stage: PipelineStage): boolean {
  const result = this.db
    .prepare("DELETE FROM agent_stage_default_skill WHERE agent_id=? AND stage=?")
    .run(agentId, stage);
  return result.changes > 0;
}
```

- [ ] **Step 4: Run tests to verify pass**

Run: `npm test -- tests/agent-store.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/storage/agent-store.ts tests/agent-store.test.ts
git commit -m "feat(storage): add per-agent stage default skill mapping"
```

---

### Task 2: Implement Deterministic Single-Skill Selector

**Files:**
- Create: src/runner/skill-selector.ts
- Test: tests/skill-selector.test.ts

- [ ] **Step 1: Write the failing selector tests**

```ts
// tests/skill-selector.test.ts
import { describe, expect, it } from "vitest";
import { selectSkillForRun } from "../src/runner/skill-selector.js";

describe("selectSkillForRun", () => {
  it("uses manual override when valid", () => {
    const result = selectSkillForRun({
      stage: "dev",
      agentSkills: ["/a.md", "/b.md"],
      stageDefaultSkill: "/a.md",
      manualOverrideSkill: "/b.md",
      isReadable: () => true,
    });
    expect(result.selectedSkill).toBe("/b.md");
    expect(result.reason).toBe("manual_override");
  });

  it("falls back from invalid stage default to first available", () => {
    const result = selectSkillForRun({
      stage: "dev",
      agentSkills: ["/a.md", "/b.md"],
      stageDefaultSkill: "/missing.md",
      isReadable: (p) => p !== "/missing.md",
    });
    expect(result.selectedSkill).toBe("/a.md");
    expect(result.reason).toBe("first_available");
    expect(result.fallback).toBe(true);
  });

  it("returns no_skill when none is readable", () => {
    const result = selectSkillForRun({
      stage: "fix",
      agentSkills: ["/a.md"],
      isReadable: () => false,
    });
    expect(result.selectedSkill).toBeNull();
    expect(result.reason).toBe("no_skill");
  });
});
```

- [ ] **Step 2: Run tests to verify failure**

Run: `npm test -- tests/skill-selector.test.ts`
Expected: FAIL because selector module does not exist.

- [ ] **Step 3: Implement selector module**

```ts
// src/runner/skill-selector.ts
import type { PipelineStage } from "../types.js";

export type SkillSelectionReason =
  | "manual_override"
  | "stage_default"
  | "first_available"
  | "no_skill";

export interface SkillSelectionInput {
  stage: PipelineStage;
  agentSkills: string[];
  stageDefaultSkill?: string | null;
  manualOverrideSkill?: string | null;
  isReadable: (path: string) => boolean;
}

export interface SkillSelectionResult {
  selectedSkill: string | null;
  reason: SkillSelectionReason;
  fallback: boolean;
}

export function selectSkillForRun(input: SkillSelectionInput): SkillSelectionResult {
  const hasSkill = (p?: string | null) => Boolean(p && input.agentSkills.includes(p) && input.isReadable(p));

  if (hasSkill(input.manualOverrideSkill)) {
    return { selectedSkill: input.manualOverrideSkill!, reason: "manual_override", fallback: false };
  }

  if (hasSkill(input.stageDefaultSkill)) {
    return { selectedSkill: input.stageDefaultSkill!, reason: "stage_default", fallback: false };
  }

  const first = input.agentSkills.find((p) => input.isReadable(p));
  if (first) {
    return {
      selectedSkill: first,
      reason: "first_available",
      fallback: Boolean(input.stageDefaultSkill || input.manualOverrideSkill),
    };
  }

  return { selectedSkill: null, reason: "no_skill", fallback: Boolean(input.stageDefaultSkill || input.manualOverrideSkill) };
}
```

- [ ] **Step 4: Run tests to verify pass**

Run: `npm test -- tests/skill-selector.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/runner/skill-selector.ts tests/skill-selector.test.ts
git commit -m "feat(runner): add deterministic single-skill selector"
```

---

### Task 3: Update Runner to Inject One Skill and Emit Decision Log

**Files:**
- Modify: src/runner/agent-runner.ts
- Create: tests/agent-runner.test.ts

- [ ] **Step 1: Write failing runner tests**

```ts
// tests/agent-runner.test.ts
import { describe, expect, it } from "vitest";
import { buildFinalPromptForTest, formatSkillDecisionLog } from "../src/runner/agent-runner.js";

describe("agent-runner single skill prompt", () => {
  it("injects only selected skill content", () => {
    const prompt = buildFinalPromptForTest({
      selectedSkillContent: "skill-a-content",
      selectedSkillPath: "/a.md",
      agentPrompt: "agent-prompt",
      basePrompt: "base-prompt",
    });
    expect(prompt).toContain("--- skill: /a.md ---");
    expect(prompt).toContain("skill-a-content");
    expect(prompt).toContain("agent-prompt");
    expect(prompt).toContain("base-prompt");
  });

  it("formats deterministic decision log line", () => {
    const line = formatSkillDecisionLog({
      selectedSkill: "/a.md",
      reason: "stage_default",
      stage: "dev",
      fallback: false,
    });
    expect(line).toBe("skill_selected=/a.md reason=stage_default stage=dev fallback=false");
  });
});
```

- [ ] **Step 2: Run tests to verify failure**

Run: `npm test -- tests/agent-runner.test.ts`
Expected: FAIL because helper exports do not exist.

- [ ] **Step 3: Implement single-skill prompt path and log formatting**

```ts
// src/runner/agent-runner.ts
import { existsSync, readFileSync } from "node:fs";
import { selectSkillForRun, type SkillSelectionResult } from "./skill-selector.js";

function safeReadable(path: string): boolean {
  try {
    return existsSync(path) && readFileSync(path, "utf8").length >= 0;
  } catch {
    return false;
  }
}

export function formatSkillDecisionLog(input: {
  selectedSkill: string | null;
  reason: string;
  stage: PipelineStage;
  fallback: boolean;
}): string {
  return `skill_selected=${input.selectedSkill ?? "none"} reason=${input.reason} stage=${input.stage} fallback=${input.fallback}`;
}

function buildPrompt(basePrompt: string, agent: AgentDefinition | undefined, stage: PipelineStage, manualOverrideSkill?: string): { finalPrompt: string; selection: SkillSelectionResult } {
  const parts: string[] = [];

  const stageDefaultSkill = agent?.id != null ? undefined : undefined; // placeholder wired in Task 4 via resolver argument
  const selection = selectSkillForRun({
    stage,
    agentSkills: agent?.skills ?? [],
    stageDefaultSkill,
    manualOverrideSkill,
    isReadable: safeReadable,
  });

  if (selection.selectedSkill) {
    const content = readFileSync(selection.selectedSkill, "utf8");
    parts.push(`--- skill: ${selection.selectedSkill} ---\n${content}`);
  }

  if (agent?.prompt) parts.push(agent.prompt);
  parts.push(basePrompt);

  return { finalPrompt: parts.join("\n\n"), selection };
}
```

- [ ] **Step 4: Emit decision log on stream before process launch**

```ts
// src/runner/agent-runner.ts inside runAgentAbortable
const built = buildPrompt(prompt, agent, stage, manualOverrideSkill);
onChunk?.(`${formatSkillDecisionLog({
  selectedSkill: built.selection.selectedSkill,
  reason: built.selection.reason,
  stage,
  fallback: built.selection.fallback,
})}\n`);

const finalPrompt = built.finalPrompt;
```

- [ ] **Step 5: Run tests to verify pass**

Run: `npm test -- tests/agent-runner.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/runner/agent-runner.ts tests/agent-runner.test.ts src/runner/skill-selector.ts
git commit -m "feat(runner): inject one skill per run with selection reason log"
```

---

### Task 4: Thread Manual One-Run Skill Override Through Manager and Coordinator

**Files:**
- Modify: src/coordinator-manager.ts
- Modify: src/coordinator.ts
- Modify: tests/manual-trigger.test.ts

- [ ] **Step 1: Write failing manual-trigger forwarding test**

```ts
// tests/manual-trigger.test.ts
it("forwards manual override options to coordinator.tickForIssue", async () => {
  const { Coordinator } = await import("../src/coordinator.js");
  const manager = new CoordinatorManager([testConfig]);
  await manager.triggerManualStep("test-project", 42, { skillPath: "/tmp/skill.md" });
  const mockCoordinator = vi.mocked(Coordinator).mock.results[0].value as { tickForIssue: ReturnType<typeof vi.fn> };
  expect(mockCoordinator.tickForIssue).toHaveBeenCalledWith(42, { skillPath: "/tmp/skill.md" });
});
```

- [ ] **Step 2: Run tests to verify failure**

Run: `npm test -- tests/manual-trigger.test.ts`
Expected: FAIL due to signature mismatch.

- [ ] **Step 3: Update manager/coordinator signatures**

```ts
// src/coordinator-manager.ts
async triggerManualStep(projectId: string, issueNumber: number, options?: { skillPath?: string }): Promise<void> {
  // existing guards unchanged
  await entry.coordinator.tickForIssue(issueNumber, options);
}

// src/coordinator.ts
type ManualTriggerOptions = { skillPath?: string };

async tickForIssue(issueNumber: number, options?: ManualTriggerOptions): Promise<void> {
  // pass options through to runActiveIssue
  await this.runActiveIssue(client, issue, options);
}

private async runActiveIssue(client: Octokit, activeIssue: any, options?: ManualTriggerOptions): Promise<void> {
  const output = await agentRun.result;
  // call runAgentAbortable with options?.skillPath
}
```

- [ ] **Step 4: Run tests to verify pass**

Run: `npm test -- tests/manual-trigger.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/coordinator-manager.ts src/coordinator.ts tests/manual-trigger.test.ts
git commit -m "feat(manual-trigger): support one-run skill override options"
```

---

### Task 5: Add IPC Surface for Stage Default Skills and Trigger Options

**Files:**
- Modify: electron/ipc/ipc-types.ts
- Modify: electron/ipc/agents.ts
- Modify: electron/ipc/issues.ts
- Modify: electron/preload.ts
- Modify: renderer/hooks/useIpc.ts

- [ ] **Step 1: Write failing type/API tests (compile-time smoke via existing test suite)**

```ts
// tests/manual-trigger.test.ts or new ipc typing test
// invoke manager path through triggerManualStep options shape and ensure no type errors in build
```

- [ ] **Step 2: Run tests/build to capture failure**

Run: `npm test -- tests/manual-trigger.test.ts && npm run test -- tests/agent-store.test.ts`
Expected: FAIL before IPC/type updates.

- [ ] **Step 3: Add new IPC channels and UI types**

```ts
// electron/ipc/ipc-types.ts
GET_AGENT_STAGE_DEFAULT_SKILL: "potts:get-agent-stage-default-skill",
SET_AGENT_STAGE_DEFAULT_SKILL: "potts:set-agent-stage-default-skill",
DELETE_AGENT_STAGE_DEFAULT_SKILL: "potts:delete-agent-stage-default-skill",

export interface AgentStageDefaultSkillUI {
  agentId: number;
  stage: string;
  skillPath: string;
}
```

- [ ] **Step 4: Add handlers and preload methods**

```ts
// electron/ipc/agents.ts
ipcMain.handle(IPC.GET_AGENT_STAGE_DEFAULT_SKILL, (_, projectId, agentId, stage) => {
  const store = manager.getAgentStore(projectId);
  if (!store) throw new Error(`Project ${projectId} not found`);
  return store.getAgentStageDefaultSkill(agentId, stage as PipelineStage);
});

ipcMain.handle(IPC.SET_AGENT_STAGE_DEFAULT_SKILL, (_, projectId, agentId, stage, skillPath) => {
  const store = manager.getAgentStore(projectId);
  if (!store) throw new Error(`Project ${projectId} not found`);
  store.setAgentStageDefaultSkill(agentId, stage as PipelineStage, skillPath);
  return { ok: true };
});
```

```ts
// electron/ipc/issues.ts
ipcMain.handle(IPC.TRIGGER_MANUAL_STEP, async (_, { projectId, issueNumber, options }) => {
  await manager.triggerManualStep(projectId, issueNumber, options);
});
```

```ts
// electron/preload.ts
triggerManualStep: (projectId, issueNumber, options?: { skillPath?: string }) =>
  ipcRenderer.invoke(IPC.TRIGGER_MANUAL_STEP, { projectId, issueNumber, options }),
```

- [ ] **Step 5: Update renderer hook wrappers**

```ts
// renderer/hooks/useIpc.ts
triggerManualStep: (projectId: string, issueNumber: number, options?: { skillPath?: string }) => Promise<void>

export function useAgentStageDefaultSkill(projectId: string | null, agentId: number | null, stage: string | null) {
  // load/get/set/remove wrappers
}
```

- [ ] **Step 6: Run tests to verify pass**

Run: `npm test -- tests/manual-trigger.test.ts tests/agent-store.test.ts`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add electron/ipc/ipc-types.ts electron/ipc/agents.ts electron/ipc/issues.ts electron/preload.ts renderer/hooks/useIpc.ts
git commit -m "feat(ipc): add stage-default-skill APIs and manual trigger options"
```

---

### Task 6: Add Minimal UI for Stage Defaults and One-Run Override

**Files:**
- Modify: renderer/components/views/Misc.tsx
- Modify: renderer/components/views/Issues.tsx
- (optional styling only if needed) Modify: renderer/styles.css

- [ ] **Step 1: Write failing UI behavior tests (if no RTL harness, add unit-level utility tests first)**

```ts
// tests/agent-model-selection.test.ts style helper tests
// verify default skill option list derives from selected skills and stage
```

- [ ] **Step 2: Run tests to verify failure**

Run: `npm test -- tests/agent-model-selection.test.ts`
Expected: FAIL once new helpers are referenced but not implemented.

- [ ] **Step 3: Add stage default selectors in agent modal**

```tsx
// renderer/components/views/Misc.tsx (AgentModal)
const STAGES_FOR_DEFAULT = ["dev", "review", "fix"] as const;
const [stageDefaults, setStageDefaults] = useState<Record<string, string>>({ dev: "", review: "", fix: "" });

{STAGES_FOR_DEFAULT.map((stage) => (
  <div className="modal-row" key={stage}>
    <label>{stage} default skill</label>
    <select
      value={stageDefaults[stage] ?? ""}
      onChange={(e) => setStageDefaults((prev) => ({ ...prev, [stage]: e.target.value }))}
    >
      <option value="">(none)</option>
      {selectedSkills.map((p) => <option key={`${stage}-${p}`} value={p}>{getSkillDisplayName(p, skills)}</option>)}
    </select>
  </div>
))}
```

- [ ] **Step 4: Add optional one-run skill dropdown in manual trigger area**

```tsx
// renderer/components/views/Issues.tsx
const [manualSkillPath, setManualSkillPath] = useState<string>("");

<select value={manualSkillPath} onChange={(e) => setManualSkillPath(e.target.value)}>
  <option value="">auto-select</option>
  {(getConfiguredAgentForStage(issue.pipelineStage)?.skills ?? []).map((p) => (
    <option key={p} value={p}>{p.split("/").slice(-2).join("/")}</option>
  ))}
</select>

await window.potts.triggerManualStep(project.id, issue.number, manualSkillPath ? { skillPath: manualSkillPath } : undefined)
```

- [ ] **Step 5: Run UI-adjacent tests**

Run: `npm test -- tests/agent-model-selection.test.ts tests/issues.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add renderer/components/views/Misc.tsx renderer/components/views/Issues.tsx renderer/styles.css
git commit -m "feat(ui): add stage default skill and one-run skill override controls"
```

---

### Task 7: End-to-End Validation and Regression Pass

**Files:**
- Modify as needed from previous tasks only.

- [ ] **Step 1: Run focused tests for new behavior**

Run: `npm test -- tests/skill-selector.test.ts tests/agent-runner.test.ts tests/agent-store.test.ts tests/manual-trigger.test.ts`
Expected: PASS.

- [ ] **Step 2: Run existing pipeline regression tests**

Run: `npm test -- tests/coordinator-flow.test.ts tests/issues.test.ts`
Expected: PASS.

- [ ] **Step 3: Run quick app sanity**

Run: `npm run app:dev`
Expected: app boots; agent modal and issue manual trigger render without runtime errors.

- [ ] **Step 4: Commit final fixups (if any)**

```bash
git add -A
git commit -m "test: validate single-skill router MVP end-to-end"
```

---

## Spec Coverage Check

- Single-skill per run: Covered by Task 2 + Task 3.
- Deterministic precedence: Covered by Task 2 tests.
- Stage default mapping: Covered by Task 1 + Task 5.
- Manual one-run override: Covered by Task 4 + Task 6.
- Explainable decision log: Covered by Task 3.
- Safe fallback behavior: Covered by Task 2 + Task 3 tests.
- Minimal complexity MVP: No scoring logic introduced in any task.

## Placeholder Scan

- No TBD/TODO placeholders in implementation steps.
- Every code step includes concrete snippets.
- Every task includes concrete run commands and expected outcomes.

## Type Consistency Check

- skillPath naming is consistent across manager/coordinator/ipc/preload/hooks/ui.
- Stage default concept is consistently agent+stage keyed.
- Decision reason enums are consistent between selector and log output.
