# Agent Tool & Model Selection

**Date:** 2026-04-30  
**Status:** Approved

## Summary

Replace the free-form `command` field on agent definitions with structured `backend` + `model` fields. The shell command is derived at runtime from these two fields using the shared `BACKENDS` map. A new UI picker in the agent creation/edit modal lets users choose the runner tool (claude, codex, opencode) and model.

## Goals

- Users can pick a runner tool (claude / codex / opencode) and model when creating or editing an agent.
- The shell command is always consistent with the backend definition — no manual editing, no stale commands.
- `claude` is added as a first-class backend alongside existing `codex` and `opencode`.
- SQLite agents and TOML-based agents share the same `BACKENDS` definition.

## Non-Goals

- Custom / arbitrary shell commands (removed by design).
- User-defined backends (not needed at this stage).
- Model validation against provider APIs.

## Architecture

### Data Layer — `src/storage/agent-store.ts`

Remove `command TEXT` from the `agents` table. Add two columns:

```sql
backend TEXT NOT NULL DEFAULT 'codex'
model   TEXT
```

**Migration strategy:** On `AgentStore` constructor, inspect `pragma table_info(agents)`. If the `command` column is present (old schema), perform a rename-recreate-copy migration:

1. `ALTER TABLE agents RENAME TO agents_old`
2. `CREATE TABLE agents (… backend, model …)`
3. `INSERT INTO agents SELECT id, name, role, prompt, 'codex', NULL, skills_json, created_at, updated_at FROM agents_old`
4. `DROP TABLE agents_old`

Type changes:

```typescript
// Before
command: string | null

// After
backend: string        // e.g. "claude", "codex", "opencode"
model:   string | null // e.g. "claude-sonnet-4-6", null
```

### Backend Definitions — `src/config.ts`

Export `BACKENDS` so the runner can import it directly:

```typescript
export const BACKENDS: Record<string, (model?: string) => string> = {
  claude: (model?) => model
    ? `claude --dangerously-skip-permissions --model ${model} -p "$AGENT_PROMPT"`
    : `claude --dangerously-skip-permissions -p "$AGENT_PROMPT"`,
  codex: () =>
    `codex exec --ignore-user-config --ignore-rules --full-auto "$AGENT_PROMPT"`,
  opencode: (model?) => model
    ? `opencode run --dangerously-skip-permissions --model ${model} "$AGENT_PROMPT"`
    : `opencode run --dangerously-skip-permissions "$AGENT_PROMPT"`,
}
```

### Runner — `src/runner/agent-runner.ts`

Replace `agent?.command ?? commandForStage(config, stage)` with:

```typescript
import { BACKENDS } from "../config.js"

const command = agent
  ? (BACKENDS[agent.backend]?.(agent.model ?? undefined) ?? commandForStage(config, stage))
  : commandForStage(config, stage)
```

If an agent references an unknown backend, fall back to the stage default rather than crashing.

### IPC Types — `electron/ipc/ipc-types.ts`

`AgentDefinitionUI` and `AgentDefinitionInput`: replace `command: string | null` with:

```typescript
backend: string
model:   string | null
```

### UI — `renderer/components/views/Misc.tsx`

In `AgentModal`, replace the command input with:

1. **Backend selector** (`<select>`): options `claude`, `codex`, `opencode`
2. **Model selector** (`<select>`): options filtered by backend; hidden entirely when backend is `codex` (which ignores model)
3. **Command preview**: read-only monospace text showing the generated command, updated live as backend/model change

Preset model lists (front-end constant):

```typescript
const BACKEND_MODELS: Record<string, string[]> = {
  claude:   ['claude-opus-4-7', 'claude-sonnet-4-6', 'claude-haiku-4-5'],
  codex:    [],
  opencode: ['claude-opus-4-7', 'claude-sonnet-4-6', 'gpt-4o', 'o3', 'gemini-2.5-pro'],
}
```

Default model when switching backend: first item in the list, or `null` for codex.

## Files Changed

| File | Change |
|---|---|
| `src/config.ts` | Export `BACKENDS`, add `claude` entry |
| `src/storage/agent-store.ts` | Schema migration, type changes, CRUD SQL updates |
| `src/runner/agent-runner.ts` | Import `BACKENDS`, derive command from `agent.backend`/`agent.model` |
| `electron/ipc/ipc-types.ts` | Replace `command` with `backend` + `model` in UI types |
| `electron/ipc/agents.ts` | Passthrough — no logic change, types flow through |
| `renderer/components/views/Misc.tsx` | Replace command input with backend/model pickers + preview |

## Error Handling

- Unknown backend at runtime: log a warning and fall back to `commandForStage` default.
- Migration failure: let the error propagate (startup crash is preferable to silent data loss).
