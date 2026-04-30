import React, { useState, useCallback } from 'react'
import type { IssueUI, ProjectInfo, AgentRole, AgentRoleConfig, AgentDefinitionUI, AgentDefinitionInput } from '../../../electron/ipc/ipc-types'
import { Icon, Pill, Avatar, Topbar } from '../ui'
import type { SimAgent, ActivityEvent } from '../../hooks/useSimulation'
import { useSettings, useAgents, useAgentStore, useSkills, usePipelineConfig } from '../../hooks/useIpc'

// ── Activity Timeline ─────────────────────────────────────────────
export const ActivityView = ({ activity, agents }: { activity: ActivityEvent[]; agents: SimAgent[] }) => {
  const iconFor = (kind: string) => ({ open: 'issue', assign: 'sparkle', branch: 'branch', commit: 'dot', pr: 'pr', ci: 'check', review: 'comment', merge: 'merge' }[kind] ?? 'dot')
  const toneFor = (kind: string) => ({ open: 'info', assign: 'accent', branch: 'neutral', commit: 'neutral', pr: 'purple', ci: 'success', review: 'warn', merge: 'success' }[kind] ?? 'neutral') as 'info' | 'accent' | 'neutral' | 'purple' | 'success' | 'warn'
  const actorOf = (id: string | undefined) => agents.find((a) => a.id === id) || { avatar: (id?.[0] ?? '?').toUpperCase(), short: id, color: 'oklch(70% 0.04 250)', name: id } as SimAgent

  return (
    <div className="view view-activity">
      <Topbar
        title="Activity"
        subtitle={`${activity.length} events · live feed`}
        actions={<Pill tone="success"><span className="pulse on" /> Live</Pill>}
      />
      <div className="activity-feed">
        {activity.length === 0 && (
          <div className="muted-text" style={{ padding: '32px', textAlign: 'center' }}>No activity yet — start the workflow to see events here.</div>
        )}
        {activity.map((e, i) => {
          const actor = actorOf(e.actor)
          return (
            <div key={i} className="activity-row">
              <div className="activity-time">{e.t}</div>
              <div className={`activity-glyph activity-${e.kind}`}>
                <Icon name={iconFor(e.kind)} size={12} />
              </div>
              <div className="activity-body">
                <div className="activity-text">
                  <Avatar agent={actor} size={18} />
                  <strong>{actor.short || actor.name || actor.avatar}</strong>
                  <span>{e.text}</span>
                </div>
                {e.issue && <Pill tone={toneFor(e.kind)}>#{e.issue}</Pill>}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ── Agents CRUD view ─────────────────────────────────────────────

const ROLE_COLORS: Record<string, string> = {
  developer:   'oklch(62% 0.16 265)',
  reviewer:    'oklch(64% 0.14 25)',
  fixer:       'oklch(60% 0.16 45)',
  verifier:    'oklch(58% 0.14 155)',
  brainstormer:'oklch(60% 0.17 210)',
  designer:    'oklch(60% 0.17 335)',
  planner:     'oklch(56% 0.19 290)',
}

const ALL_ROLES = ['developer', 'reviewer', 'fixer', 'verifier', 'brainstormer', 'designer', 'planner'] as const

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

interface AgentModalProps {
  agent?: AgentDefinitionUI
  skills: { path: string; name: string }[]
  onSave: (input: AgentDefinitionInput) => void
  onClose: () => void
}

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

export const AgentsView = ({
  agents: _simAgents,
  issues: _issues,
  projectId,
}: {
  agents: SimAgent[]
  issues: IssueUI[]
  projectId: string | null
}) => {
  const { agents, loading, create, update, remove } = useAgentStore(projectId)
  const skills = useSkills()
  const [editing, setEditing] = useState<AgentDefinitionUI | null | 'new'>(null)
  const [confirmDelete, setConfirmDelete] = useState<number | null>(null)

  const handleSave = useCallback(async (input: AgentDefinitionInput) => {
    if (editing === 'new') {
      await create(input)
    } else if (editing) {
      await update(editing.id, input)
    }
    setEditing(null)
  }, [editing, create, update])

  const handleDelete = useCallback(async (id: number) => {
    await remove(id)
    setConfirmDelete(null)
  }, [remove])

  return (
    <div className="view view-agents">
      <Topbar
        title="Agents"
        subtitle={`${agents.length} agent${agents.length !== 1 ? 's' : ''} · SQLite-backed CRUD`}
        actions={
          <button className="btn btn-primary" style={{ fontSize: 11, padding: '4px 12px' }} onClick={() => setEditing('new')}>
            + New agent
          </button>
        }
      />

      {loading && <div className="muted-text" style={{ padding: 24 }}>Loading…</div>}

      {!loading && agents.length === 0 && (
        <div className="muted-text" style={{ padding: 32, textAlign: 'center' }}>
          No agents yet — create one to assign custom commands, prompts, and skills.
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 12, padding: '16px 20px' }}>
        {agents.map((agent) => {
          const color = ROLE_COLORS[agent.role] ?? 'oklch(60% 0.1 250)'
          return (
            <div key={agent.id} className="agent-card" style={{ border: '1px solid var(--line-1)', borderRadius: 10, padding: 16, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <div style={{ width: 36, height: 36, borderRadius: '50%', background: color, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'white', fontWeight: 700, fontSize: 15, flexShrink: 0 }}>
                  {agent.name[0].toUpperCase()}
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 600, fontSize: 13, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{agent.name}</div>
                  <div style={{ fontFamily: 'var(--font-mono)', fontSize: 10, opacity: 0.55 }}>{agent.role}</div>
                </div>
                <div style={{ display: 'flex', gap: 4 }}>
                  <button className="btn" style={{ padding: '2px 7px', fontSize: 11 }} onClick={() => setEditing(agent)}>Edit</button>
                  <button className="btn" style={{ padding: '2px 7px', fontSize: 11, color: 'var(--red)' }} onClick={() => setConfirmDelete(agent.id)}>Del</button>
                </div>
              </div>
              {agent.command && <div style={{ fontFamily: 'var(--font-mono)', fontSize: 10.5, opacity: 0.6, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>⌥ {agent.command}</div>}
              {agent.skills.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                  {agent.skills.map((s) => <Pill key={s} tone="neutral" style={{ fontSize: 10 }}>{s.split('/').pop()}</Pill>)}
                </div>
              )}
            </div>
          )
        })}
      </div>

      {(editing === 'new' || editing) && (
        <AgentModal
          agent={editing === 'new' ? undefined : editing}
          skills={skills}
          onSave={handleSave}
          onClose={() => setEditing(null)}
        />
      )}

      {confirmDelete !== null && (
        <div className="modal-overlay" onClick={() => setConfirmDelete(null)}>
          <div className="modal-panel" onClick={(e) => e.stopPropagation()} style={{ width: 340 }}>
            <div className="modal-header">
              <span className="modal-title">删除 agent？</span>
              <button className="modal-close icon-btn" onClick={() => setConfirmDelete(null)}><Icon name="x" size={14} /></button>
            </div>
            <div className="modal-form">
              <p style={{ margin: 0, color: 'var(--text-2)', fontSize: 13 }}>此操作不可撤销。</p>
              <div className="modal-actions">
                <button className="btn" onClick={() => setConfirmDelete(null)}>取消</button>
                <button className="btn" style={{ color: 'var(--red, #e05252)', borderColor: 'var(--red, #e05252)' }} onClick={() => handleDelete(confirmDelete)}>删除</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

// ── Shared editable field components ─────────────────────────────

// ── Shared editable field components ─────────────────────────────


interface FieldEditProps {
  label: string
  value: string
  placeholder?: string
  isEditing: boolean
  draft: string
  setDraft: (v: string) => void
  onEdit: () => void
  onCommit: () => void
  onCancel: () => void
  saving?: boolean
  mono?: boolean
}

/** Full-width settings-block style editable field */
const AgentFieldEditable = (p: FieldEditProps) => (
  <div className="field-row">
    <div className="field-label">{p.label}</div>
    {p.isEditing ? (
      <div style={{ display: 'flex', gap: 6, alignItems: 'center', flex: 1 }}>
        <input
          className={`field-value ${p.mono ? 'mono' : ''}`}
          value={p.draft}
          placeholder={p.placeholder}
          autoFocus
          style={{ flex: 1, border: '1px solid var(--line-2)', borderRadius: 5, padding: '2px 8px', fontFamily: p.mono ? 'var(--font-mono)' : undefined, fontSize: 12, background: 'var(--surface-2)', color: 'var(--text-1)', outline: 'none' }}
          onChange={(e) => p.setDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') p.onCommit(); if (e.key === 'Escape') p.onCancel() }}
        />
        <button className="btn" style={{ padding: '3px 8px', fontSize: 11 }} onClick={p.onCommit} disabled={p.saving}>Save</button>
        <button className="btn" style={{ padding: '3px 8px', fontSize: 11 }} onClick={p.onCancel}>Cancel</button>
      </div>
    ) : (
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flex: 1 }}>
        <div className={`field-value ${p.mono ? 'mono' : ''}`} style={{ flex: 1, opacity: p.value ? 1 : 0.4 }}>
          {p.value || (p.placeholder ?? '—')}
        </div>
        <button className="btn" style={{ padding: '2px 8px', fontSize: 11 }} onClick={p.onEdit}>Edit</button>
      </div>
    )}
  </div>
)

/** Compact inline field for agent role cards */
const AgentInlineField = (p: FieldEditProps) => (
  <div className="agent-inline-row">
    <span style={{ width: 58, fontSize: 11, color: 'var(--text-3)', flexShrink: 0 }}>{p.label}</span>
    {p.isEditing ? (
      <>
        <input
          value={p.draft}
          placeholder={p.placeholder}
          autoFocus
          style={{ flex: 1, border: '1px solid var(--line-2)', borderRadius: 4, padding: '2px 6px', fontFamily: 'var(--font-mono)', fontSize: 11, background: 'var(--surface-2)', color: 'var(--text-1)', outline: 'none' }}
          onChange={(e) => p.setDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') p.onCommit(); if (e.key === 'Escape') p.onCancel() }}
        />
        <button className="btn" style={{ padding: '2px 6px', fontSize: 10 }} onClick={p.onCommit} disabled={p.saving}>✓</button>
        <button className="btn" style={{ padding: '2px 6px', fontSize: 10 }} onClick={p.onCancel}>✕</button>
      </>
    ) : (
      <>
        <span style={{ flex: 1, fontFamily: p.mono ? 'var(--font-mono)' : undefined, fontSize: 11.5, color: p.value ? 'var(--text-1)' : 'var(--text-3)' }}>
          {p.value || (p.placeholder ?? '—')}
        </span>
        <button
          className="agent-inline-edit-btn"
          onClick={p.onEdit}
        >
          Edit
        </button>
      </>
    )}
  </div>
)

// ── Settings ──────────────────────────────────────────────────────
export const SettingsView = ({ project }: { project: ProjectInfo }) => {
  const { settings, update } = useSettings(project.id)
  const { config: pipelineConfig, set: setPipeline } = usePipelineConfig(project.id)
  const { agents } = useAgentStore(project.id)
  const [saved, setSaved] = useState(false)

  const handleUpdate = async (patch: Parameters<typeof update>[0]) => {
    const res = await update(patch)
    if (res.ok) { setSaved(true); setTimeout(() => setSaved(false), 2000) }
  }

  const PIPELINE_STAGES = ['brainstorm', 'design', 'plan', 'dev', 'review_1', 'review_2', 'review_3', 'fix_1', 'fix_2', 'fix_3', 'verify']

  return (
    <div className="view view-settings">
      <Topbar
        title="Settings"
        subtitle="Connections, policies, and workflow config"
        actions={saved && <Pill tone="success"><Icon name="check" size={11} /> Saved</Pill>}
      />
      <div className="settings-stack">
        <SettingsBlock title="GitHub connection" hint={`Repository: ${project.repo}`}>
          <Field label="Owner" value={project.org} mono />
          <Field label="Repository" value={project.repo} mono />
          <FieldEditable
            label="Base branch"
            value={settings?.baseBranch ?? project.defaultBranch}
            mono
            onSave={(v) => handleUpdate({ baseBranch: v })}
          />
          <FieldEditable
            label="GitHub Token"
            value={settings?.githubToken ?? ''}
            mono
            placeholder="not set"
            sensitive
            onSave={(v) => handleUpdate({ githubToken: v })}
          />
        </SettingsBlock>

        <SettingsBlock title="Workflow policy" hint="Review layers and retry limits">
          <FieldEditable
            label="Review layers"
            value={String(settings?.reviewLayers ?? 1)}
            onSave={(v) => handleUpdate({ reviewLayers: Number(v) })}
          />
          <FieldEditable
            label="Max review-fix loops"
            value={String(settings?.maxReviewFixLoops ?? 3)}
            onSave={(v) => handleUpdate({ maxReviewFixLoops: Number(v) })}
          />
          <FieldEditable
            label="Max retries"
            value={String(settings?.agentMaxRetries ?? 3)}
            onSave={(v) => handleUpdate({ agentMaxRetries: Number(v) })}
          />
        </SettingsBlock>

        <SettingsBlock title="Agent timing" hint="Polling and timeout configuration">
          <FieldEditable
            label="Poll interval (ms)"
            value={String(settings?.pollIntervalMs ?? 5000)}
            onSave={(v) => handleUpdate({ pollIntervalMs: Number(v) })}
          />
          <FieldEditable
            label="Idle timeout (ms)"
            value={String(settings?.agentIdleTimeoutMs ?? 300000)}
            onSave={(v) => handleUpdate({ agentIdleTimeoutMs: Number(v) })}
          />
        </SettingsBlock>

        {agents.length > 0 && (
          <SettingsBlock title="Pipeline agent assignments" hint="Assign a specific agent to each pipeline stage">
            {PIPELINE_STAGES.map((stage) => {
              const cfg = pipelineConfig.find((c) => c.stage === stage)
              return (
                <div key={stage} className="field-row">
                  <div className="field-label" style={{ fontFamily: 'var(--font-mono)', fontSize: 11 }}>{stage}</div>
                  <select
                    value={cfg?.agentId ?? ''}
                    style={{ fontSize: 12, background: 'var(--surface-2)', color: 'var(--text-1)', border: '1px solid var(--line-2)', borderRadius: 5, padding: '2px 6px' }}
                    onChange={(e) => setPipeline(stage, e.target.value === '' ? null : Number(e.target.value))}
                  >
                    <option value="">Auto (by role)</option>
                    {agents.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.role})</option>)}
                  </select>
                </div>
              )
            })}
          </SettingsBlock>
        )}
      </div>
    </div>
  )
}

const SettingsBlock = ({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) => (
  <section className="settings-block">
    <div className="settings-head">
      <h3>{title}</h3>
      {hint && <p>{hint}</p>}
    </div>
    <div className="settings-body">{children}</div>
  </section>
)

const Field = ({ label, value, mono }: { label: string; value: string; mono?: boolean }) => (
  <div className="field-row">
    <div className="field-label">{label}</div>
    <div className={`field-value ${mono ? 'mono' : ''}`}>{value}</div>
  </div>
)

const FieldEditable = ({ label, value, onSave, mono, placeholder, sensitive }: {
  label: string; value: string; onSave: (v: string) => void
  mono?: boolean; placeholder?: string; sensitive?: boolean
}) => {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  // Don't pre-fill sensitive fields (masked value) when opening editor
  const openEdit = () => { setDraft(sensitive ? '' : value); setEditing(true) }

  return (
    <div className="field-row">
      <div className="field-label">{label}</div>
      {editing ? (
        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <input
            className={`field-value ${mono ? 'mono' : ''}`}
            value={draft}
            autoFocus
            type={sensitive ? 'password' : 'text'}
            placeholder={sensitive ? 'paste new token…' : placeholder}
            style={{ border: '1px solid var(--line-2)', borderRadius: 5, padding: '2px 8px', fontFamily: mono ? 'var(--font-mono)' : undefined, fontSize: 12, background: 'var(--surface-2)', color: 'var(--text-1)', outline: 'none', flex: 1 }}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { onSave(draft); setEditing(false) } if (e.key === 'Escape') setEditing(false) }}
          />
          <button className="btn" style={{ padding: '3px 8px', fontSize: 11 }} onClick={() => { onSave(draft); setEditing(false) }}>Save</button>
          <button className="btn" style={{ padding: '3px 8px', fontSize: 11 }} onClick={() => setEditing(false)}>Cancel</button>
        </div>
      ) : (
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <div className={`field-value ${mono ? 'mono' : ''}`} style={{ flex: 1, opacity: value ? 1 : 0.4 }}>
            {value || (placeholder ?? '—')}
          </div>
          <button className="btn" style={{ padding: '2px 8px', fontSize: 11, marginLeft: 'auto' }} onClick={openEdit}>Edit</button>
        </div>
      )}
    </div>
  )
}
