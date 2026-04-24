import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { AgentRole, AgentSignal, PipelineStage } from "../types.js";

type TaskStatus = "running" | "succeeded" | "failed" | "blocked";

interface TaskRow {
  id: number;
  issue_number: number;
  stage: PipelineStage;
  role: AgentRole;
  status: TaskStatus;
  attempt: number;
}

export interface TaskRecord {
  id: number;
  issueNumber: number;
  stage: PipelineStage;
  role: AgentRole;
  status: TaskStatus;
  attempt: number;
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

  constructor(dbPath: string) {
    mkdirSync(dirname(dbPath), { recursive: true });
    this.db = new DatabaseSync(dbPath);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS tasks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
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
      CREATE INDEX IF NOT EXISTS idx_tasks_issue_stage_role ON tasks(issue_number, stage, role, id DESC);
    `);
  }

  nextAttempt(issueNumber: number, stage: PipelineStage, role: AgentRole): number {
    const row = this.db
      .prepare(
        `
          SELECT attempt, status
          FROM tasks
          WHERE issue_number = ? AND stage = ? AND role = ?
          ORDER BY id DESC
          LIMIT 1
        `
      )
      .get(issueNumber, stage, role) as { attempt: number; status: TaskStatus } | undefined;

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
          stage,
          role,
          status,
          attempt,
          created_at,
          updated_at,
          started_at
        )
        VALUES (?, ?, ?, 'running', ?, ?, ?, ?)
      `
    );
    const result = insert.run(issueNumber, stage, role, attempt, now, now, now);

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

  getLatestTask(issueNumber: number, stage: PipelineStage, role: AgentRole): TaskRecord | null {
    const row = this.db
      .prepare(
        `
          SELECT id, issue_number, stage, role, status, attempt
          FROM tasks
          WHERE issue_number = ? AND stage = ? AND role = ?
          ORDER BY id DESC
          LIMIT 1
        `
      )
      .get(issueNumber, stage, role) as TaskRow | undefined;

    if (!row) {
      return null;
    }

    return mapTask(row);
  }

  completedFixLoops(issueNumber: number, stage: PipelineStage): number {
    const row = this.db
      .prepare(
        `
          SELECT COUNT(*) as count
          FROM tasks
          WHERE issue_number = ? AND stage = ? AND status = 'succeeded'
        `
      )
      .get(issueNumber, stage) as { count: number };
    return row.count;
  }
}
