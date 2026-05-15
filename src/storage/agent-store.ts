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
  backend: "claude" | "codex" | "opencode";
  /** Model identifier passed to the backend (null = backend default). */
  model: string | null;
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
  backend: "claude" | "codex" | "opencode";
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

interface StageDefaultSkillRow {
  agent_id: number;
  stage: string;
  skill_path: string;
}

interface IssueStageSessionRow {
  issue_number: number;
  stage: string;
  agent_id: number;
  session_id: string;
}

interface TableInfoRow {
  name: string;
}

interface ForeignKeyRow {
  table: string;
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
    const cols = this.db
      .prepare("PRAGMA table_info(agents)")
      .all() as unknown as TableInfoRow[];
    const hasCommand = cols.some((c) => c.name === "command");

    if (hasCommand) {
      this.db.exec(`
        ALTER TABLE agents RENAME TO agents_old;

        CREATE TABLE agents (
          id          INTEGER PRIMARY KEY AUTOINCREMENT,
          name        TEXT    NOT NULL UNIQUE,
          role        TEXT    NOT NULL,
          prompt      TEXT,
          backend     TEXT    NOT NULL DEFAULT 'codex' CHECK(backend IN ('claude','codex','opencode')),
          model       TEXT,
          skills_json TEXT    NOT NULL DEFAULT '[]',
          created_at  TEXT    NOT NULL,
          updated_at  TEXT    NOT NULL
        );

        INSERT INTO agents (id, name, role, prompt, backend, model, skills_json, created_at, updated_at)
        SELECT id, name, role, prompt, 'codex', NULL, skills_json, created_at, updated_at
        FROM agents_old;

        DROP TABLE agents_old;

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

        CREATE TABLE IF NOT EXISTS agent_stage_default_skill (
          agent_id   INTEGER NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
          stage      TEXT    NOT NULL,
          skill_path TEXT    NOT NULL,
          PRIMARY KEY (agent_id, stage)
        );

        CREATE TABLE IF NOT EXISTS issue_stage_session (
          issue_number INTEGER NOT NULL,
          stage        TEXT    NOT NULL,
          agent_id     INTEGER NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
          session_id   TEXT    NOT NULL,
          PRIMARY KEY (issue_number, stage, agent_id)
        );
      `);
    } else {
      this.db.exec(`
        CREATE TABLE IF NOT EXISTS agents (
          id          INTEGER PRIMARY KEY AUTOINCREMENT,
          name        TEXT    NOT NULL UNIQUE,
          role        TEXT    NOT NULL,
          prompt      TEXT,
          backend     TEXT    NOT NULL DEFAULT 'codex' CHECK(backend IN ('claude','codex','opencode')),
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

        CREATE TABLE IF NOT EXISTS agent_stage_default_skill (
          agent_id   INTEGER NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
          stage      TEXT    NOT NULL,
          skill_path TEXT    NOT NULL,
          PRIMARY KEY (agent_id, stage)
        );

        CREATE TABLE IF NOT EXISTS issue_stage_session (
          issue_number INTEGER NOT NULL,
          stage        TEXT    NOT NULL,
          agent_id     INTEGER NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
          session_id   TEXT    NOT NULL,
          PRIMARY KEY (issue_number, stage, agent_id)
        );
      `);
    }

    this.repairLegacyForeignKeyTargets();
  }

  private repairLegacyForeignKeyTargets(): void {
    this.rebuildPipelineConfigIfNeeded();
    this.rebuildIssueAgentOverrideIfNeeded();
  }

  private tableExists(table: string): boolean {
    return Boolean(
      this.db
        .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?")
        .get(table)
    );
  }

  private referencesLegacyAgentsTable(table: string): boolean {
    if (!this.tableExists(table)) return false;
    const foreignKeys = this.db
      .prepare(`PRAGMA foreign_key_list(${table})`)
      .all() as unknown as ForeignKeyRow[];
    return foreignKeys.some((fk) => fk.table === "agents_old");
  }

  private rebuildPipelineConfigIfNeeded(): void {
    if (!this.referencesLegacyAgentsTable("pipeline_config")) return;

    this.db.exec(`
      PRAGMA foreign_keys = OFF;
      BEGIN;
      ALTER TABLE pipeline_config RENAME TO pipeline_config_legacy_fk;
      CREATE TABLE pipeline_config (
        stage    TEXT    PRIMARY KEY,
        agent_id INTEGER REFERENCES agents(id) ON DELETE SET NULL,
        enabled  INTEGER NOT NULL DEFAULT 1
      );
      INSERT INTO pipeline_config (stage, agent_id, enabled)
      SELECT p.stage,
             CASE WHEN a.id IS NULL THEN NULL ELSE p.agent_id END,
             p.enabled
      FROM pipeline_config_legacy_fk p
      LEFT JOIN agents a ON a.id = p.agent_id;
      DROP TABLE pipeline_config_legacy_fk;
      COMMIT;
      PRAGMA foreign_keys = ON;
    `);
  }

  private rebuildIssueAgentOverrideIfNeeded(): void {
    if (!this.referencesLegacyAgentsTable("issue_agent_override")) return;

    this.db.exec(`
      PRAGMA foreign_keys = OFF;
      BEGIN;
      ALTER TABLE issue_agent_override RENAME TO issue_agent_override_legacy_fk;
      CREATE TABLE issue_agent_override (
        issue_number INTEGER NOT NULL,
        stage        TEXT    NOT NULL,
        agent_id     INTEGER NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
        PRIMARY KEY (issue_number, stage)
      );
      INSERT INTO issue_agent_override (issue_number, stage, agent_id)
      SELECT o.issue_number, o.stage, o.agent_id
      FROM issue_agent_override_legacy_fk o
      JOIN agents a ON a.id = o.agent_id;
      DROP TABLE issue_agent_override_legacy_fk;
      COMMIT;
      PRAGMA foreign_keys = ON;
    `);
  }

  // ── agents CRUD ─────────────────────────────────────────────────────────────

  listAgents(): AgentDefinition[] {
    const rows = this.db.prepare("SELECT * FROM agents ORDER BY id").all() as unknown as AgentRow[];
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
      .all() as unknown as PipelineConfigRow[];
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

  listIssueAgentOverrides(issueNumber: number): IssueAgentOverride[] {
    const rows = this.db
      .prepare("SELECT * FROM issue_agent_override WHERE issue_number=? ORDER BY stage")
      .all(issueNumber) as unknown as IssueOverrideRow[];
    return rows.map((row) => ({
      issueNumber: row.issue_number,
      stage: row.stage as PipelineStage,
      agentId: row.agent_id,
    }));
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

  /**
   * Persist stage-to-agent continuity for a given issue.
   * - dev run pins both dev and fix to the same agent (A develops, A fixes)
   * - review run pins review to the same agent (B reviews, B re-reviews)
   */
  bindIssueContext(issueNumber: number, stage: PipelineStage, agentId: number): void {
    if (stage === "dev") {
      this.setIssueAgentOverride(issueNumber, "dev", agentId);
      this.setIssueAgentOverride(issueNumber, "fix", agentId);
      return;
    }

    if (stage === "review") {
      this.setIssueAgentOverride(issueNumber, "review", agentId);
    }
  }

  deleteIssueAgentOverride(issueNumber: number, stage: PipelineStage): boolean {
    const result = this.db
      .prepare("DELETE FROM issue_agent_override WHERE issue_number=? AND stage=?")
      .run(issueNumber, stage);
    return result.changes > 0;
  }

  getIssueStageSessionId(issueNumber: number, stage: PipelineStage, agentId: number): string | null {
    const row = this.db
      .prepare("SELECT session_id FROM issue_stage_session WHERE issue_number=? AND stage=? AND agent_id=?")
      .get(issueNumber, stage, agentId) as Pick<IssueStageSessionRow, "session_id"> | undefined;
    return row?.session_id ?? null;
  }

  setIssueStageSessionId(issueNumber: number, stage: PipelineStage, agentId: number, sessionId: string): void {
    this.db
      .prepare(
        `INSERT INTO issue_stage_session (issue_number, stage, agent_id, session_id)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(issue_number, stage, agent_id) DO UPDATE SET session_id=excluded.session_id`
      )
      .run(issueNumber, stage, agentId, sessionId);
  }

  // ── stage default skills ──────────────────────────────────────────────────

  getAgentStageDefaultSkill(agentId: number, stage: PipelineStage): string | null {
    const row = this.db
      .prepare("SELECT * FROM agent_stage_default_skill WHERE agent_id=? AND stage=?")
      .get(agentId, stage) as StageDefaultSkillRow | undefined;
    return row?.skill_path ?? null;
  }

  setAgentStageDefaultSkill(agentId: number, stage: PipelineStage, skillPath: string): void {
    this.db
      .prepare(
        `INSERT INTO agent_stage_default_skill (agent_id, stage, skill_path)
         VALUES (?, ?, ?)
         ON CONFLICT(agent_id, stage) DO UPDATE SET skill_path=excluded.skill_path`
      )
      .run(agentId, stage, skillPath);
  }

  deleteAgentStageDefaultSkill(agentId: number, stage: PipelineStage): boolean {
    const result = this.db
      .prepare("DELETE FROM agent_stage_default_skill WHERE agent_id=? AND stage=?")
      .run(agentId, stage);
    return result.changes > 0;
  }

  // ── agent resolution ────────────────────────────────────────────────────────

  resolveAgent(issueNumber: number, stage: PipelineStage, role: AgentRole): AgentDefinition | null {
    // 1. issue override
    const override = this.getIssueAgentOverride(issueNumber, stage);
    if (override) return this.getAgent(override.agentId);

    // 2. pipeline config
    const cfg = this.getPipelineStageConfig(stage);
    if (cfg?.agentId != null) return this.getAgent(cfg.agentId);

    // 3. first role match
    const row = this.db
      .prepare("SELECT * FROM agents WHERE role = ? ORDER BY id LIMIT 1")
      .get(role) as AgentRow | undefined;
    return row ? mapAgent(row) : null;
  }
}
