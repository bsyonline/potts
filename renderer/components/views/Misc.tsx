import React, { useState, useEffect, useMemo } from 'react'
import type { IssueUI, ProjectInfo, AgentRole, AgentRoleConfig } from '../../../electron/ipc/ipc-types'
import { AGENT_ROLES } from '../../../electron/ipc/ipc-types'
import { Icon, Pill, Avatar, Topbar } from '../ui'
import type { SimAgent, ActivityEvent } from '../../hooks/useSimulation'
import { useSettings, useAgents } from '../../hooks/useIpc'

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

// ── Agents Roster + Config ────────────────────────────────────────

// Visual metadata for each role key
const ROLE_META: Record<string, { label: string; avatar: string; color: string }> = {
  dev:      { label: 'Developer', avatar: 'D', color: 'oklch(62% 0.16 265)' },
  review_1: { label: 'Reviewer 1', avatar: 'R', color: 'oklch(64% 0.14 25)' },
  review_2: { label: 'Reviewer 2', avatar: 'R', color: 'oklch(60% 0.17 335)' },
  review_3: { label: 'Reviewer 3', avatar: 'R', color: 'oklch(56% 0.19 310)' },
  fixer:    { label: 'Fixer',      avatar: 'F', color: 'oklch(60% 0.16 45)' },
  verify:   { label: 'Verifier',   avatar: 'V', color: 'oklch(58% 0.14 155)' },
}

// Fixer maps to fixing_1 in TOML (fixing_2 and fixing_3 inherit from it)
const FIXER_TOML_ROLE: AgentRole = 'fixing_1'

type EditState = { role: 'default' | AgentRole; field: keyof AgentRoleConfig }

export const AgentsView = ({
  agents: simAgents,
  issues,
  projectId,
}: {
  agents: SimAgent[]
  issues: IssueUI[]
  projectId: string | null
}) => {
  const { agents, saving, update } = useAgents()
  const { settings } = useSettings(projectId)
  const [editing, setEditing] = useState<EditState | null>(null)
  const [draft, setDraft] = useState('')
  const [saved, setSaved] = useState(false)

  // Derive which review slots to show based on reviewLayers (default 1)
  const reviewLayers = settings?.reviewLayers ?? 1
  const visibleReviewRoles = useMemo(
    () => (['review_1', 'review_2', 'review_3'] as AgentRole[]).slice(0, reviewLayers),
    [reviewLayers],
  )

  // Final ordered list of "logical" cards
  // fixer = single card, maps to fixing_1 TOML role
  const visibleCards: Array<{ key: string; tomlRole: 'default' | AgentRole }> = [
    { key: 'dev',    tomlRole: 'dev' },
    ...visibleReviewRoles.map((r) => ({ key: r, tomlRole: r as AgentRole })),
    { key: 'fixer',  tomlRole: FIXER_TOML_ROLE },
    { key: 'verify', tomlRole: 'verify' },
  ]

  const startEdit = (role: 'default' | AgentRole, field: keyof AgentRoleConfig, current: string) => {
    setEditing({ role, field })
    setDraft(current)
  }

  const commitEdit = async () => {
    if (!editing) return
    const value = draft.trim() || undefined
    const result = await update(editing.role, editing.field, value)
    if (result?.ok) { setSaved(true); setTimeout(() => setSaved(false), 2000) }
    setEditing(null)
  }

  const cancelEdit = () => { setEditing(null); setDraft('') }

  const isEditingCell = (role: 'default' | AgentRole, field: keyof AgentRoleConfig) =>
    editing?.role === role && editing?.field === field

  const defaults = agents?.defaults ?? {}
  const roles    = agents?.roles    ?? {}

  return (
    <div className="view view-agents">
      <Topbar
        title="Agents"
        subtitle={`${visibleCards.length} roles · ${reviewLayers} reviewer${reviewLayers > 1 ? 's' : ''} · configure model and backend per role`}
        actions={saved && <Pill tone="success"><Icon name="check" size={11} /> Saved</Pill>}
      />
      <div className="settings-stack">

        {/* ── Default (inherited by all) ───────────────────── */}
        <section className="settings-block">
          <div className="settings-head">
            <h3>Default</h3>
            <p>Inherited by all roles unless overridden</p>
          </div>
          <div className="settings-body">
            <AgentFieldEditable
              label="Backend"
              value={defaults.backend ?? ''}
              placeholder="opencode · codex · custom"
              isEditing={isEditingCell('default', 'backend')}
              draft={draft} setDraft={setDraft}
              onEdit={() => startEdit('default', 'backend', defaults.backend ?? '')}
              onCommit={commitEdit} onCancel={cancelEdit} saving={saving}
            />
            <AgentFieldEditable
              label="Model"
              value={defaults.model ?? ''}
              placeholder="e.g. openai/gpt-4o"
              isEditing={isEditingCell('default', 'model')}
              draft={draft} setDraft={setDraft}
              onEdit={() => startEdit('default', 'model', defaults.model ?? '')}
              onCommit={commitEdit} onCancel={cancelEdit} saving={saving} mono
            />
            <AgentFieldEditable
              label="Command"
              value={defaults.command ?? ''}
              placeholder="Leave blank to use backend default"
              isEditing={isEditingCell('default', 'command')}
              draft={draft} setDraft={setDraft}
              onEdit={() => startEdit('default', 'command', defaults.command ?? '')}
              onCommit={commitEdit} onCancel={cancelEdit} saving={saving} mono
            />
          </div>
        </section>

        {/* ── Per-role cards ─────────────────────────────── */}
        <div className="agents-grid" style={{ paddingTop: 4 }}>
          {visibleCards.map(({ key, tomlRole }) => {
            const meta = ROLE_META[key] ?? { label: key, avatar: key[0].toUpperCase(), color: 'oklch(60% 0.1 250)' }
            const cfg  = roles[tomlRole as AgentRole] ?? {}
            const effectiveModel   = cfg.model   ?? defaults.model   ?? ''
            const effectiveBackend = cfg.backend  ?? defaults.backend ?? ''
            const busy = simAgents.find((a) => a.role?.toLowerCase().includes(key.split('_')[0]))?.busy ?? false

            // Fixer shows which TOML roles it applies to
            const fixerHint = key === 'fixer' ? 'fixing_1 · fixing_2 · fixing_3' : tomlRole

            return (
              <div key={key} className="agent-card" style={{ border: '1px solid var(--line-1)', padding: '16px', borderRadius: 10 }}>
                <div className="agent-card-head">
                  <div style={{
                    width: 38, height: 38, borderRadius: '50%',
                    background: meta.color,
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    color: 'white', fontWeight: 700, fontSize: 16, flexShrink: 0,
                  }}>
                    {meta.avatar}
                  </div>
                  <div className="agent-card-titles">
                    <div className="agent-card-name">{meta.label}</div>
                    <div className="agent-card-role" style={{ fontFamily: 'var(--font-mono)', fontSize: 10.5, opacity: 0.55 }}>{fixerHint}</div>
                  </div>
                  <div className={`agent-status ${busy ? 'busy' : 'idle'}`}>
                    <span className="agent-status-dot" />
                    {busy ? 'Working' : 'Idle'}
                  </div>
                </div>

                <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <AgentInlineField
                    label="Model"
                    value={cfg.model ?? ''}
                    placeholder={effectiveModel ? `${effectiveModel} (inherited)` : 'same as default'}
                    isEditing={isEditingCell(tomlRole as AgentRole, 'model')}
                    draft={draft} setDraft={setDraft}
                    onEdit={() => startEdit(tomlRole as AgentRole, 'model', cfg.model ?? '')}
                    onCommit={commitEdit} onCancel={cancelEdit} saving={saving}
                  />
                  <AgentInlineField
                    label="Backend"
                    value={cfg.backend ?? ''}
                    placeholder={effectiveBackend ? `${effectiveBackend} (inherited)` : 'same as default'}
                    isEditing={isEditingCell(tomlRole as AgentRole, 'backend')}
                    draft={draft} setDraft={setDraft}
                    onEdit={() => startEdit(tomlRole as AgentRole, 'backend', cfg.backend ?? '')}
                    onCommit={commitEdit} onCancel={cancelEdit} saving={saving}
                  />
                  <AgentInlineField
                    label="Command"
                    value={cfg.command ?? ''}
                    placeholder="override command (optional)"
                    isEditing={isEditingCell(tomlRole as AgentRole, 'command')}
                    draft={draft} setDraft={setDraft}
                    onEdit={() => startEdit(tomlRole as AgentRole, 'command', cfg.command ?? '')}
                    onCommit={commitEdit} onCancel={cancelEdit} saving={saving} mono
                  />
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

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
  const [saved, setSaved] = useState(false)

  const handleUpdate = async (patch: Parameters<typeof update>[0]) => {
    const res = await update(patch)
    if (res.ok) { setSaved(true); setTimeout(() => setSaved(false), 2000) }
  }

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
