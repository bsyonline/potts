import type { CoordinatorManager } from './coordinator-manager.js'
import { BrainstormStore, type IssueDraft } from './storage/brainstorm-store.js'
import { runAgent } from './runner/agent-runner.js'
import { createGitHubClient } from './github/client.js'

function extractJsonObjects(raw: string): unknown[] {
  const out: unknown[] = []
  let depth = 0
  let start = -1
  let inString = false
  let escaped = false
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i]
    if (inString) {
      if (escaped) escaped = false
      else if (ch === '\\') escaped = true
      else if (ch === '"') inString = false
      continue
    }
    if (ch === '"') {
      inString = true
      continue
    }
    if (ch === '{') {
      if (depth === 0) start = i
      depth++
      continue
    }
    if (ch === '}') {
      depth--
      if (depth === 0 && start >= 0) {
        const slice = raw.slice(start, i + 1)
        try {
          out.push(JSON.parse(slice))
        } catch {
          // ignore
        }
        start = -1
      }
    }
  }
  return out
}

function readableAgentText(raw: string): string {
  const decodeEscaped = (value: string): string => {
    try {
      return JSON.parse(`"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`) as string
    } catch {
      return value
    }
  }
  const objects = extractJsonObjects(raw)
  const chunks: string[] = []
  for (const obj of objects) {
    if (!obj || typeof obj !== 'object') continue
    const row = obj as Record<string, unknown>
    if (typeof row.text === 'string' && row.text.trim()) chunks.push(row.text.trim())
    const part = row.part
    if (part && typeof part === 'object') {
      const partObj = part as Record<string, unknown>
      if (partObj.type === 'text' && typeof partObj.text === 'string' && partObj.text.trim()) {
        chunks.push(partObj.text.trim())
      }
    }
  }
  if (chunks.length === 0) {
    // Fallback: capture embedded text payloads from jsonl-like stream fragments.
    const re = /"text"\s*:\s*"([\s\S]*?)"/g
    let m: RegExpExecArray | null = re.exec(raw)
    while (m) {
      const v = decodeEscaped(m[1] ?? '').trim()
      if (v) chunks.push(v)
      m = re.exec(raw)
    }
  }
  if (chunks.length > 0) return chunks.join('\n\n').trim()
  return raw.trim()
}

function toPriority(v: string | undefined): 'high' | 'medium' | 'low' {
  const x = (v || '').toLowerCase()
  if (x === 'high') return 'high'
  if (x === 'low') return 'low'
  return 'medium'
}

function parsePlannerJson(text: string): Array<{ title: string; body: string; priority: 'high' | 'medium' | 'low'; tags: string[] }> {
  const clean = readableAgentText(text)
  const block = clean.match(/```json\s*([\s\S]*?)```/i)?.[1] ?? clean
  const parsed = JSON.parse(block)
  const arr = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.issues) ? parsed.issues : []
  return arr.map((i: any) => ({ title: String(i.title || '').trim(), body: String(i.body || '').trim(), priority: toPriority(i.priority), tags: Array.isArray(i.tags) ? i.tags.map((t: any) => String(t)) : [] })).filter((i: { title: string }) => i.title)
}

export class BrainstormService {
  constructor(private readonly manager: CoordinatorManager, private readonly store: BrainstormStore) {}

  getBrainstormSession(projectId: string) {
    const session = this.store.getOrCreateSession(projectId)
    const messages = this.store.listMessages(session.sessionId)
    const latestPlan = this.store.latestPlan(session.sessionId)
    return { session, messages, latestPlan }
  }

  appendBrainstormMessage(projectId: string, content: string) {
    const session = this.store.getOrCreateSession(projectId)
    return this.store.appendMessage(session.sessionId, 'user', content)
  }

  async runBrainstormTurn(projectId: string, sessionId: string, onChunk?: (chunk: string) => void): Promise<{ reply: string }> {
    const cfg = this.manager.getProjects().find((p) => p.id === projectId)
    const agentStore = this.manager.getAgentStore(projectId)
    if (!cfg || !agentStore) throw new Error('Project not found')
    const agent = agentStore.listAgents().find((a) => a.role === 'brainstormer')
    if (!agent) throw new Error('No brainstormer agent configured')

    const messages = this.store.listMessages(sessionId)
    const transcript = messages.map((m) => `${m.role.toUpperCase()}: ${m.content}`).join('\n\n')
    const prompt = [
      'You are in brainstorming mode. Continue a product-requirement discussion.',
      'Give practical follow-up questions and concrete scope suggestions.',
      'Do NOT produce code. Keep concise but complete.',
      '',
      'Conversation so far:',
      transcript || '(empty)'
    ].join('\n')

    const output = await runAgent(cfg, 'brainstorm', prompt, agent, onChunk, { sessionId, sessionMode: 'resume' })
    const reply = readableAgentText(output)
    this.store.appendMessage(sessionId, 'agent', reply)
    return { reply }
  }

  async generatePlanFromBrainstorm(projectId: string, sessionId: string): Promise<{ version: number; planMarkdown: string; draftCount: number }> {
    const cfg = this.manager.getProjects().find((p) => p.id === projectId)
    const agentStore = this.manager.getAgentStore(projectId)
    if (!cfg || !agentStore) throw new Error('Project not found')
    const agent = agentStore.listAgents().find((a) => a.role === 'planner')
    if (!agent) throw new Error('No planner agent configured')

    const messages = this.store.listMessages(sessionId)
    const transcript = messages.map((m) => `${m.role.toUpperCase()}: ${m.content}`).join('\n\n')
    const prompt = [
      'Based on this brainstorm conversation, produce implementation plan and issue drafts.',
      'Output two parts:',
      '1) markdown plan summary',
      '2) a JSON code block containing array field "issues" with objects: title, body, priority(high|medium|low), tags(string[])',
      '',
      transcript
    ].join('\n')

    const output = await runAgent(cfg, 'plan', prompt, agent, undefined, { sessionId: `${sessionId}:planner`, sessionMode: 'resume' })
    const readablePlan = readableAgentText(output)
    let parsed: Array<{ title: string; body: string; priority: 'high' | 'medium' | 'low'; tags: string[] }> = []
    try { parsed = parsePlannerJson(output) } catch {}

    const plan = this.store.savePlan(sessionId, readablePlan, parsed.length ? JSON.stringify({ issues: parsed }) : null)
    const drafts = parsed.map((p, idx) => {
      const labels = Array.from(new Set([...(p.tags || []), `priority:${p.priority}`]))
      return { idx, title: p.title, body: p.body, labels, priority: p.priority }
    })
    this.store.replaceDrafts(sessionId, plan.version, drafts)
    return { version: plan.version, planMarkdown: readablePlan, draftCount: drafts.length }
  }

  listIssueDrafts(projectId: string, sessionId: string, planVersion: number): IssueDraft[] {
    this.store.getOrCreateSession(projectId)
    return this.store.listDrafts(sessionId, planVersion)
  }

  async createIssuesFromDrafts(projectId: string, drafts: Array<{ draftId: number; title: string; body: string; labels: string[] }>): Promise<Array<{ draftId: number; ok: boolean; issueNumber?: number; htmlUrl?: string; error?: string }>> {
    const cfg = this.manager.getProjects().find((p) => p.id === projectId)
    if (!cfg) throw new Error('Project not found')
    const client = createGitHubClient(cfg)

    const out: Array<{ draftId: number; ok: boolean; issueNumber?: number; htmlUrl?: string; error?: string }> = []
    for (const d of drafts) {
      try {
        const resp = await client.issues.create({ owner: cfg.githubOwner, repo: cfg.githubRepo, title: d.title, body: d.body, labels: d.labels })
        this.store.markDraftSynced(d.draftId, resp.data.number, resp.data.html_url)
        out.push({ draftId: d.draftId, ok: true, issueNumber: resp.data.number, htmlUrl: resp.data.html_url })
      } catch (err) {
        out.push({ draftId: d.draftId, ok: false, error: String(err) })
      }
    }
    return out
  }
}
