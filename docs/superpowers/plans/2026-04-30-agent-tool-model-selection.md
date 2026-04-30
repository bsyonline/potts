# Agent Tool & Model Selection Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the free-form `command` field on agent definitions with structured `backend` + `model` fields, add a `claude` runner, and update the agent modal with backend/model pickers.

**Architecture:** Export `BACKENDS` from `src/config.ts` so both the TOML path and the SQLite agent runner share the same command-generation logic. The `agents` table drops `command` and gains `backend` + `model`; a startup migration handles existing databases. The UI replaces the command text input with a backend selector, model dropdown, and a read-only command preview.

**Tech Stack:** TypeScript, Node.js SQLite (`node:sqlite`), Vitest, React, Electron IPC

---

## File Map

| File | Change |
|---|---|
| `src/config.ts` | Export `BACKENDS`, add `claude` entry |
| `src/storage/agent-store.ts` | Schema migration; replace `command` with `backend`+`model` in types, row shape, SQL |
| `src/runner/agent-runner.ts` | Import `BACKENDS`; derive command from `agent.backend`/`agent.model` instead of `agent.command` |
| `electron/ipc/ipc-types.ts` | Replace `command: string \| null` with `backend: string` + `model: string \| null` in `AgentDefinitionUI` |
| `tests/agent-store.test.ts` | Update all `createAgent` calls; add tests for `backend`/`model` fields and migration |
| `tests/config.test.ts` | Add tests for exported `BACKENDS` and the new `claude` entry |
| `renderer/components/views/Misc.tsx` | Replace command input with backend selector, model selector, command preview |

---

### Task 1: Export BACKENDS and add `claude` to `src/config.ts`

**Files:**
- Modify: `src/config.ts`
- Test: `tests/config.test.ts`

- [ ] **Step 1: Write failing tests for BACKENDS export and claude entry**

Open `tests/config.test.ts` and add at the top of the file (after the existing imports):

```typescript
import { BACKENDS } from "../src/config.js";
```

Then add a new `describe` block after the existing `describe("loadConfig", ...)` block:

```typescript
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
    expect(cmd).toContain("claude-opus-4-7");
    expect(cmd).toContain("$AGENT_PROMPT");
  });

  it("claude omits --model when not provided", () => {
    const cmd = BACKENDS.claude();
    expect(cmd).toContain("claude");
    expect(cmd).not.toContain("--model");
    expect(cmd).toContain("$AGENT_PROMPT");
  });
});
```

- [ ] **Step 2: Run tests to confirm they fail**

```bash
cd /Users/rolex/Dev/workspace/ai/potts && npx vitest run tests/config.test.ts
```

Expected: failures on `BACKENDS` tests because `BACKENDS` is not exported yet, and `claude` entry doesn't exist.

- [ ] **Step 3: Update `src/config.ts`**

Change the `BACKENDS` declaration from `const` to `export const`, and add the `claude` entry:

```typescript
export const BACKENDS: Record<string, (model?: string) => string> = {
  claude: (model?) =>
    model
      ? `claude --dangerously-skip-permissions --model ${model} -p "$AGENT_PROMPT"`
      : 'claude --dangerously-skip-permissions -p "$AGENT_PROMPT"',
  codex: () => 'codex exec --ignore-user-config --ignore-rules --full-auto "$AGENT_PROMPT"',
  opencode: (model?) =>
    model
      ? `opencode run --dangerously-skip-permissions --model ${model} "$AGENT_PROMPT"`
      : 'opencode run --dangerously-skip-permissions "$AGENT_PROMPT"',
};
```

- [ ] **Step 4: Run tests to confirm they pass**

```bash
cd /Users/rolex/Dev/workspace/ai/potts && npx vitest run tests/config.test.ts
```

Expected: all tests pass (both existing `loadConfig` tests and new `BACKENDS` tests).

- [ ] **Step 5: Commit**

```bash
cd /Users/rolex/Dev/workspace/ai/potts && git add src/config.ts tests/config.test.ts && git commit -m "feat: export BACKENDS and add claude runner"
```

---

### Task 2: Update `agent-store.ts` — types, schema, migration, CRUD

**Files:**
- Modify: `src/storage/agent-store.ts`
- Test: `tests/agent-store.test.ts`

- [ ] **Step 1: Write failing tests**

Replace the entire content of `tests/agent-store.test.ts` with the following (this updates all existing tests to use `backend`/`model` and adds new ones):

```typescript
import { existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AgentStore } from "../src/storage/agent-store.js";

const DB_PATH = join(tmpdir(), "potts-agent-store-test.sqlite");

let store: AgentStore;

beforeEach(() => {
  if (existsSync(DB_PATH)) rmSync(DB_PATH);
  store = new AgentStore(DB_PATH);
});

afterEach(() => {
  if (existsSync(DB_PATH)) rmSync(DB_PATH);
});

describe("AgentStore — agents CRUD", () => {
  it("starts with an empty list", () => {
    expect(store.listAgents()).toEqual([]);
  });

  it("creates and retrieves an agent with backend and model", () => {
    const agent = store.createAgent({
      name: "dev-bot", role: "developer", prompt: null,
      backend: "codex", model: null, skills: [],
    });
    expect(agent.id).toBeGreaterThan(0);
    expect(agent.name).toBe("dev-bot");
    expect(agent.role).toBe("developer");
    expect(agent.backend).toBe("codex");
    expect(agent.model).toBeNull();
    expect(agent.skills).toEqual([]);

    const fetched = store.getAgent(agent.id);
    expect(fetched).not.toBeNull();
    expect(fetched!.backend).toBe("codex");
  });

  it("stores backend and model correctly", () => {
    const agent = store.createAgent({
      name: "claude-bot", role: "developer", prompt: null,
      backend: "claude", model: "claude-sonnet-4-6", skills: [],
    });
    expect(agent.backend).toBe("claude");
    expect(agent.model).toBe("claude-sonnet-4-6");
  });

  it("returns null for unknown id", () => {
    expect(store.getAgent(9999)).toBeNull();
  });

  it("lists multiple agents", () => {
    store.createAgent({ name: "a", role: "developer", prompt: null, backend: "codex", model: null, skills: [] });
    store.createAgent({ name: "b", role: "reviewer", prompt: null, backend: "opencode", model: "gpt-4o", skills: [] });
    expect(store.listAgents()).toHaveLength(2);
  });

  it("updates agent fields including backend and model", () => {
    const agent = store.createAgent({
      name: "x", role: "developer", prompt: null,
      backend: "codex", model: null, skills: [],
    });
    const updated = store.updateAgent(agent.id, {
      name: "y", prompt: "be concise",
      backend: "claude", model: "claude-opus-4-7", skills: ["skill.md"],
    });
    expect(updated).not.toBeNull();
    expect(updated!.name).toBe("y");
    expect(updated!.prompt).toBe("be concise");
    expect(updated!.backend).toBe("claude");
    expect(updated!.model).toBe("claude-opus-4-7");
    expect(updated!.skills).toEqual(["skill.md"]);
    expect(updated!.role).toBe("developer");
  });

  it("updateAgent returns null for unknown id", () => {
    expect(store.updateAgent(9999, { name: "z" })).toBeNull();
  });

  it("deletes an agent", () => {
    const agent = store.createAgent({
      name: "to-delete", role: "fixer", prompt: null,
      backend: "codex", model: null, skills: [],
    });
    expect(store.deleteAgent(agent.id)).toBe(true);
    expect(store.getAgent(agent.id)).toBeNull();
  });

  it("deleteAgent returns false for unknown id", () => {
    expect(store.deleteAgent(9999)).toBe(false);
  });
});

describe("AgentStore — migration from old schema", () => {
  it("migrates a db with command column to backend/model schema", () => {
    // Build an old-schema database manually
    const OLD_DB = join(tmpdir(), "potts-agent-store-migration-test.sqlite");
    if (existsSync(OLD_DB)) rmSync(OLD_DB);

    const oldDb = new DatabaseSync(OLD_DB);
    oldDb.exec(`
      CREATE TABLE agents (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        name        TEXT    NOT NULL UNIQUE,
        role        TEXT    NOT NULL,
        prompt      TEXT,
        command     TEXT,
        skills_json TEXT    NOT NULL DEFAULT '[]',
        created_at  TEXT    NOT NULL,
        updated_at  TEXT    NOT NULL
      );
      INSERT INTO agents (name, role, prompt, command, skills_json, created_at, updated_at)
      VALUES ('legacy', 'developer', NULL, 'my-custom-cmd', '[]', '2024-01-01T00:00:00Z', '2024-01-01T00:00:00Z');
    `);
    oldDb.close();

    // Opening with AgentStore should trigger migration
    const migratedStore = new AgentStore(OLD_DB);
    const agents = migratedStore.listAgents();
    expect(agents).toHaveLength(1);
    expect(agents[0].name).toBe("legacy");
    expect(agents[0].backend).toBe("codex");
    expect(agents[0].model).toBeNull();
    // No 'command' field on the result
    expect((agents[0] as Record<string, unknown>).command).toBeUndefined();

    rmSync(OLD_DB);
  });
});

describe("AgentStore — pipeline config", () => {
  it("starts with empty config", () => {
    expect(store.getPipelineConfig()).toEqual([]);
  });

  it("sets and reads stage config", () => {
    const agent = store.createAgent({ name: "r", role: "reviewer", prompt: null, backend: "codex", model: null, skills: [] });
    store.setPipelineConfig("review_1", agent.id, true);
    const cfg = store.getPipelineStageConfig("review_1");
    expect(cfg).not.toBeNull();
    expect(cfg!.agentId).toBe(agent.id);
    expect(cfg!.enabled).toBe(true);
  });

  it("upserts pipeline config", () => {
    const a1 = store.createAgent({ name: "r1", role: "reviewer", prompt: null, backend: "codex", model: null, skills: [] });
    const a2 = store.createAgent({ name: "r2", role: "reviewer", prompt: null, backend: "codex", model: null, skills: [] });
    store.setPipelineConfig("review_1", a1.id);
    store.setPipelineConfig("review_1", a2.id, false);
    const cfg = store.getPipelineStageConfig("review_1");
    expect(cfg!.agentId).toBe(a2.id);
    expect(cfg!.enabled).toBe(false);
  });

  it("returns null for unconfigured stage", () => {
    expect(store.getPipelineStageConfig("dev")).toBeNull();
  });
});

describe("AgentStore — issue agent overrides", () => {
  it("starts with no override", () => {
    expect(store.getIssueAgentOverride(1, "dev")).toBeNull();
  });

  it("sets and reads override", () => {
    const agent = store.createAgent({ name: "d", role: "developer", prompt: null, backend: "codex", model: null, skills: [] });
    store.setIssueAgentOverride(42, "dev", agent.id);
    const ov = store.getIssueAgentOverride(42, "dev");
    expect(ov).not.toBeNull();
    expect(ov!.agentId).toBe(agent.id);
    expect(ov!.issueNumber).toBe(42);
    expect(ov!.stage).toBe("dev");
  });

  it("upserts override", () => {
    const a1 = store.createAgent({ name: "d1", role: "developer", prompt: null, backend: "codex", model: null, skills: [] });
    const a2 = store.createAgent({ name: "d2", role: "developer", prompt: null, backend: "codex", model: null, skills: [] });
    store.setIssueAgentOverride(1, "dev", a1.id);
    store.setIssueAgentOverride(1, "dev", a2.id);
    expect(store.getIssueAgentOverride(1, "dev")!.agentId).toBe(a2.id);
  });

  it("deletes override", () => {
    const agent = store.createAgent({ name: "d3", role: "developer", prompt: null, backend: "codex", model: null, skills: [] });
    store.setIssueAgentOverride(5, "dev", agent.id);
    expect(store.deleteIssueAgentOverride(5, "dev")).toBe(true);
    expect(store.getIssueAgentOverride(5, "dev")).toBeNull();
  });

  it("deleteIssueAgentOverride returns false when not present", () => {
    expect(store.deleteIssueAgentOverride(99, "dev")).toBe(false);
  });
});

describe("AgentStore — resolveAgent", () => {
  it("returns null when no agents match", () => {
    expect(store.resolveAgent(1, "dev", "developer")).toBeNull();
  });

  it("returns first role match when no override or config", () => {
    const agent = store.createAgent({ name: "fallback", role: "developer", prompt: null, backend: "codex", model: null, skills: [] });
    const resolved = store.resolveAgent(1, "dev", "developer");
    expect(resolved!.id).toBe(agent.id);
  });

  it("pipeline config takes priority over role match", () => {
    store.createAgent({ name: "fallback", role: "developer", prompt: null, backend: "codex", model: null, skills: [] });
    const specific = store.createAgent({ name: "specific", role: "developer", prompt: null, backend: "claude", model: "claude-sonnet-4-6", skills: [] });
    store.setPipelineConfig("dev", specific.id);
    expect(store.resolveAgent(1, "dev", "developer")!.id).toBe(specific.id);
  });

  it("issue override takes priority over pipeline config", () => {
    const pipeline = store.createAgent({ name: "pipe", role: "developer", prompt: null, backend: "codex", model: null, skills: [] });
    const override = store.createAgent({ name: "ovr", role: "developer", prompt: null, backend: "claude", model: null, skills: [] });
    store.setPipelineConfig("dev", pipeline.id);
    store.setIssueAgentOverride(7, "dev", override.id);
    expect(store.resolveAgent(7, "dev", "developer")!.id).toBe(override.id);
  });
});
```

- [ ] **Step 2: Run tests to confirm they fail**

```bash
cd /Users/rolex/Dev/workspace/ai/potts && npx vitest run tests/agent-store.test.ts
```

Expected: failures because `AgentDefinition` still has `command`, not `backend`/`model`.

- [ ] **Step 3: Update `src/storage/agent-store.ts`**

Replace the entire file with:

```typescript
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { AgentRole, PipelineStage } from "../types.js";

// ─── public shapes ────────────────────────────────────────────────────────────

export interface AgentDefinition {
  id: number;
  name: string;
  role: AgentRole;
  /** Optional system-prompt prefix injected before every task prompt. */
  prompt: string | null;
  /** Runner tool: "claude" | "codex" | "opencode" */
  backend: string;
  /** Model identifier passed to the backend (null = backend default). */
  model: string | null;
  /** File paths of skills to load and inject into the prompt. */
  skills: string[];
  createdAt: string;
  updatedAt: string;
}

export type AgentDefinitionInput = Omit<AgentDefinition, "id" | "createdAt" | "updatedAt">;

export interface PipelineStageConfig {
  stage: PipelineStage;
  agentId: number | null;
  enabled: boolean;
}

export interface IssueAgentOverride {
  issueNumber: number;
  stage: PipelineStage;
  agentId: number;
}

// ─── internal row shapes ──────────────────────────────────────────────────────

interface AgentRow {
  id: number;
  name: string;
  role: AgentRole;
  prompt: string | null;
  backend: string;
  model: string | null;
  skills_json: string;
  created_at: string;
  updated_at: string;
}

interface PipelineConfigRow {
  stage: string;
  agent_id: number | null;
  enabled: number;
}

interface IssueOverrideRow {
  issue_number: number;
  stage: string;
  agent_id: number;
}

interface TableInfoRow {
  name: string;
}

// ─── helpers ──────────────────────────────────────────────────────────────────

function nowIso(): string {
  return new Date().toISOString();
}

function mapAgent(row: AgentRow): AgentDefinition {
  return {
    id: row.id,
    name: row.name,
    role: row.role,
    prompt: row.prompt,
    backend: row.backend,
    model: row.model,
    skills: JSON.parse(row.skills_json ?? "[]") as string[],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

// ─── AgentStore ───────────────────────────────────────────────────────────────

export class AgentStore {
  private readonly db: DatabaseSync;

  constructor(dbPath: string) {
    mkdirSync(dirname(dbPath), { recursive: true });
    this.db = new DatabaseSync(dbPath);
    this.db.exec("PRAGMA journal_mode = WAL;");
    this.migrate();
  }

  private migrate(): void {
    // Check whether the old schema (with `command` column) is present
    const cols = this.db
      .prepare("PRAGMA table_info(agents)")
      .all() as TableInfoRow[];
    const hasCommand = cols.some((c) => c.name === "command");

    if (hasCommand) {
      // Rename-recreate-copy migration
      this.db.exec(`
        ALTER TABLE agents RENAME TO agents_old;

        CREATE TABLE agents (
          id          INTEGER PRIMARY KEY AUTOINCREMENT,
          name        TEXT    NOT NULL UNIQUE,
          role        TEXT    NOT NULL,
          prompt      TEXT,
          backend     TEXT    NOT NULL DEFAULT 'codex',
          model       TEXT,
          skills_json TEXT    NOT NULL DEFAULT '[]',
          created_at  TEXT    NOT NULL,
          updated_at  TEXT    NOT NULL
        );

        INSERT INTO agents (id, name, role, prompt, backend, model, skills_json, created_at, updated_at)
        SELECT id, name, role, prompt, 'codex', NULL, skills_json, created_at, updated_at
        FROM agents_old;

        DROP TABLE agents_old;
      `);
    } else {
      // Fresh install — create all tables
      this.db.exec(`
        CREATE TABLE IF NOT EXISTS agents (
          id          INTEGER PRIMARY KEY AUTOINCREMENT,
          name        TEXT    NOT NULL UNIQUE,
          role        TEXT    NOT NULL,
          prompt      TEXT,
          backend     TEXT    NOT NULL DEFAULT 'codex',
          model       TEXT,
          skills_json TEXT    NOT NULL DEFAULT '[]',
          created_at  TEXT    NOT NULL,
          updated_at  TEXT    NOT NULL
        );

        CREATE TABLE IF NOT EXISTS pipeline_config (
          stage    TEXT    PRIMARY KEY,
          agent_id INTEGER REFERENCES agents(id) ON DELETE SET NULL,
          enabled  INTEGER NOT NULL DEFAULT 1
        );

        CREATE TABLE IF NOT EXISTS issue_agent_override (
          issue_number INTEGER NOT NULL,
          stage        TEXT    NOT NULL,
          agent_id     INTEGER NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
          PRIMARY KEY (issue_number, stage)
        );
      `);
    }
  }

  // ── agents CRUD ─────────────────────────────────────────────────────────────

  listAgents(): AgentDefinition[] {
    const rows = this.db.prepare("SELECT * FROM agents ORDER BY id").all() as AgentRow[];
    return rows.map(mapAgent);
  }

  getAgent(id: number): AgentDefinition | null {
    const row = this.db.prepare("SELECT * FROM agents WHERE id = ?").get(id) as AgentRow | undefined;
    return row ? mapAgent(row) : null;
  }

  createAgent(input: AgentDefinitionInput): AgentDefinition {
    const now = nowIso();
    const result = this.db
      .prepare(
        `INSERT INTO agents (name, role, prompt, backend, model, skills_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        input.name,
        input.role,
        input.prompt ?? null,
        input.backend,
        input.model ?? null,
        JSON.stringify(input.skills ?? []),
        now,
        now,
      );
    return this.getAgent(Number(result.lastInsertRowid))!;
  }

  updateAgent(id: number, patch: Partial<AgentDefinitionInput>): AgentDefinition | null {
    const existing = this.getAgent(id);
    if (!existing) return null;
    const now = nowIso();
    const merged = {
      name: patch.name ?? existing.name,
      role: patch.role ?? existing.role,
      prompt: "prompt" in patch ? (patch.prompt ?? null) : existing.prompt,
      backend: patch.backend ?? existing.backend,
      model: "model" in patch ? (patch.model ?? null) : existing.model,
      skills_json: JSON.stringify(patch.skills ?? existing.skills),
    };
    this.db
      .prepare(
        `UPDATE agents SET name=?, role=?, prompt=?, backend=?, model=?, skills_json=?, updated_at=? WHERE id=?`
      )
      .run(merged.name, merged.role, merged.prompt, merged.backend, merged.model, merged.skills_json, now, id);
    return this.getAgent(id)!;
  }

  deleteAgent(id: number): boolean {
    const result = this.db.prepare("DELETE FROM agents WHERE id = ?").run(id);
    return result.changes > 0;
  }

  // ── pipeline config ─────────────────────────────────────────────────────────

  getPipelineConfig(): PipelineStageConfig[] {
    const rows = this.db
      .prepare("SELECT * FROM pipeline_config ORDER BY stage")
      .all() as PipelineConfigRow[];
    return rows.map((r) => ({
      stage: r.stage as PipelineStage,
      agentId: r.agent_id,
      enabled: r.enabled === 1,
    }));
  }

  getPipelineStageConfig(stage: PipelineStage): PipelineStageConfig | null {
    const row = this.db
      .prepare("SELECT * FROM pipeline_config WHERE stage = ?")
      .get(stage) as PipelineConfigRow | undefined;
    if (!row) return null;
    return { stage: row.stage as PipelineStage, agentId: row.agent_id, enabled: row.enabled === 1 };
  }

  setPipelineConfig(stage: PipelineStage, agentId: number | null, enabled = true): void {
    this.db
      .prepare(
        `INSERT INTO pipeline_config (stage, agent_id, enabled)
         VALUES (?, ?, ?)
         ON CONFLICT(stage) DO UPDATE SET agent_id=excluded.agent_id, enabled=excluded.enabled`
      )
      .run(stage, agentId, enabled ? 1 : 0);
  }

  // ── issue agent overrides ───────────────────────────────────────────────────

  getIssueAgentOverride(issueNumber: number, stage: PipelineStage): IssueAgentOverride | null {
    const row = this.db
      .prepare("SELECT * FROM issue_agent_override WHERE issue_number=? AND stage=?")
      .get(issueNumber, stage) as IssueOverrideRow | undefined;
    if (!row) return null;
    return { issueNumber: row.issue_number, stage: row.stage as PipelineStage, agentId: row.agent_id };
  }

  setIssueAgentOverride(issueNumber: number, stage: PipelineStage, agentId: number): void {
    this.db
      .prepare(
        `INSERT INTO issue_agent_override (issue_number, stage, agent_id)
         VALUES (?, ?, ?)
         ON CONFLICT(issue_number, stage) DO UPDATE SET agent_id=excluded.agent_id`
      )
      .run(issueNumber, stage, agentId);
  }

  deleteIssueAgentOverride(issueNumber: number, stage: PipelineStage): boolean {
    const result = this.db
      .prepare("DELETE FROM issue_agent_override WHERE issue_number=? AND stage=?")
      .run(issueNumber, stage);
    return result.changes > 0;
  }

  // ── agent resolution ────────────────────────────────────────────────────────

  resolveAgent(issueNumber: number, stage: PipelineStage, role: AgentRole): AgentDefinition | null {
    const override = this.getIssueAgentOverride(issueNumber, stage);
    if (override) return this.getAgent(override.agentId);

    const cfg = this.getPipelineStageConfig(stage);
    if (cfg?.agentId != null) return this.getAgent(cfg.agentId);

    const row = this.db
      .prepare("SELECT * FROM agents WHERE role = ? ORDER BY id LIMIT 1")
      .get(role) as AgentRow | undefined;
    return row ? mapAgent(row) : null;
  }
}
```

- [ ] **Step 4: Run tests to confirm they pass**

```bash
cd /Users/rolex/Dev/workspace/ai/potts && npx vitest run tests/agent-store.test.ts
```

Expected: all tests pass including the new migration test.

- [ ] **Step 5: Commit**

```bash
cd /Users/rolex/Dev/workspace/ai/potts && git add src/storage/agent-store.ts tests/agent-store.test.ts && git commit -m "feat: replace command field with backend+model in AgentStore; add migration"
```

---

### Task 3: Update `src/runner/agent-runner.ts` to derive command from backend

**Files:**
- Modify: `src/runner/agent-runner.ts`

(No unit test added here — the runner spawns real processes. Type-check serves as verification.)

- [ ] **Step 1: Update `src/runner/agent-runner.ts`**

Replace the entire file with:

```typescript
import { readFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { BACKENDS } from "../config.js";
import type { AppConfig } from "../config.js";
import type { AgentDefinition } from "../storage/agent-store.js";
import type { PipelineStage } from "../types.js";
import { fixLevel, reviewLevel, selfFixLevel } from "../pipeline/state-machine.js";

function commandForStage(config: AppConfig, stage: PipelineStage): string {
  const rl = reviewLevel(stage);
  if (rl !== null) return config.reviewCommands[rl - 1];

  const fl = fixLevel(stage);
  if (fl !== null) return config.fixCommands[fl - 1];

  const sfl = selfFixLevel(stage);
  if (sfl !== null) return config.reviewCommands[sfl - 1];

  switch (stage) {
    case "brainstorm": return config.devCommand;
    case "design":     return config.devCommand;
    case "plan":       return config.devCommand;
    case "dev":        return config.devCommand;
    case "verify":     return config.verifyCommand;
    default:           throw new Error(`no agent command for stage: ${stage}`);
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

- [ ] **Step 2: Type-check to confirm no errors**

```bash
cd /Users/rolex/Dev/workspace/ai/potts && npx tsc --noEmit 2>&1 | head -30
```

Expected: errors only about `command` references in IPC types (which Task 4 will fix) — not in `agent-runner.ts`.

- [ ] **Step 3: Commit**

```bash
cd /Users/rolex/Dev/workspace/ai/potts && git add src/runner/agent-runner.ts && git commit -m "feat: derive agent command from backend+model via BACKENDS"
```

---

### Task 4: Update IPC types and electron/ipc/agents.ts

**Files:**
- Modify: `electron/ipc/ipc-types.ts`
- Modify: `electron/ipc/agents.ts`

- [ ] **Step 1: Update `electron/ipc/ipc-types.ts`**

Find the `AgentDefinitionUI` interface (around line 172) and replace it:

```typescript
export interface AgentDefinitionUI {
  id: number
  name: string
  role: string
  prompt: string | null
  backend: string
  model: string | null
  skills: string[]
  createdAt: string
  updatedAt: string
}

export type AgentDefinitionInput = Omit<AgentDefinitionUI, 'id' | 'createdAt' | 'updatedAt'>
```

- [ ] **Step 2: Update `electron/ipc/agents.ts` — fix any references to `command` in the SQLite path**

Open `electron/ipc/agents.ts` and search for any place that reads or writes `input.command` or `agent.command` in the SQLite CRUD handlers (around lines 135–155). The SQLite handlers just pass `input` through to `store.createAgent(input)` and `store.updateAgent(id, patch)`, so if they compile cleanly after the type change, no code change is needed. Only fix TypeScript errors if present.

- [ ] **Step 3: Type-check to confirm clean**

```bash
cd /Users/rolex/Dev/workspace/ai/potts && npx tsc --noEmit 2>&1 | head -30
```

Expected: no errors (or only unrelated pre-existing errors).

- [ ] **Step 4: Commit**

```bash
cd /Users/rolex/Dev/workspace/ai/potts && git add electron/ipc/ipc-types.ts electron/ipc/agents.ts && git commit -m "feat: replace command with backend+model in IPC types"
```

---

### Task 5: Update the AgentModal UI

**Files:**
- Modify: `renderer/components/views/Misc.tsx`

- [ ] **Step 1: Add the backend/model constants near the top of the component section**

In `renderer/components/views/Misc.tsx`, after the `ALL_ROLES` constant (around line 60), add:

```typescript
const ALL_BACKENDS = ['claude', 'codex', 'opencode'] as const
type Backend = typeof ALL_BACKENDS[number]

const BACKEND_MODELS: Record<Backend, string[]> = {
  claude:   ['claude-opus-4-7', 'claude-sonnet-4-6', 'claude-haiku-4-5'],
  codex:    [],
  opencode: ['claude-opus-4-7', 'claude-sonnet-4-6', 'gpt-4o', 'o3', 'gemini-2.5-pro'],
}

const BACKEND_COMMANDS: Record<Backend, (model?: string) => string> = {
  claude:   (m?) => m
    ? `claude --dangerously-skip-permissions --model ${m} -p "$AGENT_PROMPT"`
    : `claude --dangerously-skip-permissions -p "$AGENT_PROMPT"`,
  codex:    ()  => `codex exec --ignore-user-config --ignore-rules --full-auto "$AGENT_PROMPT"`,
  opencode: (m?) => m
    ? `opencode run --dangerously-skip-permissions --model ${m} "$AGENT_PROMPT"`
    : `opencode run --dangerously-skip-permissions "$AGENT_PROMPT"`,
}
```

- [ ] **Step 2: Update `AgentModalProps` interface**

Replace the `AgentModalProps` interface to use `AgentDefinitionUI` instead of `AgentDefinitionInput` for the `agent` prop type (it already does). No change needed here — but confirm `AgentDefinitionInput` no longer has `command` (it now has `backend` + `model`).

- [ ] **Step 3: Rewrite the `AgentModal` component**

Replace the entire `AgentModal` function (lines 69–173) with:

```typescript
function AgentModal({ agent, skills, onSave, onClose }: AgentModalProps) {
  const [name, setName] = useState(agent?.name ?? '')
  const [role, setRole] = useState<string>(agent?.role ?? 'developer')
  const [prompt, setPrompt] = useState(agent?.prompt ?? '')
  const [backend, setBackend] = useState<Backend>((agent?.backend as Backend) ?? 'codex')
  const [model, setModel] = useState<string>(agent?.model ?? BACKEND_MODELS[(agent?.backend as Backend) ?? 'codex'][0] ?? '')
  const [selectedSkills, setSelectedSkills] = useState<string[]>(agent?.skills ?? [])

  const handleBackendChange = (b: Backend) => {
    setBackend(b)
    setModel(BACKEND_MODELS[b][0] ?? '')
  }

  const toggleSkill = (path: string) =>
    setSelectedSkills((prev) => prev.includes(path) ? prev.filter((p) => p !== path) : [...prev, path])

  const handleSave = () => {
    if (!name.trim()) return
    onSave({
      name: name.trim(),
      role: role as AgentDefinitionUI['role'],
      prompt: prompt.trim() || null,
      backend,
      model: model || null,
      skills: selectedSkills,
    })
  }

  const previewCommand = BACKEND_COMMANDS[backend](model || undefined)
  const showModel = BACKEND_MODELS[backend].length > 0

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-panel" onClick={(e) => e.stopPropagation()} style={{ width: 480, maxHeight: '80vh', display: 'flex', flexDirection: 'column' }}>
        <div className="modal-header">
          <span className="modal-title">{agent ? 'Edit agent' : 'New agent'}</span>
          <button className="modal-close icon-btn" onClick={onClose}><Icon name="x" size={14} /></button>
        </div>
        <div className="modal-form" style={{ overflowY: 'auto' }}>
          <div className="modal-fields">
            <label>
              <span>Name</span>
              <input
                value={name}
                placeholder="e.g. senior-reviewer"
                onChange={(e) => setName(e.target.value)}
                autoFocus
              />
            </label>
            <label>
              <span>Role</span>
              <select
                value={role}
                style={{ padding: '7px 10px', border: '1px solid var(--line-2)', borderRadius: 6, background: 'var(--surface-2)', color: 'var(--text-1)', fontSize: 13, fontFamily: 'inherit', outline: 'none' }}
                onChange={(e) => setRole(e.target.value)}
              >
                {ALL_ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
            </label>
            <label>
              <span>Tool</span>
              <select
                value={backend}
                style={{ padding: '7px 10px', border: '1px solid var(--line-2)', borderRadius: 6, background: 'var(--surface-2)', color: 'var(--text-1)', fontSize: 13, fontFamily: 'inherit', outline: 'none' }}
                onChange={(e) => handleBackendChange(e.target.value as Backend)}
              >
                {ALL_BACKENDS.map((b) => <option key={b} value={b}>{b}</option>)}
              </select>
            </label>
            {showModel && (
              <label>
                <span>Model</span>
                <select
                  value={model}
                  style={{ padding: '7px 10px', border: '1px solid var(--line-2)', borderRadius: 6, background: 'var(--surface-2)', color: 'var(--text-1)', fontSize: 13, fontFamily: 'inherit', outline: 'none' }}
                  onChange={(e) => setModel(e.target.value)}
                >
                  {BACKEND_MODELS[backend].map((m) => <option key={m} value={m}>{m}</option>)}
                </select>
              </label>
            )}
            <div>
              <span style={{ fontSize: 12.5, fontWeight: 500, color: 'var(--text-2)', display: 'block', marginBottom: 6 }}>Command</span>
              <div style={{
                padding: '7px 10px', borderRadius: 6, border: '1px solid var(--line-2)',
                background: 'var(--surface-1)', color: 'var(--text-3)',
                fontSize: 11.5, fontFamily: 'var(--font-mono)', wordBreak: 'break-all',
                lineHeight: 1.5,
              }}>
                {previewCommand}
              </div>
            </div>
            <label>
              <span>System prompt <span style={{ fontWeight: 400, color: 'var(--text-3)', fontSize: 11.5 }}>(optional prefix)</span></span>
              <textarea
                value={prompt}
                rows={4}
                placeholder="Injected before every task prompt"
                style={{ padding: '7px 10px', border: '1px solid var(--line-2)', borderRadius: 6, background: 'var(--surface-2)', color: 'var(--text-1)', fontSize: 13, resize: 'vertical', outline: 'none', fontFamily: 'inherit' }}
                onChange={(e) => setPrompt(e.target.value)}
              />
            </label>
            {skills.length > 0 && (
              <div>
                <span style={{ fontSize: 12.5, fontWeight: 500, color: 'var(--text-2)', display: 'block', marginBottom: 8 }}>Skills</span>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {skills.map((s) => {
                    const active = selectedSkills.includes(s.path)
                    return (
                      <button
                        key={s.path}
                        onClick={() => toggleSkill(s.path)}
                        style={{
                          padding: '3px 10px', borderRadius: 999, fontSize: 11.5,
                          border: `1px solid ${active ? 'var(--accent)' : 'var(--line-2)'}`,
                          background: active ? 'color-mix(in oklch, var(--accent) 15%, transparent)' : 'transparent',
                          color: active ? 'var(--accent)' : 'var(--text-2)',
                          cursor: 'pointer',
                        }}
                      >
                        {s.name}
                      </button>
                    )
                  })}
                </div>
              </div>
            )}
          </div>
          <div className="modal-actions">
            <button className="btn" onClick={onClose}>取消</button>
            <button className="btn btn-primary" onClick={handleSave} disabled={!name.trim()}>
              {agent ? '保存' : '创建'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
```

- [ ] **Step 4: Type-check the renderer**

```bash
cd /Users/rolex/Dev/workspace/ai/potts && npx tsc --noEmit 2>&1 | grep "Misc.tsx" | head -20
```

Expected: no errors in `Misc.tsx`.

- [ ] **Step 5: Run all tests to confirm nothing is broken**

```bash
cd /Users/rolex/Dev/workspace/ai/potts && npm test
```

Expected: all tests pass.

- [ ] **Step 6: Commit**

```bash
cd /Users/rolex/Dev/workspace/ai/potts && git add renderer/components/views/Misc.tsx && git commit -m "feat: replace command input with tool/model pickers and command preview in AgentModal"
```

---

### Task 6: Build and verify

- [ ] **Step 1: Build the project**

```bash
cd /Users/rolex/Dev/workspace/ai/potts && npm run build 2>&1 | tail -20
```

Expected: build completes with no TypeScript errors.

- [ ] **Step 2: Run the app and manually verify**

```bash
cd /Users/rolex/Dev/workspace/ai/potts && npm run app:dev
```

Open the Agents view, click "New agent". Verify:
1. "Tool" dropdown shows `claude`, `codex`, `opencode`
2. Selecting `claude` shows a "Model" dropdown with `claude-opus-4-7`, `claude-sonnet-4-6`, `claude-haiku-4-5`
3. Selecting `codex` hides the Model dropdown
4. Selecting `opencode` shows `claude-opus-4-7`, `claude-sonnet-4-6`, `gpt-4o`, `o3`, `gemini-2.5-pro`
5. Command preview updates live as tool/model changes
6. Saving and re-opening an agent preserves the backend and model selections
7. Existing agents in the DB (migrated from old schema) show `codex` as their tool

- [ ] **Step 3: Final commit if any fixups were needed**

```bash
cd /Users/rolex/Dev/workspace/ai/potts && git add -p && git commit -m "fix: address post-build issues"
```
