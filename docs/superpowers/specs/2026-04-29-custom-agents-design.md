# Custom Agents & Extended Pipeline — Design Spec

**Date:** 2026-04-29
**Status:** Approved

## Overview

Replace the fixed role-based agent configuration (`[agent.dev]`, `[agent.review_1]`, etc.) with a fully custom agent system. Users create named agents with roles, models, custom prompts, and superpowers skills. An extended pipeline adds brainstorm / design / plan stages before development. Agents are assigned to pipeline stages globally and can be overridden per issue in manual mode.

## Core Concepts

**Agent** — a named, user-created entity with a role, model, optional custom prompt, and zero or more superpowers skills. Agents are reusable across stages and projects.

**Role** — the agent's capability category. Each pipeline stage accepts only agents of the matching role.

**Skill** — a superpowers skill file whose content is injected into the agent's prompt at execution time.

**Pipeline config** — per-project mapping of stage → agent. Defines which agent runs each stage and which pre-dev stages are enabled.

**Issue override** — a one-off assignment of a specific agent to a specific issue+stage, overriding the pipeline default. Used in manual mode.

## Pipeline Stages

Unified naming (all verb stems, numbered suffixes where applicable):

```
todo → brainstorm → design → plan → dev
     → review_1/2/3 → fix_1/2/3 → self_fix_N
     → verify → done / blocked
```

**Stage → Role mapping:**

| Stage | Role |
|---|---|
| `brainstorm` | `brainstormer` |
| `design` | `designer` |
| `plan` | `planner` |
| `dev` | `developer` |
| `review_N` | `reviewer` |
| `fix_N` | `fixer` |
| `self_fix_N` | `reviewer` |
| `verify` | `verifier` |

**Pre-dev stages** (brainstorm / design / plan) are optional per project. Each runs once — no review-fix loop. Output is a markdown file committed to the issue branch (e.g. `docs/brainstorm.md`, `docs/design.md`, `docs/plan.md`). File content is passed as `extraContext` to subsequent stages.

**Stage without assigned agent:** coordinator logs a warning and skips that stage (does not block the pipeline).

## Agent Definition

Stored in SQLite (`agents` table). No longer in `potts.toml`.

```typescript
interface AgentDefinition {
  id: string           // user-chosen or auto-generated
  name: string         // display name, e.g. "Alice"
  role: AgentRole      // developer | reviewer | fixer | verifier |
                       // brainstormer | designer | planner
  model?: string       // e.g. "anthropic/claude-sonnet-4-6"
  backend?: string     // e.g. "opencode"
  command?: string     // full command override (takes precedence over model/backend)
  prompt?: string      // custom instructions injected into every prompt for this agent
  skills: string[]     // list of skill IDs or absolute paths
}
```

## Skills

A skill is a superpowers skill file. When an agent executes, all assigned skills are read from disk and prepended to the task prompt:

```
[skill: test-driven-development — full file content]
---
[skill: another-skill — full file content]
---
[agent.prompt — custom instructions]
---
[task prompt]
```

**Discovery:** the UI scans `~/.claude/plugins/cache/superpowers-marketplace/superpowers/*/skills/` and presents found skills as a multi-select list. Users can also enter a path manually.

**Failure handling:** if a skill file cannot be read, log a warning and skip it. Agent execution continues.

## Storage: SQLite Schema

Two new tables in `.potts/coordinator.sqlite`:

```sql
CREATE TABLE agents (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  role        TEXT NOT NULL,
  model       TEXT,
  backend     TEXT,
  command     TEXT,
  prompt      TEXT,
  skills      TEXT NOT NULL DEFAULT '[]',  -- JSON array
  created_at  INTEGER NOT NULL
);

CREATE TABLE pipeline_config (
  project_id  TEXT NOT NULL,
  stage       TEXT NOT NULL,
  agent_id    TEXT REFERENCES agents(id) ON DELETE SET NULL,
  enabled     INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (project_id, stage)
);

CREATE TABLE issue_agent_override (
  project_id   TEXT NOT NULL,
  issue_number INTEGER NOT NULL,
  stage        TEXT NOT NULL,
  agent_id     TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
  PRIMARY KEY (project_id, issue_number, stage)
);
```

**`potts.toml`** retains only static project config (`[[projects]]`, global `[agent]` defaults, settings). Agent data moves entirely to SQLite.

**Backward compatibility:** on first startup after upgrade, existing `[agent.dev]`, `[agent.review_1]` etc. from `potts.toml` are read and migrated into the `agents` table as default agents, then ignored on subsequent reads.

## Agent Execution Logic

`agent-runner.ts` resolution order when running a stage for an issue:

1. Check `issue_agent_override` for `(project_id, issue_number, stage)` → use that agent
2. Fall back to `pipeline_config` for `(project_id, stage)` → use that agent
3. Fall back to legacy `potts.toml` `[agent.*]` config (compatibility)
4. No agent found → skip stage, log warning

Before spawning the command, build the final prompt:
```
skill_1_content + "\n---\n" + skill_2_content + "\n---\n" + agent.prompt + "\n---\n" + task_prompt
```

## IPC Layer

New channels added to `IPC` constants:

| Channel | Direction | Purpose |
|---|---|---|
| `GET_AGENTS` | req/res | List all agents |
| `CREATE_AGENT` | req/res | Create new agent |
| `UPDATE_AGENT` | req/res | Edit agent fields |
| `DELETE_AGENT` | req/res | Remove agent |
| `GET_PIPELINE_CONFIG` | req/res | Get stage→agent mapping for a project |
| `SET_PIPELINE_CONFIG` | req/res | Update stage→agent assignment |
| `SET_ISSUE_AGENT` | req/res | Override agent for a specific issue+stage |
| `LIST_SKILLS` | req/res | Scan filesystem for available skills |

## UI

### Agents View (replaces current role-config cards)

- Grid of agent cards: name, role pill, model, skill count
- **Add agent** button → modal with fields: name, role (dropdown), model, backend, command (optional), prompt (multiline textarea), skills (multi-select from discovered list + manual input)
- **Edit** / **Delete** (inline confirm) on each card
- Role filter tabs at top

### Pipeline Settings (per-project, in Settings view)

- List of all pipeline stages in order
- Toggle switches for brainstorm / design / plan (enable/disable per project)
- Each active stage: dropdown showing only agents with the matching role. Empty = stage will be skipped.

### Manual Trigger Panel (extends existing `AgentTriggerPanel`)

- Shows all agents whose role matches the current stage (not just the stage default)
- User selects one → triggers execution with that agent
- Selected agent is written to `issue_agent_override` so it persists if the issue is retried

## Backend File Changes

| File | Change |
|---|---|
| `src/pipeline/state-machine.ts` | Add brainstorm/design/plan stages; rename `in_dev → dev`, `fixing_N → fix_N`, `verifying → verify` with migration aliases |
| `src/storage/task-store.ts` | Add agents, pipeline_config, issue_agent_override tables + CRUD methods |
| `src/runner/agent-runner.ts` | Read agent from store, load skills, build compound prompt |
| `src/coordinator.ts` | Use new agent resolution logic; pass pre-dev stage output files as extraContext |
| `electron/ipc/agents.ts` | Full rewrite: CRUD + pipeline config + skill scanner |
| `electron/ipc/ipc-types.ts` | Add `AgentDefinition`, `PipelineConfig`, new IPC constants |
| `electron/preload.ts` | Expose new IPC methods |
| `renderer/hooks/useIpc.ts` | Add hooks for agents, pipeline config, skills |
| `renderer/components/views/Misc.tsx` | New Agents view replacing role config cards |

## Out of Scope

- Parallel agents on the same stage
- Agent versioning or history
- Skills authoring within Potts (skills are read-only, authored externally)
- Changing pipeline stage order (order is fixed, only pre-dev stages are togglable)
