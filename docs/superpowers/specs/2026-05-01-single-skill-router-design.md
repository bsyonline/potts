# Single-Skill Router for Multi-Skill Agents — Design Spec

Date: 2026-05-01
Status: Draft

## Overview

Potts currently prepends all configured skills into the runtime prompt for an agent. This makes behavior hard to predict when an agent has multiple skills. We need a simpler and more explainable mechanism that selects exactly one skill per run, optimized for the current task context while keeping implementation and user understanding costs low.

Primary goal:
- Select one most suitable skill for the current run.

Secondary goals:
- Keep selection deterministic in MVP.
- Make every selection explainable in one short reason string.
- Defer complex scoring and learning until after MVP proves stable.

## Non-Goals (MVP)

- No probabilistic or ML-based skill selection.
- No complex rule editor UI.
- No multi-skill composition in one run.
- No automatic weight tuning.

## Current Behavior

At runtime, Potts builds prompt parts in this order:
1. All skill files listed on the selected agent.
2. Agent custom prompt.
3. Stage task prompt.

If a skill file is unreadable, it is silently skipped.

Result: multi-skill conflicts are possible, and users cannot easily tell which skill meaningfully guided the run.

## Proposed Behavior

For each run, Potts selects at most one skill and injects only that skill content.

Selection precedence (MVP):
1. Manual one-run override (manual trigger only).
2. Stage default skill for this agent and stage (if configured).
3. First available skill from agent skill list (stable order).
4. No skill injected.

Availability checks:
- Skill path exists and is readable.
- Skill is still part of the agent skill list.
- Stage default references a valid skill.

If selected skill fails availability checks, fall through to next precedence level.

## Architecture

### 1) Skill Selector

Add a small selector module in runner layer:
- Inputs: issue number, stage, role, selected agent, run mode (auto/manual), optional manual override skill path.
- Output: selectedSkillPath | null plus reason metadata.

The selector does not inspect skill file content semantics in MVP.

### 2) Prompt Builder Update

Replace "inject all agent skills" with:
- inject selected skill only (if any), then agent prompt, then base prompt.

### 3) Decision Logging

Emit a compact decision line before agent execution:
- selected_skill=<path|none>
- reason=<manual_override|stage_default|first_available|no_skill>
- stage=<stage>
- fallback=<true|false>

This appears in agent output stream and coordinator logs.

## Data Model Changes (MVP)

Add one lightweight table:

```sql
CREATE TABLE IF NOT EXISTS agent_stage_default_skill (
  agent_id    INTEGER NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
  stage       TEXT    NOT NULL,
  skill_path  TEXT    NOT NULL,
  PRIMARY KEY (agent_id, stage)
);
```

Why this shape:
- Minimal migration risk.
- Clear mapping for users: one agent, one stage, one default skill.
- No JSON policy blobs.

## IPC and UI Changes (MVP)

### IPC

Add endpoints:
- getAgentStageDefaultSkill(projectId, agentId, stage)
- setAgentStageDefaultSkill(projectId, agentId, stage, skillPath)
- deleteAgentStageDefaultSkill(projectId, agentId, stage)

Manual trigger endpoint accepts optional one-run skill override:
- triggerManualStep(projectId, issueNumber, options?)
- options: { skillPath?: string }

### UI

Agent edit UI:
- Keep existing multi-skill list.
- Add optional stage default selectors for dev/review/fix in MVP.
- Keep defaults optional.

Issue manual trigger UI:
- Optional "Run with skill" dropdown for current stage.
- Defaults to "auto-select".
- Override affects current run only.

No extra UI shown during automatic pipeline polling.

## Data Flow

1. Coordinator resolves agent for issue+stage.
2. Runner asks selector for one skill.
3. Selector returns skill path or null with reason.
4. Runner builds prompt using only selected skill.
5. Runner emits decision log line.
6. Agent executes as usual.

## Error Handling

- Stage default points to missing/unreadable skill: log invalid default and fallback.
- Agent has empty skills list: reason=no_skill.
- Manual override references unknown skill: ignore override, fallback path continues, and log reason.
- Selector failures should never block stage execution; safe fallback is no skill.

## Testing Strategy

### Unit

- Selector precedence order.
- Fallback chain correctness.
- Availability checks.
- Deterministic first-available behavior.

### Integration

- Runner injects only one skill section.
- Decision log line emitted for all branches.
- Manual override works only for manual trigger runs.

### Regression

- Existing agent execution succeeds when no defaults are configured.
- Existing multi-skill agents continue to run with first-available fallback.

## Rollout Plan

Phase 1 (MVP):
- Single-skill selector with deterministic rules.
- Stage default mapping table.
- Manual one-run override in manual trigger.
- Decision logging.
- Stage defaults are configurable for dev/review/fix only.
- First-available fallback uses persisted agent.skills array order.

Phase 2 (optional):
- Lightweight scoring only when multiple skills are eligible.
- Feature flag off by default.

## Acceptance Criteria

- Each run uses at most one skill.
- Users can explain selection from one log line.
- No additional user action required for auto mode.
- Behavior remains deterministic with same inputs.
- Missing skill files do not block execution.
