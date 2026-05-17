import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

function nowIso(): string { return new Date().toISOString() }

export interface BrainstormSession { projectId: string; sessionId: string; title: string; createdAt: string; updatedAt: string; status: string }
export interface BrainstormMessage { id: number; sessionId: string; role: 'user' | 'agent' | 'system'; content: string; ts: string }
export interface BrainstormPlan { id: number; sessionId: string; version: number; planMarkdown: string; planJson: string | null; ts: string }
export interface IssueDraft { id: number; sessionId: string; planVersion: number; idx: number; title: string; body: string; labels: string[]; priority: 'high' | 'medium' | 'low'; ts: string; githubIssueNumber?: number | null; githubIssueUrl?: string | null }

export class BrainstormStore {
  private readonly db: DatabaseSync
  constructor(dbPath: string) {
    mkdirSync(dirname(dbPath), { recursive: true })
    this.db = new DatabaseSync(dbPath)
    this.db.exec('PRAGMA journal_mode = WAL;')
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS brainstorm_sessions (
        project_id TEXT NOT NULL,
        session_id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'active'
      );
      CREATE INDEX IF NOT EXISTS idx_brainstorm_sessions_project ON brainstorm_sessions(project_id, updated_at DESC);

      CREATE TABLE IF NOT EXISTS brainstorm_messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id TEXT NOT NULL,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        ts TEXT NOT NULL,
        FOREIGN KEY (session_id) REFERENCES brainstorm_sessions(session_id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_brainstorm_messages_session ON brainstorm_messages(session_id, id ASC);

      CREATE TABLE IF NOT EXISTS brainstorm_plans (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id TEXT NOT NULL,
        version INTEGER NOT NULL,
        plan_markdown TEXT NOT NULL,
        plan_json TEXT,
        ts TEXT NOT NULL,
        UNIQUE(session_id, version),
        FOREIGN KEY (session_id) REFERENCES brainstorm_sessions(session_id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS brainstorm_issue_drafts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id TEXT NOT NULL,
        plan_version INTEGER NOT NULL,
        idx INTEGER NOT NULL,
        title TEXT NOT NULL,
        body TEXT NOT NULL,
        labels_json TEXT NOT NULL,
        priority TEXT NOT NULL,
        ts TEXT NOT NULL,
        github_issue_number INTEGER,
        github_issue_url TEXT,
        UNIQUE(session_id, plan_version, idx),
        FOREIGN KEY (session_id) REFERENCES brainstorm_sessions(session_id) ON DELETE CASCADE
      );
    `)
  }

  getOrCreateSession(projectId: string): BrainstormSession {
    const row = this.db.prepare(`SELECT project_id, session_id, title, created_at, updated_at, status FROM brainstorm_sessions WHERE project_id = ? ORDER BY updated_at DESC LIMIT 1`).get(projectId) as any
    if (row) {
      return { projectId: row.project_id, sessionId: row.session_id, title: row.title, createdAt: row.created_at, updatedAt: row.updated_at, status: row.status }
    }
    const ts = nowIso()
    const sessionId = `${projectId}:main`
    this.db.prepare(`INSERT INTO brainstorm_sessions (project_id, session_id, title, created_at, updated_at, status) VALUES (?, ?, ?, ?, ?, 'active')`).run(projectId, sessionId, 'Main Brainstorm', ts, ts)
    return { projectId, sessionId, title: 'Main Brainstorm', createdAt: ts, updatedAt: ts, status: 'active' }
  }

  appendMessage(sessionId: string, role: 'user' | 'agent' | 'system', content: string, ts = nowIso()): BrainstormMessage {
    const result = this.db.prepare(`INSERT INTO brainstorm_messages (session_id, role, content, ts) VALUES (?, ?, ?, ?)`).run(sessionId, role, content, ts)
    this.db.prepare(`UPDATE brainstorm_sessions SET updated_at = ? WHERE session_id = ?`).run(ts, sessionId)
    return { id: Number(result.lastInsertRowid), sessionId, role, content, ts }
  }

  listMessages(sessionId: string): BrainstormMessage[] {
    const rows = this.db.prepare(`SELECT id, session_id, role, content, ts FROM brainstorm_messages WHERE session_id = ? ORDER BY id ASC`).all(sessionId) as any[]
    return rows.map((r) => ({ id: r.id, sessionId: r.session_id, role: r.role, content: r.content, ts: r.ts }))
  }

  savePlan(sessionId: string, planMarkdown: string, planJson: string | null): BrainstormPlan {
    const row = this.db.prepare(`SELECT COALESCE(MAX(version), 0) AS v FROM brainstorm_plans WHERE session_id = ?`).get(sessionId) as any
    const version = Number(row?.v ?? 0) + 1
    const ts = nowIso()
    const res = this.db.prepare(`INSERT INTO brainstorm_plans (session_id, version, plan_markdown, plan_json, ts) VALUES (?, ?, ?, ?, ?)`).run(sessionId, version, planMarkdown, planJson, ts)
    this.db.prepare(`UPDATE brainstorm_sessions SET updated_at = ? WHERE session_id = ?`).run(ts, sessionId)
    return { id: Number(res.lastInsertRowid), sessionId, version, planMarkdown, planJson, ts }
  }

  latestPlan(sessionId: string): BrainstormPlan | null {
    const r = this.db.prepare(`SELECT id, session_id, version, plan_markdown, plan_json, ts FROM brainstorm_plans WHERE session_id = ? ORDER BY version DESC LIMIT 1`).get(sessionId) as any
    if (!r) return null
    return { id: r.id, sessionId: r.session_id, version: r.version, planMarkdown: r.plan_markdown, planJson: r.plan_json, ts: r.ts }
  }

  replaceDrafts(sessionId: string, planVersion: number, drafts: Array<{ idx: number; title: string; body: string; labels: string[]; priority: 'high' | 'medium' | 'low' }>): void {
    const ts = nowIso()
    this.db.prepare(`DELETE FROM brainstorm_issue_drafts WHERE session_id = ? AND plan_version = ?`).run(sessionId, planVersion)
    const stmt = this.db.prepare(`INSERT INTO brainstorm_issue_drafts (session_id, plan_version, idx, title, body, labels_json, priority, ts) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
    for (const d of drafts) stmt.run(sessionId, planVersion, d.idx, d.title, d.body, JSON.stringify(d.labels), d.priority, ts)
  }

  listDrafts(sessionId: string, planVersion: number): IssueDraft[] {
    const rows = this.db.prepare(`SELECT id, session_id, plan_version, idx, title, body, labels_json, priority, ts, github_issue_number, github_issue_url FROM brainstorm_issue_drafts WHERE session_id = ? AND plan_version = ? ORDER BY idx ASC`).all(sessionId, planVersion) as any[]
    return rows.map((r) => ({ id: r.id, sessionId: r.session_id, planVersion: r.plan_version, idx: r.idx, title: r.title, body: r.body, labels: JSON.parse(r.labels_json || '[]'), priority: r.priority, ts: r.ts, githubIssueNumber: r.github_issue_number ?? null, githubIssueUrl: r.github_issue_url ?? null }))
  }

  markDraftSynced(draftId: number, issueNumber: number, url: string): void {
    this.db.prepare(`UPDATE brainstorm_issue_drafts SET github_issue_number = ?, github_issue_url = ? WHERE id = ?`).run(issueNumber, url, draftId)
  }
}
