import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { homedir } from "node:os";
import { DatabaseSync } from "node:sqlite";
import type { ProjectConfig } from "../coordinator-manager.js";

interface ProjectRow {
  id: string;
  name: string;
  description: string | null;
  language: string | null;
  color: string | null;
  glyph: string | null;
  github_owner: string;
  github_repo: string;
  base_branch: string;
  git_remote: string;
  poll_interval_ms: number;
  agent_timeout_ms: number;
  agent_idle_timeout_ms: number;
  agent_max_retries: number;
  coordinator_db_path: string;
  workspace_path: string;
  max_review_fix_loops: number;
  agent_backend: string;
  agent_model: string | null;
  created_at: string;
  updated_at: string;
}

function nowIso(): string {
  return new Date().toISOString();
}

const SINGLE_DB_PATH = ".potts/potts.sqlite";

function normalizeWorkspacePath(input: string): string {
  const value = input.trim();
  if (value === "~") return homedir();
  if (value.startsWith("~/")) return `${homedir()}/${value.slice(2)}`;
  return value;
}

export class ProjectStore {
  private readonly db: DatabaseSync;

  constructor(dbPath: string) {
    mkdirSync(dirname(dbPath), { recursive: true });
    this.db = new DatabaseSync(dbPath);
    this.db.exec("PRAGMA journal_mode = WAL;");
    this.db.exec("PRAGMA busy_timeout = 3000;");
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS projects (
        id                      TEXT PRIMARY KEY,
        name                    TEXT NOT NULL,
        description             TEXT,
        language                TEXT,
        color                   TEXT,
        glyph                   TEXT,
        github_owner            TEXT NOT NULL,
        github_repo             TEXT NOT NULL,
        base_branch             TEXT NOT NULL,
        git_remote              TEXT NOT NULL,
        poll_interval_ms        INTEGER NOT NULL,
        agent_timeout_ms        INTEGER NOT NULL,
        agent_idle_timeout_ms   INTEGER NOT NULL,
        agent_max_retries       INTEGER NOT NULL,
        coordinator_db_path     TEXT NOT NULL,
        workspace_path          TEXT NOT NULL,
        max_review_fix_loops    INTEGER NOT NULL,
        agent_backend           TEXT NOT NULL,
        agent_model             TEXT,
        created_at              TEXT NOT NULL,
        updated_at              TEXT NOT NULL
      );
    `);
  }

  listProjects(githubToken: string, skillsDir: string): ProjectConfig[] {
    const rows = this.db.prepare("SELECT * FROM projects ORDER BY created_at ASC").all() as unknown as ProjectRow[];
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      description: r.description ?? undefined,
      language: r.language ?? undefined,
      color: r.color ?? undefined,
      glyph: r.glyph ?? undefined,
      githubToken,
      githubOwner: r.github_owner,
      githubRepo: r.github_repo,
      baseBranch: r.base_branch,
      gitRemote: r.git_remote,
      pollIntervalMs: r.poll_interval_ms,
      agentTimeoutMs: r.agent_timeout_ms,
      agentIdleTimeoutMs: r.agent_idle_timeout_ms,
      agentMaxRetries: r.agent_max_retries,
      coordinatorDbPath: SINGLE_DB_PATH,
      workspacePath: normalizeWorkspacePath(r.workspace_path),
      maxReviewFixLoops: r.max_review_fix_loops,
      skillsDir,
      devCommand: "",
      reviewCommand: "",
      fixCommand: "",
      agentBackend: r.agent_backend as ProjectConfig["agentBackend"],
      agentModel: r.agent_model ?? undefined,
    }));
  }

  upsertProject(project: ProjectConfig): void {
    const now = nowIso();
    this.db.prepare(
      `INSERT INTO projects (
        id, name, description, language, color, glyph,
        github_owner, github_repo, base_branch, git_remote,
        poll_interval_ms, agent_timeout_ms, agent_idle_timeout_ms, agent_max_retries,
        coordinator_db_path, workspace_path, max_review_fix_loops, agent_backend, agent_model,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        name=excluded.name,
        description=excluded.description,
        language=excluded.language,
        color=excluded.color,
        glyph=excluded.glyph,
        github_owner=excluded.github_owner,
        github_repo=excluded.github_repo,
        base_branch=excluded.base_branch,
        git_remote=excluded.git_remote,
        poll_interval_ms=excluded.poll_interval_ms,
        agent_timeout_ms=excluded.agent_timeout_ms,
        agent_idle_timeout_ms=excluded.agent_idle_timeout_ms,
        agent_max_retries=excluded.agent_max_retries,
        coordinator_db_path=excluded.coordinator_db_path,
        workspace_path=excluded.workspace_path,
        max_review_fix_loops=excluded.max_review_fix_loops,
        agent_backend=excluded.agent_backend,
        agent_model=excluded.agent_model,
        updated_at=excluded.updated_at`
    ).run(
      project.id,
      project.name,
      project.description ?? null,
      project.language ?? null,
      project.color ?? null,
      project.glyph ?? null,
      project.githubOwner,
      project.githubRepo,
      project.baseBranch,
      project.gitRemote,
      project.pollIntervalMs,
      project.agentTimeoutMs,
      project.agentIdleTimeoutMs,
      project.agentMaxRetries,
      SINGLE_DB_PATH,
      normalizeWorkspacePath(project.workspacePath),
      project.maxReviewFixLoops,
      project.agentBackend,
      project.agentModel ?? null,
      now,
      now,
    );
  }

  deleteProject(id: string): boolean {
    const result = this.db.prepare("DELETE FROM projects WHERE id = ?").run(id);
    return result.changes > 0;
  }

  count(): number {
    const row = this.db.prepare("SELECT COUNT(*) AS n FROM projects").get() as { n: number } | undefined;
    return row?.n ?? 0;
  }
}
