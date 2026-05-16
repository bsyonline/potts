import React, { useState, useMemo, useCallback } from 'react'
import type { IssueUI, ProjectInfo, AgentRole, AgentRoleConfig, AgentDefinitionUI, AgentDefinitionInput } from '../../../electron/ipc/ipc-types'
import { Icon, Pill, Avatar, Topbar } from '../ui'
import type { SimAgent, ActivityEvent } from '../../hooks/useSimulation'
import { useSettings, useGlobalSettings, useAgents, usePipelineConfig, useAgentStore, useAllSkillsStatus, useSkillBody } from '../../hooks/useIpc'
import { formatAgentModelDisplay } from './agent-model-display'
import { CUSTOM_MODEL_VALUE, getCustomModelInputValue, getModelSelectValue } from './agent-model-selection'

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
                  <div className="activity-actor">
                    <Avatar agent={actor} size={18} />
                    <strong>{actor.short || actor.name || actor.avatar}</strong>
                  </div>
                  <span className="activity-message">{e.text}</span>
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

const ALL_ROLES = ['developer', 'reviewer', 'fixer', 'verifier', 'brainstormer', 'designer', 'planner'] as const

const ALL_BACKENDS = ['claude', 'codex', 'opencode'] as const
type Backend = typeof ALL_BACKENDS[number]

const BACKEND_MODELS: Record<Backend, string[]> = {
  claude: [
    'claude-sonnet-4-6',
    'claude-opus-4-7',
    'claude-haiku-4-5',
  ],
  codex: [
    'gpt-5.5',
    'gpt-5.4',
    'gpt-5.4-mini',
    'gpt-5.3-codex',
    'gpt-5.2',
  ],
  opencode: [
    'opencode/big-pickle',
    'opencode/gpt-5-nano',
    'opencode/hy3-preview-free',
    'opencode/minimax-m2.5-free',
    'opencode/nemotron-3-super-free',
    'alibaba/qvq-max',
    'alibaba/qwen-flash',
    'alibaba/qwen-max',
    'alibaba/qwen-mt-plus',
    'alibaba/qwen-mt-turbo',
    'alibaba/qwen-omni-turbo',
    'alibaba/qwen-omni-turbo-realtime',
    'alibaba/qwen-plus',
    'alibaba/qwen-plus-character-ja',
    'alibaba/qwen-turbo',
    'alibaba/qwen-vl-max',
    'alibaba/qwen-vl-ocr',
    'alibaba/qwen-vl-plus',
    'alibaba/qwen2-5-14b-instruct',
    'alibaba/qwen2-5-32b-instruct',
    'alibaba/qwen2-5-72b-instruct',
    'alibaba/qwen2-5-7b-instruct',
    'alibaba/qwen2-5-omni-7b',
    'alibaba/qwen2-5-vl-72b-instruct',
    'alibaba/qwen2-5-vl-7b-instruct',
    'alibaba/qwen3-14b',
    'alibaba/qwen3-235b-a22b',
    'alibaba/qwen3-32b',
    'alibaba/qwen3-8b',
    'alibaba/qwen3-asr-flash',
    'alibaba/qwen3-coder-30b-a3b-instruct',
    'alibaba/qwen3-coder-480b-a35b-instruct',
    'alibaba/qwen3-coder-flash',
    'alibaba/qwen3-coder-plus',
    'alibaba/qwen3-livetranslate-flash-realtime',
    'alibaba/qwen3-max',
    'alibaba/qwen3-next-80b-a3b-instruct',
    'alibaba/qwen3-next-80b-a3b-thinking',
    'alibaba/qwen3-omni-flash',
    'alibaba/qwen3-omni-flash-realtime',
    'alibaba/qwen3-vl-235b-a22b',
    'alibaba/qwen3-vl-30b-a3b',
    'alibaba/qwen3-vl-plus',
    'alibaba/qwen3.5-122b-a10b',
    'alibaba/qwen3.5-27b',
    'alibaba/qwen3.5-35b-a3b',
    'alibaba/qwen3.5-397b-a17b',
    'alibaba/qwen3.5-plus',
    'alibaba/qwen3.6-27b',
    'alibaba/qwen3.6-35b-a3b',
    'alibaba/qwen3.6-plus',
    'alibaba/qwq-plus',
    'bailian-coding-plan/glm-4.7',
    'bailian-coding-plan/glm-5',
    'bailian-coding-plan/kimi-k2.5',
    'bailian-coding-plan/MiniMax-M2.5',
    'bailian-coding-plan/qwen3-coder-next',
    'bailian-coding-plan/qwen3-coder-plus',
    'bailian-coding-plan/qwen3-max-2026-01-23',
    'bailian-coding-plan/qwen3.5-plus',
    'bailian-coding-plan/qwen3.6-plus',
    'github-copilot/claude-haiku-4.5',
    'github-copilot/claude-opus-4.5',
    'github-copilot/claude-opus-4.6',
    'github-copilot/claude-opus-4.7',
    'github-copilot/claude-opus-41',
    'github-copilot/claude-sonnet-4',
    'github-copilot/claude-sonnet-4.5',
    'github-copilot/claude-sonnet-4.6',
    'github-copilot/gemini-2.5-pro',
    'github-copilot/gemini-3-flash-preview',
    'github-copilot/gemini-3-pro-preview',
    'github-copilot/gemini-3.1-pro-preview',
    'github-copilot/gpt-4.1',
    'github-copilot/gpt-4o',
    'github-copilot/gpt-5',
    'github-copilot/gpt-5-mini',
    'github-copilot/gpt-5.1',
    'github-copilot/gpt-5.1-codex',
    'github-copilot/gpt-5.1-codex-max',
    'github-copilot/gpt-5.1-codex-mini',
    'github-copilot/gpt-5.2',
    'github-copilot/gpt-5.2-codex',
    'github-copilot/gpt-5.3-codex',
    'github-copilot/gpt-5.4',
    'github-copilot/gpt-5.4-mini',
    'github-copilot/gpt-5.5',
    'github-copilot/grok-code-fast-1',
    'github-models/ai21-labs/ai21-jamba-1.5-large',
    'github-models/ai21-labs/ai21-jamba-1.5-mini',
    'github-models/cohere/cohere-command-a',
    'github-models/cohere/cohere-command-r',
    'github-models/cohere/cohere-command-r-08-2024',
    'github-models/cohere/cohere-command-r-plus',
    'github-models/cohere/cohere-command-r-plus-08-2024',
    'github-models/core42/jais-30b-chat',
    'github-models/deepseek/deepseek-r1',
    'github-models/deepseek/deepseek-r1-0528',
    'github-models/deepseek/deepseek-v3-0324',
    'github-models/meta/llama-3.2-11b-vision-instruct',
    'github-models/meta/llama-3.2-90b-vision-instruct',
    'github-models/meta/llama-3.3-70b-instruct',
    'github-models/meta/llama-4-maverick-17b-128e-instruct-fp8',
    'github-models/meta/llama-4-scout-17b-16e-instruct',
    'github-models/meta/meta-llama-3-70b-instruct',
    'github-models/meta/meta-llama-3-8b-instruct',
    'github-models/meta/meta-llama-3.1-405b-instruct',
    'github-models/meta/meta-llama-3.1-70b-instruct',
    'github-models/meta/meta-llama-3.1-8b-instruct',
    'github-models/microsoft/mai-ds-r1',
    'github-models/microsoft/phi-3-medium-128k-instruct',
    'github-models/microsoft/phi-3-medium-4k-instruct',
    'github-models/microsoft/phi-3-mini-128k-instruct',
    'github-models/microsoft/phi-3-mini-4k-instruct',
    'github-models/microsoft/phi-3-small-128k-instruct',
    'github-models/microsoft/phi-3-small-8k-instruct',
    'github-models/microsoft/phi-3.5-mini-instruct',
    'github-models/microsoft/phi-3.5-moe-instruct',
    'github-models/microsoft/phi-3.5-vision-instruct',
    'github-models/microsoft/phi-4',
    'github-models/microsoft/phi-4-mini-instruct',
    'github-models/microsoft/phi-4-mini-reasoning',
    'github-models/microsoft/phi-4-multimodal-instruct',
    'github-models/microsoft/phi-4-reasoning',
    'github-models/mistral-ai/codestral-2501',
    'github-models/mistral-ai/ministral-3b',
    'github-models/mistral-ai/mistral-large-2411',
    'github-models/mistral-ai/mistral-medium-2505',
    'github-models/mistral-ai/mistral-nemo',
    'github-models/mistral-ai/mistral-small-2503',
    'github-models/openai/gpt-4.1',
    'github-models/openai/gpt-4.1-mini',
    'github-models/openai/gpt-4.1-nano',
    'github-models/openai/gpt-4o',
    'github-models/openai/gpt-4o-mini',
    'github-models/openai/o1',
    'github-models/openai/o1-mini',
    'github-models/openai/o1-preview',
    'github-models/openai/o3',
    'github-models/openai/o3-mini',
    'github-models/openai/o4-mini',
    'github-models/xai/grok-3',
    'github-models/xai/grok-3-mini',
  ],
}

const BACKEND_COMMANDS: Record<Backend, (model?: string) => string> = {
  claude:   (m?) => m
    ? `claude --dangerously-skip-permissions --model ${m} -p -- "$AGENT_PROMPT"`
    : `claude --dangerously-skip-permissions -p -- "$AGENT_PROMPT"`,
  codex:    (m?) => m
    ? `codex exec --ignore-user-config --ignore-rules --full-auto --model ${m} -- "$AGENT_PROMPT"`
    : `codex exec --ignore-user-config --ignore-rules --full-auto -- "$AGENT_PROMPT"`,
  opencode: (m?) => m
    ? `opencode run --dangerously-skip-permissions --model ${m} -- "$AGENT_PROMPT"`
    : `opencode run --dangerously-skip-permissions -- "$AGENT_PROMPT"`,
}

interface AgentModalProps {
  agent?: AgentDefinitionUI
  onSave: (input: AgentDefinitionInput) => void
  onClose: () => void
}

function AgentModal({ agent, onSave, onClose }: AgentModalProps) {
  const [name, setName] = useState(agent?.name ?? '')
  const [role, setRole] = useState<string>(agent?.role ?? 'developer')
  const [prompt, setPrompt] = useState(agent?.prompt ?? '')
  const [backend, setBackend] = useState<Backend>((agent?.backend as Backend) ?? 'codex')
  const [model, setModel] = useState<string>(agent?.model ?? BACKEND_MODELS[(agent?.backend as Backend) ?? 'codex'][0] ?? '')

  const handleBackendChange = (b: Backend) => {
    setBackend(b)
    setModel(BACKEND_MODELS[b][0] ?? '')
  }

  const modelOptions = BACKEND_MODELS[backend]
  const modelSelectValue = getModelSelectValue(model, modelOptions)
  const customModelValue = getCustomModelInputValue(model, modelOptions)

  const handleModelChange = (value: string) => {
    if (value === CUSTOM_MODEL_VALUE) {
      setModel((current) => modelOptions.includes(current) ? '' : current)
      return
    }
    setModel(value)
  }

  const handleSave = () => {
    if (!name.trim()) return
    onSave({
      name: name.trim(),
      role: role as AgentDefinitionUI['role'],
      prompt: prompt.trim() || null,
      backend,
      model: model.trim() || null,
      // Runtime pipeline skills are resolved by stage defaults/preflight checks.
      skills: [],
    })
  }

  const previewCommand = BACKEND_COMMANDS[backend](model || undefined)
  const showModel = true

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <form className="modal agent-modal" onClick={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); handleSave() }}>
        <header className="modal-head">
          <h3>{agent ? 'Edit agent' : 'Add agent'}</h3>
          <button type="button" className="modal-close" onClick={onClose}><Icon name="x" size={14} /></button>
        </header>
        <div className="modal-body">
          <div className="modal-row">
            <label>Name</label>
            <input
              value={name}
              placeholder="e.g. Bashir"
              onChange={(e) => setName(e.target.value)}
              autoFocus
            />
          </div>

          <div className="modal-row">
            <label>Role</label>
            <select value={role} onChange={(e) => setRole(e.target.value)}>
              {ALL_ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
          </div>

          <div className="modal-row">
            <label>Tool</label>
            <select value={backend} onChange={(e) => handleBackendChange(e.target.value as Backend)}>
              {ALL_BACKENDS.map((b) => <option key={b} value={b}>{b}</option>)}
            </select>
          </div>

          {showModel && (
            <div className="modal-row">
              <label>Model</label>
              <select value={modelSelectValue} onChange={(e) => handleModelChange(e.target.value)}>
                {modelOptions.map((m) => <option key={m} value={m}>{formatAgentModelDisplay(m)}</option>)}
                <option value={CUSTOM_MODEL_VALUE}>Custom model…</option>
              </select>
            </div>
          )}

          {showModel && modelSelectValue === CUSTOM_MODEL_VALUE && (
            <div className="modal-row">
              <label>Custom model</label>
              <input
                value={customModelValue}
                placeholder="e.g. gpt-5.1"
                onChange={(e) => setModel(e.target.value)}
              />
            </div>
          )}

          <div className="modal-row">
            <label>Command</label>
            <div className="agent-command-preview">{previewCommand}</div>
          </div>

          <div className="modal-row">
            <label>System prompt</label>
            <textarea
              value={prompt}
              rows={3}
              placeholder="A short note about how this agent works"
              onChange={(e) => setPrompt(e.target.value)}
            />
          </div>

        </div>
        <footer className="modal-foot">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={!name.trim()}>
            <Icon name={agent ? 'check' : 'plus'} size={12} /> {agent ? 'Save agent' : 'Add agent'}
          </button>
        </footer>
      </form>
    </div>
  )
}

export const AgentsView = ({
  agents: simAgents,
  issues,
  storedAgents,
  loading,
  createAgent,
  updateAgent,
  removeAgent,
}: {
  agents: SimAgent[]
  issues: IssueUI[]
  storedAgents: AgentDefinitionUI[]
  loading: boolean
  createAgent: (input: AgentDefinitionInput) => Promise<AgentDefinitionUI>
  updateAgent: (id: number, patch: Partial<AgentDefinitionInput>) => Promise<AgentDefinitionUI | null>
  removeAgent: (id: number) => Promise<boolean>
}) => {
  const [editing, setEditing] = useState<AgentDefinitionUI | null | 'new'>(null)
  const [confirmDelete, setConfirmDelete] = useState<number | null>(null)

  const openCreate = useCallback(() => {
    setEditing('new')
  }, [])

  const openEdit = useCallback((agent: AgentDefinitionUI) => {
    setEditing(agent)
  }, [])

  const handleSave = useCallback(async (input: AgentDefinitionInput) => {
    if (editing === 'new') {
      await createAgent(input)
    } else if (editing) {
      await updateAgent(editing.id, input)
    }

    setEditing(null)
  }, [editing, createAgent, updateAgent])

  const handleDelete = useCallback(async (id: number) => {
    await removeAgent(id)
    setConfirmDelete(null)
  }, [removeAgent])

  return (
    <div className="view view-agents">
      <Topbar
        title="Agents"
        subtitle={`${storedAgents.length} configured · ${simAgents.filter((a) => a.busy).length} working now`}
        actions={
          <button className="btn btn-primary btn-sm" onClick={openCreate}>
            <Icon name="plus" size={13} /> Add agent
          </button>
        }
      />

      {loading && <div className="muted-text" style={{ padding: 24 }}>Loading…</div>}

      {!loading && storedAgents.length === 0 && (
        <div className="muted-text" style={{ padding: 32, textAlign: 'center' }}>
          No agents yet — create one to assign custom commands and prompts.
        </div>
      )}

      <div className="agents-grid">
        {storedAgents.map((agent) => {
          const sim = simAgents.find((a) => a.name === agent.name || a.short === agent.name || a.id === String(agent.id))
          const current = sim?.currentIssue ? issues.find((i) => i.number === sim.currentIssue) : null
          const displayModel = formatAgentModelDisplay(agent.model)
          const persona = agent.prompt?.trim() || `${agent.name} handles ${agent.role} work through ${agent.backend}${agent.model ? ` · ${displayModel}` : ''}.`
          return (
            <div key={agent.id} className="agent-card">
              <div className="agent-card-head">
                <Avatar agent={{ name: agent.name, avatar: agent.name[0]?.toUpperCase() ?? '?' }} size={42} />
                <div className="agent-card-titles">
                  <div className="agent-card-name">{agent.name}</div>
                  <div className="agent-card-role">{agent.role}</div>
                </div>
                <div className={`agent-status ${sim?.busy ? 'busy' : 'idle'}`}>
                  <span className="agent-status-dot" />
                  {sim?.busy ? 'Working' : 'Idle'}
                </div>
              </div>

              <p className="agent-persona">{persona}</p>

              <div className="agent-card-meta">
                <div><span className="muted-text">Tool</span><code>{agent.backend}</code></div>
                <div><span className="muted-text">Model</span><code>{displayModel}</code></div>
                {current && <div><span className="muted-text">Current</span><span>#{current.number} {current.title.slice(0, 28)}{current.title.length > 28 ? '…' : ''}</span></div>}
                <div className="agent-card-actions">
                  <button className="agent-inline-edit-btn" onClick={() => openEdit(agent)}>Edit</button>
                  <button className="agent-inline-edit-btn agent-inline-delete-btn" onClick={() => setConfirmDelete(agent.id)}>Delete</button>
                </div>
              </div>
            </div>
          )
        })}
      </div>

      {(editing === 'new' || editing) && (
        <AgentModal
          agent={editing === 'new' ? undefined : editing}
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

// ── Global Settings (no project required) ─────────────────────────
export const GlobalSettingsView = () => {
  const { settings, update } = useGlobalSettings()
  const [saved, setSaved] = useState(false)

  const handleUpdate = async (patch: Parameters<typeof update>[0]) => {
    const res = await update(patch)
    if (res.ok) { setSaved(true); setTimeout(() => setSaved(false), 2000) }
  }

  return (
    <div className="view view-settings">
      <Topbar
        title="Settings"
        subtitle="Global configuration"
        actions={saved && <Pill tone="success"><Icon name="check" size={11} /> Saved</Pill>}
      />
      <div className="settings-stack">
        <SettingsBlock title="Global" hint="Shared across all projects">
          <FieldEditable
            label="GitHub Token"
            value={settings?.githubToken ?? ''}
            mono
            placeholder="ghp_... (not set)"
            sensitive
            onSave={(v) => handleUpdate({ githubToken: v })}
          />
        </SettingsBlock>
      </div>
    </div>
  )
}

// ── Project Settings ───────────────────────────────────────────────
export const SettingsView = ({ project }: { project: ProjectInfo }) => {
  const { settings, update } = useSettings(project.id)
  const { settings: globalSettings, update: updateGlobal } = useGlobalSettings()
  const { config: pipelineConfig, set: setPipeline } = usePipelineConfig(project.id)
  const { agents } = useAgentStore(project.id)
  const [saved, setSaved] = useState(false)

  const handleUpdate = async (patch: Parameters<typeof update>[0]) => {
    const res = await update(patch)
    if (res.ok) { setSaved(true); setTimeout(() => setSaved(false), 2000) }
  }

  const handleGlobalUpdate = async (patch: Parameters<typeof updateGlobal>[0]) => {
    const res = await updateGlobal(patch)
    if (res.ok) { setSaved(true); setTimeout(() => setSaved(false), 2000) }
  }

  const PIPELINE_STAGES = ['brainstorm', 'design', 'plan', 'dev', 'review', 'fix', 'blocked', 'done']

  return (
    <div className="view view-settings">
      <Topbar
        title="Settings"
        subtitle="Connections, policies, and workflow config"
        actions={saved && <Pill tone="success"><Icon name="check" size={11} /> Saved</Pill>}
      />
      <div className="settings-stack">
        <SettingsBlock title="Global" hint="Shared across all projects">
          <FieldEditable
            label="GitHub Token"
            value={globalSettings?.githubToken ?? ''}
            mono
            placeholder="ghp_... (not set)"
            sensitive
            onSave={(v) => handleGlobalUpdate({ githubToken: v })}
          />
        </SettingsBlock>

        <SettingsBlock title="GitHub connection" hint={`Repository: ${project.repo}`}>
          <Field label="Owner" value={project.org} mono />
          <Field label="Repository" value={project.repo} mono />
          <FieldEditable
            label="Base branch"
            value={settings?.baseBranch ?? project.defaultBranch}
            mono
            onSave={(v) => handleUpdate({ baseBranch: v })}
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

export const SkillsView = () => {
  const { rows, loading, reload, install } = useAllSkillsStatus()
  const [selectedKey, setSelectedKey] = useState<string>('')
  const [filter, setFilter] = useState<'all' | 'missing' | 'installed'>('all')
  const [query, setQuery] = useState('')
  const [installingKey, setInstallingKey] = useState<string | null>(null)
  const [installError, setInstallError] = useState<string | null>(null)

  const handleInstall = useCallback(async (backend: 'claude' | 'codex' | 'opencode', skillId: string) => {
    const key = `${backend}:${skillId}`
    setInstallError(null)
    setInstallingKey(key)
    try {
      const result = await install({ backend, skillId })
      if (!result.ok) {
        setInstallError(result.error ?? `Failed to install ${skillId} for ${backend}`)
      }
    } finally {
      setInstallingKey(null)
    }
  }, [install])

  const groupedSkills = useMemo(() => {
    const map = new Map<string, { skillId: string; skillName: string; rows: typeof rows; missing: number; installed: number }>()
    for (const row of rows) {
      const key = row.skillId
      const current = map.get(key)
      if (!current) {
        map.set(key, { skillId: row.skillId, skillName: row.skillName, rows: [row], missing: row.installed ? 0 : 1, installed: row.installed ? 1 : 0 })
      } else {
        current.rows.push(row)
        if (row.installed) current.installed += 1
        else current.missing += 1
      }
    }
    return [...map.values()]
      .map((g) => ({ ...g, rows: [...g.rows].sort((a, b) => `${a.backend}:${a.stage}`.localeCompare(`${b.backend}:${b.stage}`)) }))
      .sort((a, b) => a.skillName.localeCompare(b.skillName))
  }, [rows])

  const filteredSkills = useMemo(() => {
    const q = query.trim().toLowerCase()
    return groupedSkills.filter((group) => {
      if (filter === 'missing' && group.missing === 0) return false
      if (filter === 'installed' && group.missing > 0) return false
      if (!q) return true
      return `${group.skillName} ${group.rows.map((r) => `${r.backend} ${r.stage}`).join(' ')}`.toLowerCase().includes(q)
    })
  }, [groupedSkills, filter, query])

  const counts = useMemo(() => ({
    all: groupedSkills.length,
    missing: groupedSkills.filter((g) => g.missing > 0).length,
    installed: groupedSkills.filter((g) => g.missing === 0).length,
  }), [groupedSkills])

  const selected = useMemo(() => {
    if (filteredSkills.length === 0) return null
    return filteredSkills.find((group) => group.skillId === selectedKey) ?? filteredSkills[0]
  }, [filteredSkills, selectedKey])
  const { body: skillBody, loading: bodyLoading } = useSkillBody(selected?.skillId ?? null)

  return (
    <div className="view view-skills">
      <Topbar
        title="Skills"
        subtitle="Required pipeline skills only"
        actions={
          <>
            <div className="seg-control">
              <button className={`seg-btn ${filter === 'all' ? 'active' : ''}`} onClick={() => setFilter('all')}>
                All <span className="seg-count">{counts.all}</span>
              </button>
              <button className={`seg-btn ${filter === 'missing' ? 'active' : ''}`} onClick={() => setFilter('missing')}>
                Missing <span className="seg-count">{counts.missing}</span>
              </button>
              <button className={`seg-btn ${filter === 'installed' ? 'active' : ''}`} onClick={() => setFilter('installed')}>
                Installed <span className="seg-count">{counts.installed}</span>
              </button>
            </div>
            <div className="search-input" style={{ width: 220 }}>
              <Icon name="search" size={13} />
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search skills" />
            </div>
            <button className="btn btn-sm" onClick={reload}><Icon name="refresh" size={12} /> Refresh</button>
          </>
        }
      />

      {installError && (
        <div className="sync-error-banner" style={{ marginTop: 8 }}>
          <Icon name="warning" size={13} />
          <span>{installError}</span>
        </div>
      )}

      {loading && <div className="muted-text" style={{ padding: 24 }}>Loading…</div>}

      {!loading && (
        <div className="skills-layout">
          <div className="skills-list">
            {filteredSkills.map((group) => {
              const key = group.skillId
              const active = selected ? key === selected.skillId : false
              return (
                <div key={key} className={`skill-row ${active ? 'active' : ''}`} onClick={() => setSelectedKey(group.skillId)}>
                  <span className="skill-source-chip builtin">S</span>
                  <div className="skill-row-main">
                    <div className="skill-row-title">{group.skillName}</div>
                    <div className="skill-row-meta">
                      <Pill tone="neutral">{group.rows.length} variants</Pill>
                      <Pill tone={group.missing > 0 ? 'danger' : 'success'}>{group.missing > 0 ? `${group.missing} missing` : 'all installed'}</Pill>
                    </div>
                  </div>
                </div>
              )
            })}
            {filteredSkills.length === 0 && <div className="muted-text" style={{ padding: 24, textAlign: 'center' }}>No skills match.</div>}
          </div>

          <div className="skills-detail">
            {!selected && <div className="muted-text">No skill selected.</div>}
            {selected && (
              <>
                <div className="skill-detail-inner">
                <div className="skill-detail-head">
                  <span className="skill-source-chip skill-source-chip-lg builtin">S</span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="muted-text">Built-in · Potts</div>
                    <h2 style={{ margin: '4px 0 0' }}>{selected.skillName}</h2>
                    <div className="skill-meta-row">
                      <span className="muted-text">variants: {selected.rows.length}</span>
                    </div>
                  </div>
                  <Pill tone={selected.missing > 0 ? 'danger' : 'success'}>{selected.missing > 0 ? 'Partially Missing' : 'Installed'}</Pill>
                </div>
                {selected.missing > 0 ? (
                  <div className="skill-banner skill-banner-warn">
                    <Icon name="dot" size={11} /> Missing in some tools. Install from the cards below.
                  </div>
                ) : (
                  <div className="skill-banner skill-banner-info">
                    <Icon name="dot" size={11} /> Installed across all detected tools.
                  </div>
                )}

                <div className="skill-body-wrap">
                  <div className="skill-body-toolbar">
                    <span className="skill-body-filename mono">SKILL.md</span>
                    <span className="muted-text">{bodyLoading ? 'Loading…' : 'Read-only preview'}</span>
                  </div>
                  {skillBody.trim().length === 0 && !bodyLoading ? (
                    <div className="muted-text" style={{ padding: 14 }}>SKILL.md not found or failed to load.</div>
                  ) : (
                    <textarea className="skill-body-editor mono" value={skillBody} readOnly />
                  )}
                </div>

                <div className="skill-side-grid">
                  <div>
                    <div className="section-label">Install in tools</div>
                    <div className="skill-install-grid">
                    {selected.rows.map((row) => {
                      const rowKey = `${row.backend}:${row.stage}`
                      return (
                        <div key={rowKey} className={`skill-install-card ${row.installed ? 'on' : ''}`}>
                          <span className={`skill-source-chip ${row.backend === 'codex' ? 'custom' : 'builtin'}`}>{row.backend[0].toUpperCase()}</span>
                          <div className="skill-install-titles">
                            <div>{row.backend} · {row.stage}</div>
                            <div className="muted-text">{row.installed ? 'Installed' : 'Not installed'}</div>
                          </div>
                          <button
                            className={`btn ${row.installed ? 'btn-primary' : ''}`}
                            disabled={row.installed || !row.builtInAvailable || installingKey === rowKey}
                            onClick={() => handleInstall(row.backend, row.skillId)}
                          >
                            {installingKey === rowKey ? 'Installing…' : row.installed ? 'Installed' : 'Install'}
                          </button>
                        </div>
                      )
                    })}
                    </div>
                  </div>
                </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}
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
