# Manual Trigger Mode — Design Spec

**Date:** 2026-04-28  
**Status:** Approved

## Overview

Add a manual trigger capability to Potts. When a project is paused, users can open an issue's detail page and select the appropriate agent to execute a single pipeline step. This replaces the need for a separate "mode" concept — paused state naturally grants manual control.

## Core Constraint

Running and manual are mutually exclusive: when the project is running (auto polling), no manual trigger is available. When paused, manual triggers are enabled. No new mode toggle UI is needed.

## User Flow

1. User pauses the project (existing Run/Pause button)
2. User opens an issue in the Issues detail view
3. A **agent trigger panel** appears at the bottom of the issue detail (only visible when paused)
4. The panel shows the agent role(s) valid for the issue's current pipeline stage
5. User selects an agent — execution fires immediately, no extra confirm button
6. Panel enters loading state while the step runs
7. On completion, the issue data refreshes and the panel updates to reflect the new stage

## Agent Selection Rules

The trigger panel displays only agents valid for the issue's current pipeline stage, using the existing `roleForStage()` mapping:

| Pipeline Stage | Shown agents |
|---|---|
| `todo` / `in_dev` | Dev agents |
| `review_1/2/3` / `verifying` | Review agents |
| `fixing_1/2/3` | Fix agents |
| `self_fixing_N` | Review agents (reviewer-as-fixer mode) |
| `done` / `blocked` | None (panel hidden) |

If only one agent is valid for the current stage (which is the common case today), it is shown as a single button rather than a dropdown. When multiple agents are configured for a role, they are shown as a selector.

## Architecture

### Backend

**`Coordinator.tickForIssue(issueNumber: number): Promise<void>`**  
New method extracted from the existing `tick()`. Runs one pipeline step for the specified issue at its current stage. Skips the "pick next todo issue" logic entirely. The existing `tick()` is refactored to call this after issue selection, so no logic is duplicated.

**`CoordinatorManager.triggerManualStep(projectId: string, issueNumber: number): Promise<void>`**  
New public method. Validates the project exists and is not currently running (throws if running). Finds the issue's current stage via GitHub labels, then calls `coordinator.tickForIssue(issueNumber)`. Emits the same `stage-changed` events as the auto path.

**New IPC channel: `TRIGGER_MANUAL_STEP`** (`potts:trigger-manual-step`)  
Registered in `electron/ipc/issues.ts`. Receives `{ projectId: string, issueNumber: number }`. Returns `void` on success, throws on error. Added to `IPC` constants in `ipc-types.ts` and exposed via `window.potts` in `preload.ts`.

### Frontend

**`IssuesView` / issue detail panel**  
When `project.running === false` and the issue's `pipelineStage` has a valid agent role, render an **AgentTriggerPanel** component below the issue body.

**`AgentTriggerPanel` component**  
Props: `issue: IssueUI`, `projectId: string`, `running: boolean`  
- Hidden entirely when `running === true` or stage is `done`/`blocked`
- Derives the valid role(s) from `issue.pipelineStage` using a client-side mapping mirroring `roleForStage()`
- On agent selection: calls `window.potts.triggerManualStep({ projectId, issueNumber })`, shows a spinner, then calls `onSync()` to refresh the issue list
- Handles errors with an inline error message (does not throw to the top level)

## Data Flow

```
User selects agent
  → window.potts.triggerManualStep({ projectId, issueNumber })  [IPC invoke]
  → CoordinatorManager.triggerManualStep()
  → coordinator.tickForIssue(issueNumber)
  → [same agent execution path as auto tick]
  → onEvent({ type: 'stage-changed', ... })  [pushed to renderer via TICK event]
  → renderer refreshes issue list
```

## Error Handling

- If `triggerManualStep` is called while the project is running, the backend throws and the panel shows an error state
- If the agent execution fails, the error is surfaced in the panel (same as how blocked/failed tasks appear in the existing UI)
- Network/GitHub errors propagate as IPC errors and are shown inline in the panel

## Out of Scope

- Triggering multiple issues in parallel in manual mode
- Changing which stage an issue is at (only execute the current stage, no stage override)
- Scheduling or queuing manual triggers
- Any changes to the auto polling behavior
