import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { AgentRole, AgentSignal, PipelineStage } from "../types.js";

type TaskStatus = "running" | "succeeded" | "failed" | "blocked" | "aborted";

interface TaskRow {
  id: number;
  issue_number: number;
  stage: PipelineStage;
  role: AgentRole;
  status: TaskStatus;
  attempt: number;
  blocked_from_stage?: PipelineStage | null;
}

export interface TaskRecord {
  id: number;
  issueNumber: number;
  stage: PipelineStage;
  role: AgentRole;
  status: TaskStatus;
  attempt: number;
}

export interface ActivityRecord {
  id: number;
  issueNumber: number | null;
  kind: string;
  actor: string;
  text: string;
  ts: string;
}

function nowIso(): string {
  return new Date().toISOString();
}

function mapTask(row: TaskRow): TaskRecord {
  return {
    id: row.id,
    issueNumber: row.issue_number,
    stage: row.stage,
    role: row.role,
    status: row.status,
    attempt: row.attempt
  };
}

export class TaskStore {
  private readonly db: DatabaseSync;
  private readonly projectId: string;

  constructor(dbPath: string, projectId: string) {
    mkdirSync(dirname(dbPath), { recursive: true });
    this.db = new DatabaseSync(dbPath);
    this.projectId = projectId;
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS tasks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        project_id TEXT NOT NULL DEFAULT '',
        issue_number INTEGER NOT NULL,
        stage TEXT NOT NULL,
        role TEXT NOT NULL,
        status TEXT NOT NULL,
        attempt INTEGER NOT NULL,
        signal_type TEXT,
        signal_json TEXT,
        blocked_from_stage TEXT,
        error_summary TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        started_at TEXT,
        finished_at TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_tasks_project_issue_stage_role ON tasks(project_id, issue_number, stage, role, id DESC);
      CREATE TABLE IF NOT EXISTS activity_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        project_id TEXT NOT NULL DEFAULT '',
        issue_number INTEGER,
        kind TEXT NOT NULL,
        actor TEXT NOT NULL,
        text TEXT NOT NULL,
        ts TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_activity_events_project_id ON activity_events(project_id, id DESC);
    `);
    const cols = this.db.prepare("PRAGMA table_info(tasks)").all() as Array<{ name: string }>;
    if (!cols.some((c) => c.name === "project_id")) {
      this.db.exec(`ALTER TABLE tasks ADD COLUMN project_id TEXT NOT NULL DEFAULT '';`);
    }
  }

  appendActivity(input: { issueNumber?: number | null; kind: string; actor: string; text: string; ts?: string }): void {
    const ts = input.ts ?? nowIso();
    this.db.prepare(
      `
        INSERT INTO activity_events (project_id, issue_number, kind, actor, text, ts)
        VALUES (?, ?, ?, ?, ?, ?)
      `
    ).run(this.projectId, input.issueNumber ?? null, input.kind, input.actor, input.text, ts);
  }

  listActivity(limit = 300): ActivityRecord[] {
    const rows = this.db.prepare(
      `
        SELECT id, issue_number, kind, actor, text, ts
        FROM activity_events
        WHERE project_id = ?
        ORDER BY id DESC
        LIMIT ?
      `
    ).all(this.projectId, limit) as Array<{
      id: number;
      issue_number: number | null;
      kind: string;
      actor: string;
      text: string;
      ts: string;
    }>;
    return rows.map((r) => ({
      id: r.id,
      issueNumber: r.issue_number,
      kind: r.kind,
      actor: r.actor,
      text: r.text,
      ts: r.ts,
    }));
  }

  nextAttempt(issueNumber: number, stage: PipelineStage, role: AgentRole): number {
    const row = this.db
      .prepare(
        `
          SELECT attempt, status
          FROM tasks
          WHERE project_id = ? AND issue_number = ? AND stage = ? AND role = ?
          ORDER BY id DESC
          LIMIT 1
        `
      )
      .get(this.projectId, issueNumber, stage, role) as { attempt: number; status: TaskStatus } | undefined;

    if (!row) {
      return 1;
    }

    if (row.status === "failed" || row.status === "running") {
      return row.attempt + 1;
    }

    return 1;
  }

  createRunningTask(issueNumber: number, stage: PipelineStage, role: AgentRole, attempt: number): TaskRecord {
    const now = nowIso();
    const insert = this.db.prepare(
      `
        INSERT INTO tasks (
          issue_number,
          project_id,
          stage,
          role,
          status,
          attempt,
          created_at,
          updated_at,
          started_at
        )
        VALUES (?, ?, ?, ?, 'running', ?, ?, ?, ?)
      `
    );
    const result = insert.run(issueNumber, this.projectId, stage, role, attempt, now, now, now);

    return {
      id: Number(result.lastInsertRowid),
      issueNumber,
      stage,
      role,
      status: "running",
      attempt
    };
  }

  markSucceeded(taskId: number, signal: AgentSignal): void {
    const now = nowIso();
    this.db
      .prepare(
        `
          UPDATE tasks
          SET status = 'succeeded',
              signal_type = ?,
              signal_json = ?,
              updated_at = ?,
              finished_at = ?
          WHERE id = ?
        `
      )
      .run(signal.type, JSON.stringify(signal), now, now, taskId);
  }

  markFailed(taskId: number, errorSummary: string): void {
    const now = nowIso();
    this.db
      .prepare(
        `
          UPDATE tasks
          SET status = 'failed',
              error_summary = ?,
              updated_at = ?,
              finished_at = ?
          WHERE id = ?
        `
      )
      .run(errorSummary, now, now, taskId);
  }

  markBlocked(taskId: number, signal: AgentSignal, blockedFromStage: PipelineStage): void {
    const now = nowIso();
    this.db
      .prepare(
        `
          UPDATE tasks
          SET status = 'blocked',
              signal_type = ?,
              signal_json = ?,
              blocked_from_stage = ?,
              updated_at = ?,
              finished_at = ?
          WHERE id = ?
        `
      )
      .run(signal.type, JSON.stringify(signal), blockedFromStage, now, now, taskId);
  }

  markAborted(taskId: number, errorSummary: string): void {
    const now = nowIso();
    this.db
      .prepare(
        `
          UPDATE tasks
          SET status = 'aborted',
              error_summary = ?,
              updated_at = ?,
              finished_at = ?
          WHERE id = ?
        `
      )
      .run(errorSummary, now, now, taskId);
  }

  markBlockedFromFailure(taskId: number, blockedFromStage: PipelineStage, errorSummary: string): void {
    const now = nowIso();
    this.db
      .prepare(
        `
          UPDATE tasks
          SET status = 'blocked',
              signal_type = 'FAILED',
              blocked_from_stage = ?,
              error_summary = ?,
              updated_at = ?,
              finished_at = ?
          WHERE id = ?
        `
      )
      .run(blockedFromStage, errorSummary, now, now, taskId);
  }

  getLatestBlockedRecoveryStage(issueNumber: number): PipelineStage | null {
    const row = this.db
      .prepare(
        `
          SELECT blocked_from_stage, stage
          FROM tasks
          WHERE project_id = ? AND issue_number = ? AND status = 'blocked'
          ORDER BY id DESC
          LIMIT 1
        `
      )
      .get(this.projectId, issueNumber) as { blocked_from_stage: string | null; stage: string } | undefined;

    const candidate = row?.blocked_from_stage ?? row?.stage ?? null;
    if (!candidate) return null;

    const runnableStages: PipelineStage[] = ["brainstorm", "design", "plan", "dev", "review", "fix"];
    return runnableStages.includes(candidate as PipelineStage) ? (candidate as PipelineStage) : null;
  }

  getLatestTask(issueNumber: number, stage: PipelineStage, role: AgentRole): TaskRecord | null;
  getLatestTask(issueNumber: number): TaskRecord | null;
  getLatestTask(issueNumber: number, stage?: PipelineStage, role?: AgentRole): TaskRecord | null {
    const row = stage !== undefined && role !== undefined
      ? this.db
          .prepare(
            `
              SELECT id, issue_number, stage, role, status, attempt
              FROM tasks
              WHERE project_id = ? AND issue_number = ? AND stage = ? AND role = ?
              ORDER BY id DESC
              LIMIT 1
            `
          )
          .get(this.projectId, issueNumber, stage, role) as TaskRow | undefined
      : this.db
          .prepare(
            `
              SELECT id, issue_number, stage, role, status, attempt
              FROM tasks
              WHERE project_id = ? AND issue_number = ?
              ORDER BY id DESC
              LIMIT 1
            `
          )
          .get(this.projectId, issueNumber) as TaskRow | undefined;
    return row ? mapTask(row) : null;
  }

  completedFixLoops(issueNumber: number, stage: PipelineStage): number {
    const row = this.db
      .prepare(
        `
          SELECT COUNT(*) as count
          FROM tasks
          WHERE project_id = ? AND issue_number = ? AND stage = ? AND status = 'succeeded'
        `
      )
      .get(this.projectId, issueNumber, stage) as { count: number };
    return row.count;
  }

  completedDevRetries(issueNumber: number): number {
    const row = this.db
      .prepare(
        `
          SELECT COUNT(*) as count
          FROM tasks
          WHERE project_id = ? AND issue_number = ? AND stage = 'dev' AND status = 'succeeded'
        `
      )
      .get(this.projectId, issueNumber) as { count: number };
    // First dev run is the initial run, not a retry. Retries start from the second success.
    return Math.max(0, row.count - 1);
  }

  /** List all tasks, optionally filtered by issue number. Used by IPC. */
  listTasks(issueNumber?: number): Array<TaskRecord & {
    signalType: string | null;
    errorSummary: string | null;
    startedAt: string | null;
    finishedAt: string | null;
  }> {
    type FullRow = TaskRow & {
      signal_type: string | null;
      error_summary: string | null;
      started_at: string | null;
      finished_at: string | null;
    };

    const rows = issueNumber != null
      ? this.db.prepare(`SELECT * FROM tasks WHERE project_id = ? AND issue_number = ? ORDER BY id DESC LIMIT 200`).all(this.projectId, issueNumber) as unknown as FullRow[]
      : this.db.prepare(`SELECT * FROM tasks WHERE project_id = ? ORDER BY id DESC LIMIT 500`).all(this.projectId) as unknown as FullRow[];

    return rows.map((r) => ({
      ...mapTask(r),
      signalType: r.signal_type,
      errorSummary: r.error_summary,
      startedAt: r.started_at,
      finishedAt: r.finished_at,
    }));
  }
}
