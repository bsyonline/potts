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
  /** Optional shell command used instead of the default runner. */
  command: string | null;
  /** File paths of skills to load and inject into the prompt. */
  skills: string[];
  createdAt: string;
  updatedAt: string;
}

export type AgentDefinitionInput = Omit<AgentDefinition, "id" | "createdAt" | "updatedAt">;

export interface PipelineStageConfig {
  /** Which stage this row configures. */
  stage: PipelineStage;
  /** Agent id assigned to this stage (null = use first matching role). */
  agentId: number | null;
  /** Whether this stage is enabled in the pipeline (defaults to true). */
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
  command: string | null;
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
    command: row.command,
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
    this.db.exec(`
      PRAGMA journal_mode = WAL;

      CREATE TABLE IF NOT EXISTS agents (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        name        TEXT    NOT NULL UNIQUE,
        role        TEXT    NOT NULL,
        prompt      TEXT,
        command     TEXT,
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
        `INSERT INTO agents (name, role, prompt, command, skills_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(input.name, input.role, input.prompt ?? null, input.command ?? null, JSON.stringify(input.skills ?? []), now, now);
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
      command: "command" in patch ? (patch.command ?? null) : existing.command,
      skills_json: JSON.stringify(patch.skills ?? existing.skills),
    };
    this.db
      .prepare(
        `UPDATE agents SET name=?, role=?, prompt=?, command=?, skills_json=?, updated_at=? WHERE id=?`
      )
      .run(merged.name, merged.role, merged.prompt, merged.command, merged.skills_json, now, id);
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

  /**
   * Returns the agent to use for a given issue + stage by priority:
   * 1. issue-level override
   * 2. pipeline_config assignment for that stage
   * 3. first agent with matching role
   * 4. null (caller uses default)
   */
  resolveAgent(issueNumber: number, stage: PipelineStage, role: AgentRole): AgentDefinition | null {
    // 1. issue override
    const override = this.getIssueAgentOverride(issueNumber, stage);
    if (override) {
      return this.getAgent(override.agentId);
    }

    // 2. pipeline config
    const cfg = this.getPipelineStageConfig(stage);
    if (cfg?.agentId != null) {
      return this.getAgent(cfg.agentId);
    }

    // 3. first role match
    const row = this.db
      .prepare("SELECT * FROM agents WHERE role = ? ORDER BY id LIMIT 1")
      .get(role) as AgentRow | undefined;
    return row ? mapAgent(row) : null;
  }
}
