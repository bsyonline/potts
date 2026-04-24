import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
function nowIso() {
    return new Date().toISOString();
}
function mapTask(row) {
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
    db;
    constructor(dbPath) {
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
    nextAttempt(issueNumber, stage, role) {
        const row = this.db
            .prepare(`
          SELECT attempt, status
          FROM tasks
          WHERE issue_number = ? AND stage = ? AND role = ?
          ORDER BY id DESC
          LIMIT 1
        `)
            .get(issueNumber, stage, role);
        if (!row) {
            return 1;
        }
        if (row.status === "failed" || row.status === "running") {
            return row.attempt + 1;
        }
        return 1;
    }
    createRunningTask(issueNumber, stage, role, attempt) {
        const now = nowIso();
        const insert = this.db.prepare(`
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
      `);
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
    markSucceeded(taskId, signal) {
        const now = nowIso();
        this.db
            .prepare(`
          UPDATE tasks
          SET status = 'succeeded',
              signal_type = ?,
              signal_json = ?,
              updated_at = ?,
              finished_at = ?
          WHERE id = ?
        `)
            .run(signal.type, JSON.stringify(signal), now, now, taskId);
    }
    markFailed(taskId, errorSummary) {
        const now = nowIso();
        this.db
            .prepare(`
          UPDATE tasks
          SET status = 'failed',
              error_summary = ?,
              updated_at = ?,
              finished_at = ?
          WHERE id = ?
        `)
            .run(errorSummary, now, now, taskId);
    }
    markBlocked(taskId, signal, blockedFromStage) {
        const now = nowIso();
        this.db
            .prepare(`
          UPDATE tasks
          SET status = 'blocked',
              signal_type = ?,
              signal_json = ?,
              blocked_from_stage = ?,
              updated_at = ?,
              finished_at = ?
          WHERE id = ?
        `)
            .run(signal.type, JSON.stringify(signal), blockedFromStage, now, now, taskId);
    }
    markBlockedFromFailure(taskId, blockedFromStage, errorSummary) {
        const now = nowIso();
        this.db
            .prepare(`
          UPDATE tasks
          SET status = 'blocked',
              signal_type = 'FAILED',
              blocked_from_stage = ?,
              error_summary = ?,
              updated_at = ?,
              finished_at = ?
          WHERE id = ?
        `)
            .run(blockedFromStage, errorSummary, now, now, taskId);
    }
    getLatestTask(issueNumber, stage, role) {
        const row = this.db
            .prepare(`
          SELECT id, issue_number, stage, role, status, attempt
          FROM tasks
          WHERE issue_number = ? AND stage = ? AND role = ?
          ORDER BY id DESC
          LIMIT 1
        `)
            .get(issueNumber, stage, role);
        if (!row) {
            return null;
        }
        return mapTask(row);
    }
}
