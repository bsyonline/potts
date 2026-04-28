# Manual Trigger Mode Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** When a project is paused, users can open an issue detail page, see the current-stage agent, and trigger a single pipeline step that runs immediately on selection.

**Architecture:** Extract `runActiveIssue()` from `Coordinator.tick()` to share logic between auto and manual paths. `CoordinatorManager.triggerManualStep()` guards against concurrent auto-runs, then delegates to `Coordinator.tickForIssue()`. A new `AgentTriggerPanel` React component appears in the issue detail only when the project is paused.

**Tech Stack:** TypeScript, Electron IPC (ipcMain.handle / contextBridge), React, Vitest

---

## File Map

| File | Change |
|------|--------|
| `src/coordinator.ts` | Extract `private runActiveIssue()`, add public `tickForIssue()` |
| `src/coordinator-manager.ts` | Add `triggerManualStep()` with running guard |
| `electron/ipc/ipc-types.ts` | Add `TRIGGER_MANUAL_STEP` IPC constant |
| `electron/ipc/issues.ts` | Register `TRIGGER_MANUAL_STEP` handler |
| `electron/preload.ts` | Expose `triggerManualStep` on `window.potts` |
| `renderer/hooks/useIpc.ts` | Add `triggerManualStep` to `Window.potts` type |
| `renderer/components/views/Issues.tsx` | Add `AgentTriggerPanel`, thread `onSync` into `IssueDetail` |
| `tests/manual-trigger.test.ts` | New — guard condition tests for `triggerManualStep` |

---

## Task 1: Refactor `Coordinator` — extract `runActiveIssue` and add `tickForIssue`

**Files:**
- Modify: `src/coordinator.ts`

- [ ] **Step 1: Add `readPipelineStage` import to `coordinator.ts`**

Open `src/coordinator.ts`. Add `readPipelineStage` to the import from `./github/labels.js`:

```typescript
import { fixingLevel, reviewLevel, roleForStage, selfFixingLevel, transition } from "./pipeline/state-machine.js";
import { readPipelineStage } from "./github/labels.js";
```

- [ ] **Step 2: Extract `runActiveIssue` private method**

In `src/coordinator.ts`, after the `pairedFixingStage` helper function and before the `Coordinator` class closing brace, add this private method. It contains everything from the current `tick()` that executes after `activeIssue` is confirmed (starting from the `stage` extraction through to the end of `tick()`):

```typescript
  private async runActiveIssue(client: Octokit, activeIssue: IssueRef): Promise<void> {
    const stage = readPipelineStage(activeIssue.labels) as PipelineStage | null;
    if (!stage) return;

    const role = roleForStage(stage);
    if (!role) {
      console.log("runActiveIssue: active issue has no runnable role", { issueNumber: activeIssue.number, stage });
      return;
    }

    console.log("runActiveIssue: running agent", { issueNumber: activeIssue.number, stage, role });

    const branch = issueBranchName(activeIssue);
    ensureBranch(this.config, branch);

    try {
      const baseBranch = this.config.baseBranch ?? "main";
      const branchHasWork = isBranchAheadOfBase(this.config, branch, baseBranch);
      if (branchHasWork) {
        const mergedPr = await findMergedPullRequest(client, this.config, branch);
        if (mergedPr) {
          console.log("runActiveIssue: branch already merged, auto-advancing to done", {
            issueNumber: activeIssue.number,
            branch,
            prNumber: mergedPr.number,
          });
          await addIssueComment(
            client, this.config, activeIssue,
            `Auto-resolved: PR #${mergedPr.number} was already merged into \`${this.config.baseBranch}\`. Marking as done.`
          );
          await setPipelineStage(client, this.config, activeIssue, "done");
          checkoutBaseBranch(this.config);
          this.onEvent?.({ type: "stage-changed", issueNumber: activeIssue.number, from: stage, to: "done", summary: `PR #${mergedPr.number} already merged` });
          return;
        }
      }
    } catch {
      // Non-fatal
    }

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

        if (next.nextStage === "done" && (signal.outcome === "approved" || selfFixingLevel(stage) !== null)) {
          const prRef = await ensurePullRequest(client, this.config, activeIssue, branch);
          await mergePullRequest(client, this.config, prRef.number);
          checkoutBaseBranch(this.config);
        }

        this.taskStore.markSucceeded(task.id, signal);

        console.log("runActiveIssue: received signal", {
          issueNumber: activeIssue.number,
          stage,
          role,
          signalType: signal.type,
          outcome: signal.outcome ?? null,
          nextStage: next.nextStage
        });

        await addIssueComment(client, this.config, activeIssue, buildStageSummary(role, stage, signal));
        await setPipelineStage(client, this.config, activeIssue, next.nextStage);
        this.onEvent?.({ type: 'stage-changed', issueNumber: activeIssue.number, from: stage, to: next.nextStage, summary: signal.summary });
        console.log("runActiveIssue: updated issue stage", { issueNumber: activeIssue.number, nextStage: next.nextStage });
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
          console.log("runActiveIssue: retry scheduled", {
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

    console.log("runActiveIssue: received signal", {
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
    this.onEvent?.({ type: 'stage-changed', issueNumber: activeIssue.number, from: stage, to: next.nextStage, summary: signal.summary });
    console.log("runActiveIssue: updated issue stage", { issueNumber: activeIssue.number, nextStage: next.nextStage });
  }
```

Note: `runActiveIssue` also needs the `Octokit` type import. Add it at the top of `coordinator.ts`:

```typescript
import type { Octokit } from "@octokit/rest";
```

- [ ] **Step 3: Refactor `tick()` to call `runActiveIssue`**

Replace the body of `tick()` after the `if (!activeIssue)` block so that instead of duplicating the agent-running logic, it calls the extracted method. The new `tick()` body:

```typescript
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

    await this.runActiveIssue(client, activeIssue);
  }
```

- [ ] **Step 4: Add `tickForIssue` public method**

Add this method to the `Coordinator` class, after `tick()`:

```typescript
  async tickForIssue(issueNumber: number): Promise<void> {
    const client = createGitHubClient(this.config);
    const issues = await listOpenIssues(client, this.config);
    const issue = issues.find((i) => i.number === issueNumber);
    if (!issue) throw new Error(`Issue #${issueNumber} not found among open issues`);

    const stage = readPipelineStage(issue.labels);

    if (!stage || stage === "todo") {
      console.log("tickForIssue: starting dev stage", { issueNumber });
      checkoutBaseBranch(this.config);
      const branch = issueBranchName(issue);
      ensureBranch(this.config, branch);
      await setPipelineStage(client, this.config, issue, "in_dev");
      await addIssueComment(
        client,
        this.config,
        issue,
        [
          "Status update: in_dev",
          "",
          "Manually triggered dev stage.",
          `Working branch: ${branch}`,
        ].join("\n")
      );
      this.onEvent?.({ type: "stage-changed", issueNumber, from: stage ?? "todo", to: "in_dev" });
      return;
    }

    if (stage === "done" || stage === "blocked") {
      throw new Error(`Issue #${issueNumber} is in stage '${stage}' and cannot be triggered`);
    }

    await this.runActiveIssue(client, issue);
  }
```

- [ ] **Step 5: Build to verify no TypeScript errors**

```bash
npm run build
```

Expected: exits 0, no errors. If you see "Property 'tickForIssue' does not exist", you likely missed adding it inside the class body.

- [ ] **Step 6: Commit**

```bash
git add src/coordinator.ts
git commit -m "refactor: extract runActiveIssue, add tickForIssue to Coordinator"
```

---

## Task 2: Add `triggerManualStep` to `CoordinatorManager` with tests

**Files:**
- Modify: `src/coordinator-manager.ts`
- Create: `tests/manual-trigger.test.ts`

- [ ] **Step 1: Write the failing tests**

Create `tests/manual-trigger.test.ts`:

```typescript
import { afterEach, describe, expect, it, vi } from "vitest";
import { CoordinatorManager } from "../src/coordinator-manager.js";

vi.mock("../src/coordinator.js", () => ({
  Coordinator: vi.fn().mockImplementation(() => ({
    tick: vi.fn().mockResolvedValue(undefined),
    tickForIssue: vi.fn().mockResolvedValue(undefined),
  })),
}));

const testConfig = {
  id: "test-project",
  name: "Test Project",
  githubToken: "test-token",
  githubOwner: "owner",
  githubRepo: "repo",
  baseBranch: "main",
  gitRemote: "origin",
  pollIntervalMs: 999999,
  agentTimeoutMs: 0,
  agentIdleTimeoutMs: 300000,
  agentMaxRetries: 3,
  coordinatorDbPath: ":memory:",
  workspacePath: "/tmp/test",
  reviewLayers: 1,
  maxReviewFixLoops: 3,
  devCommand: "echo dev",
  reviewCommands: ["echo rev1", "echo rev2", "echo rev3"] as [string, string, string],
  fixCommands: ["echo fix1", "echo fix2", "echo fix3"] as [string, string, string],
  verifyCommand: "echo verify",
};

describe("CoordinatorManager.triggerManualStep", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("throws if the project id is unknown", async () => {
    const manager = new CoordinatorManager([testConfig]);
    await expect(manager.triggerManualStep("unknown-project", 1)).rejects.toThrow(
      "Project unknown-project not found"
    );
  });

  it("throws if the project is currently running", async () => {
    vi.useFakeTimers();
    const manager = new CoordinatorManager([testConfig]);
    manager.startProject("test-project");
    await expect(manager.triggerManualStep("test-project", 1)).rejects.toThrow(
      "Cannot trigger manual step while project is running"
    );
    manager.stopProject("test-project");
  });

  it("calls coordinator.tickForIssue with the issue number when project is stopped", async () => {
    const { Coordinator } = await import("../src/coordinator.js");
    const manager = new CoordinatorManager([testConfig]);
    await manager.triggerManualStep("test-project", 42);
    const mockCoordinator = vi.mocked(Coordinator).mock.results[0].value as { tickForIssue: ReturnType<typeof vi.fn> };
    expect(mockCoordinator.tickForIssue).toHaveBeenCalledWith(42);
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

```bash
npm test -- --reporter=verbose tests/manual-trigger.test.ts
```

Expected: 3 tests fail with errors like `manager.triggerManualStep is not a function`.

- [ ] **Step 3: Implement `triggerManualStep` in `CoordinatorManager`**

Add this method to `src/coordinator-manager.ts`, after `getTaskStore`:

```typescript
  async triggerManualStep(projectId: string, issueNumber: number): Promise<void> {
    const entry = this.entries.get(projectId)
    if (!entry) throw new Error(`Project ${projectId} not found`)
    if (entry.running) throw new Error(`Cannot trigger manual step while project is running`)
    await entry.coordinator.tickForIssue(issueNumber)
  }
```

- [ ] **Step 4: Run the tests to verify they pass**

```bash
npm test -- --reporter=verbose tests/manual-trigger.test.ts
```

Expected: 3 tests pass.

- [ ] **Step 5: Run full test suite to check for regressions**

```bash
npm test
```

Expected: all tests pass.

- [ ] **Step 6: Commit**

```bash
git add src/coordinator-manager.ts tests/manual-trigger.test.ts
git commit -m "feat: add triggerManualStep to CoordinatorManager"
```

---

## Task 3: IPC wiring — `TRIGGER_MANUAL_STEP` channel

**Files:**
- Modify: `electron/ipc/ipc-types.ts`
- Modify: `electron/ipc/issues.ts`
- Modify: `electron/preload.ts`
- Modify: `renderer/hooks/useIpc.ts`

- [ ] **Step 1: Add IPC constant to `ipc-types.ts`**

In `electron/ipc/ipc-types.ts`, add `TRIGGER_MANUAL_STEP` to the `IPC` object:

```typescript
export const IPC = {
  GET_PROJECTS:           'potts:get-projects',
  GET_ISSUES:             'potts:get-issues',
  GET_TASKS:              'potts:get-tasks',
  GET_DIFF:               'potts:get-diff',
  GET_SETTINGS:           'potts:get-settings',
  UPDATE_SETTINGS:        'potts:update-settings',
  START_PROJECT:          'potts:start-project',
  STOP_PROJECT:           'potts:stop-project',
  WINDOW_CONTROL:         'potts:window-control',
  GET_AGENTS:             'potts:get-agents',
  UPDATE_AGENTS:          'potts:update-agents',
  ADD_PROJECT:            'potts:add-project',
  TRIGGER_MANUAL_STEP:    'potts:trigger-manual-step',
  TICK:                   'potts:tick',
  STAGE_CHANGED:          'potts:stage-changed',
} as const
```

- [ ] **Step 2: Register the IPC handler in `issues.ts`**

At the end of the `registerIssuesHandler` function in `electron/ipc/issues.ts`, add:

```typescript
  ipcMain.handle(
    IPC.TRIGGER_MANUAL_STEP,
    async (_, { projectId, issueNumber }: { projectId: string; issueNumber: number }): Promise<void> => {
      await manager.triggerManualStep(projectId, issueNumber)
    }
  )
```

- [ ] **Step 3: Expose `triggerManualStep` in `preload.ts`**

In `electron/preload.ts`, add to the `contextBridge.exposeInMainWorld` object:

```typescript
  triggerManualStep: (projectId: string, issueNumber: number): Promise<void> =>
    ipcRenderer.invoke(IPC.TRIGGER_MANUAL_STEP, { projectId, issueNumber }),
```

- [ ] **Step 4: Add type declaration in `useIpc.ts`**

In `renderer/hooks/useIpc.ts`, add `triggerManualStep` to the `Window.potts` interface inside `declare global`:

```typescript
      triggerManualStep: (projectId: string, issueNumber: number) => Promise<void>
```

Place it after `addProject` and before `windowControl`.

- [ ] **Step 5: Build to verify no TypeScript errors**

```bash
npm run build
```

Expected: exits 0.

- [ ] **Step 6: Commit**

```bash
git add electron/ipc/ipc-types.ts electron/ipc/issues.ts electron/preload.ts renderer/hooks/useIpc.ts
git commit -m "feat: add TRIGGER_MANUAL_STEP IPC channel"
```

---

## Task 4: `AgentTriggerPanel` UI component

**Files:**
- Modify: `renderer/components/views/Issues.tsx`

- [ ] **Step 1: Add the `stageToTriggerLabel` helper and `AgentTriggerPanel` component**

At the bottom of `renderer/components/views/Issues.tsx`, after the `IssueDetail` component, add:

```typescript
function stageToTriggerLabel(pipelineStage: string): { stageLabel: string; buttonLabel: string } | null {
  if (!pipelineStage || pipelineStage === 'done' || pipelineStage === 'blocked') return null
  if (pipelineStage === 'todo' || pipelineStage === 'in_dev') {
    return { stageLabel: 'Dev stage', buttonLabel: 'Run Dev Agent' }
  }
  if (pipelineStage.startsWith('review_') || pipelineStage === 'verifying') {
    return { stageLabel: 'Review stage', buttonLabel: 'Run Review Agent' }
  }
  if (pipelineStage.startsWith('fixing_')) {
    return { stageLabel: 'Fix stage', buttonLabel: 'Run Fix Agent' }
  }
  if (pipelineStage.startsWith('self_fixing_')) {
    return { stageLabel: 'Self-fix stage', buttonLabel: 'Run Review Agent' }
  }
  return null
}

const AgentTriggerPanel = ({ issue, projectId, onSync }: {
  issue: IssueUI
  projectId: string
  onSync: () => void
}) => {
  const [running, setRunning] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  const trigger = stageToTriggerLabel(issue.pipelineStage)
  if (!trigger) return null

  const handleTrigger = async () => {
    if (running) return
    setRunning(true)
    setError(null)
    try {
      await window.potts.triggerManualStep(projectId, issue.number)
    } catch (e) {
      setError(String(e))
    } finally {
      setRunning(false)
      onSync()
    }
  }

  return (
    <div className="issue-section issue-trigger-panel">
      <div className="section-label">{trigger.stageLabel}</div>
      {error && (
        <div className="trigger-error">
          <Icon name="warning" size={13} /> {error}
        </div>
      )}
      <button
        className="btn btn-primary"
        onClick={handleTrigger}
        disabled={running}
        style={{ marginTop: 8 }}
      >
        <Icon name={running ? 'loader' : 'play'} size={13} />
        {running ? 'Running…' : trigger.buttonLabel}
      </button>
    </div>
  )
}
```

- [ ] **Step 2: Add `onSync` prop to `IssueDetail` and render `AgentTriggerPanel`**

In `Issues.tsx`, update the `IssueDetail` component signature to accept `onSync`:

```typescript
const IssueDetail = ({ issue, agents, onOpenReview, project, onSync }: {
  issue: IssueUI
  agents: SimAgent[]
  onOpenReview: (issue: IssueUI) => void
  project: ProjectInfo
  onSync: () => void
}) => {
```

Then, at the end of the returned JSX inside `IssueDetail`, just before the closing `</div>` of `issue-detail-body`, add the trigger panel — but only when the project is paused and we're in Electron:

```typescript
        {!project.running && typeof window !== 'undefined' && window.potts && (
          <AgentTriggerPanel
            issue={issue}
            projectId={project.id}
            onSync={onSync}
          />
        )}
```

- [ ] **Step 3: Thread `onSync` from `IssuesView` to `IssueDetail`**

In `IssuesView`, find the line that renders `IssueDetail`:

```typescript
<IssueDetail issue={selected} agents={agents} onOpenReview={onOpenReview} project={project} />
```

Replace with:

```typescript
<IssueDetail issue={selected} agents={agents} onOpenReview={onOpenReview} project={project} onSync={onSync ?? (() => {})} />
```

- [ ] **Step 4: Add `import React` (check if needed)**

The `AgentTriggerPanel` uses `React.useState`. Check the top of `Issues.tsx` — if it only has `import React, { useState } from 'react'`, update to:

```typescript
import React, { useState } from 'react'
```

`React.useState` will work with the default import already present. No change needed if `import React` is already there.

- [ ] **Step 5: Build to verify no TypeScript errors**

```bash
npm run build
```

Expected: exits 0. Common errors to fix:
- `Property 'triggerManualStep' does not exist on type` → check Task 3 Step 4 was applied to `useIpc.ts`
- `Property 'play' does not exist` → check icon names in `ui.tsx`

- [ ] **Step 6: Check available icon names**

```bash
grep -o "name === '[^']*'" renderer/components/ui.tsx | sort -u | head -30
```

If `'play'` is not in the output, find the closest equivalent (e.g. `'arrow-right'`, `'run'`, `'sparkle'`) and use that in `AgentTriggerPanel` instead.

- [ ] **Step 7: Run full test suite**

```bash
npm test
```

Expected: all tests pass.

- [ ] **Step 8: Commit**

```bash
git add renderer/components/views/Issues.tsx
git commit -m "feat: add AgentTriggerPanel to issue detail for manual pipeline step"
```

---

## Task 5: Add CSS for the trigger panel

**Files:**
- Modify: `renderer/styles.css`

- [ ] **Step 1: Check if `.issue-trigger-panel` and `.trigger-error` already have styles**

```bash
grep -n "trigger" renderer/styles.css
```

If no matches, add styles.

- [ ] **Step 2: Add trigger panel styles**

In `renderer/styles.css`, in the section with other `.issue-section` styles, add:

```css
.issue-trigger-panel {
  border-top: 1px solid var(--border);
  padding-top: 16px;
  margin-top: 8px;
}

.trigger-error {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--text-danger, oklch(55% 0.2 25));
  margin-bottom: 8px;
}
```

- [ ] **Step 3: Commit**

```bash
git add renderer/styles.css
git commit -m "style: add trigger panel styles for manual step UI"
```

---

## Self-Review Checklist (completed inline)

**Spec coverage:**
- ✅ Pause = manual control enabled, Run = no trigger shown (`!project.running` gate in `AgentTriggerPanel`)
- ✅ Issue detail page is the entry point (`IssueDetail` in `Issues.tsx`)
- ✅ Only stage-appropriate agents shown (`stageToTriggerLabel` maps `pipelineStage` → button label)
- ✅ Single step execution (`tickForIssue` runs one tick and stops)
- ✅ Auto-trigger on selection (click button = immediate fire, no confirm)
- ✅ `todo` issues handled in `tickForIssue` (moves to `in_dev` first)
- ✅ `done`/`blocked` issues have panel hidden (`stageToTriggerLabel` returns `null`)
- ✅ Guard: running project rejects `triggerManualStep` with clear error
- ✅ Guard: unknown project rejects with clear error
- ✅ Live event refresh: `coordinator.tickForIssue` fires `stage-changed` events that flow through `events.ts` → renderer's `useLiveIssueRefresh` → `reloadIssues()`; plus `onSync()` is called on panel completion as a fallback

**Type consistency:** `triggerManualStep(projectId: string, issueNumber: number)` is consistent across `coordinator-manager.ts`, `issues.ts`, `preload.ts`, `useIpc.ts`, and `AgentTriggerPanel`.

**No placeholders:** All steps contain actual code.
