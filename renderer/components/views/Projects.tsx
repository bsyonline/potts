import React, { useState } from 'react'
import type { ProjectInfo, IssueUI } from '../../../electron/ipc/ipc-types'
import type { AddProjectInput } from '../../../electron/ipc/ipc-types'
import { Icon, Pill, Topbar } from '../ui'
import { useAddProject, useDeleteProject } from '../../hooks/useIpc'

// ── Add Project modal ──────────────────────────────────────────────

const EMPTY_FORM: AddProjectInput = { owner: '', repo: '', workspace: '', name: '', baseBranch: 'main', backend: '', model: '' }

function AddProjectModal({ onClose, onSuccess }: { onClose: () => void; onSuccess: (projectId: string) => void }) {
  const [form, setForm] = useState<AddProjectInput>(EMPTY_FORM)
  const [err, setErr] = useState<string | null>(null)
  const { addProject, loading } = useAddProject()

  const set = (k: keyof AddProjectInput, v: string) => setForm((f) => ({ ...f, [k]: v }))
  const valid = form.owner.trim() && form.repo.trim() && form.workspace.trim()

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setErr(null)
    const input: AddProjectInput = {
      owner:      form.owner.trim(),
      repo:       form.repo.trim(),
      workspace:  form.workspace.trim(),
      name:       form.name?.trim() || undefined,
      baseBranch: form.baseBranch?.trim() || 'main',
      backend:    form.backend?.trim() || undefined,
      model:      form.model?.trim() || undefined,
    }
    const result = await addProject(input)
    if (result.ok) {
      onSuccess(result.projectId ?? `${input.owner}-${input.repo}`)
      onClose()
    } else {
      setErr(result.error ?? 'Unknown error')
    }
  }

  return (
    <div className="modal-overlay" onClick={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="modal-dialog">
        <div className="modal-header">
          <span className="modal-title">Add Project</span>
          <button className="modal-close icon-btn" onClick={onClose}><Icon name="x" size={14} /></button>
        </div>
        <form onSubmit={handleSubmit} className="modal-form">
          <div className="modal-fields">
            <label>
              <span>GitHub Owner <span className="required">*</span></span>
              <input value={form.owner} onChange={(e) => set('owner', e.target.value)} placeholder="octocat" required />
            </label>
            <label>
              <span>Repository <span className="required">*</span></span>
              <input value={form.repo} onChange={(e) => set('repo', e.target.value)} placeholder="my-repo" required />
            </label>
            <label>
              <span>Workspace path <span className="required">*</span></span>
              <input value={form.workspace} onChange={(e) => set('workspace', e.target.value)} placeholder="/Users/you/workspace/my-repo" required />
            </label>
            <label>
              <span>Display name</span>
              <input value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="My Repo (optional)" />
            </label>
            <label>
              <span>Base branch</span>
              <input value={form.baseBranch} onChange={(e) => set('baseBranch', e.target.value)} placeholder="main" />
            </label>
            <label>
              <span>Backend</span>
              <input value={form.backend} onChange={(e) => set('backend', e.target.value)} placeholder="opencode or codex (optional)" />
            </label>
            <label>
              <span>Model</span>
              <input value={form.model} onChange={(e) => set('model', e.target.value)} placeholder="anthropic/claude-sonnet-4-5 (optional)" />
            </label>
          </div>
          {err && <div className="modal-error"><Icon name="warning" size={13} /> {err}</div>}
          <div className="modal-actions">
            <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={!valid || loading}>
              {loading ? 'Adding…' : 'Add Project'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

// ── Projects grid ─────────────────────────────────────────────────

export const ProjectsView = ({ projects, activeProjectId, onSelectProject, issuesByProject, onProjectAdded, onProjectDeleted, onSyncProject }: {
  projects: ProjectInfo[]
  activeProjectId: string
  onSelectProject: (id: string) => void
  issuesByProject: Record<string, IssueUI[]>
  onProjectAdded?: (projectId: string) => void
  onProjectDeleted?: () => void
  onSyncProject?: (projectId: string) => Promise<void>
}) => {
  const [showAdd, setShowAdd] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)
  const [syncing, setSyncing] = useState<string | null>(null)
  const { deleteProject, loading: deleting } = useDeleteProject()

  const handleSync = async (e: React.MouseEvent, projectId: string) => {
    e.stopPropagation()
    if (!onSyncProject || syncing) return
    setSyncing(projectId)
    await onSyncProject(projectId)
    setSyncing(null)
  }

  const handleDelete = async (projectId: string) => {
    const result = await deleteProject(projectId)
    if (result.ok) {
      setConfirmDelete(null)
      onProjectDeleted?.()
    }
  }

  return (
    <div className="view view-projects">
      <Topbar
        title="Projects"
        subtitle={`${projects.length} repo${projects.length !== 1 ? 's' : ''} under Potts control`}
        actions={
          <button className="btn btn-primary btn-sm" onClick={() => setShowAdd(true)}>
            <Icon name="plus" size={13} /> Add Project
          </button>
        }
      />
      {showAdd && (
        <AddProjectModal
          onClose={() => setShowAdd(false)}
          onSuccess={(projectId) => { onProjectAdded?.(projectId) }}
        />
      )}
      <div className="projects-grid">
        {projects.map((p) => {
          const issues = issuesByProject[p.id] ?? []
          const inFlight = issues.filter((i) => !['queued', 'merged'].includes(i.status === 'in-review' ? 'review' : i.status)).length
          const queued = issues.filter((i) => i.status === 'queued').length
          const merged = issues.filter((i) => i.status === 'merged').length
          const isConfirming = confirmDelete === p.id
          return (
            <div
              key={p.id}
              className={`project-card ${p.id === activeProjectId ? 'active' : ''}`}
              onClick={() => !isConfirming && onSelectProject(p.id)}
            >
              <div className="project-card-head">
                <div className="project-card-emblem" style={{ background: p.color }}>{p.glyph}</div>
                <div className="project-card-titles">
                  <div className="project-card-name">{p.name}</div>
                  <div className="project-card-org">{p.repo}</div>
                </div>
                <Pill tone={p.ciStatus === 'failing' ? 'danger' : p.ciStatus === 'unknown' ? 'neutral' : 'success'}>
                  <Icon name={p.ciStatus === 'failing' ? 'x' : p.ciStatus === 'unknown' ? 'clock' : 'check'} size={11} /> CI {p.ciStatus}
                </Pill>
              </div>
              {p.description && <p className="project-card-desc">{p.description}</p>}
              <div className="project-card-tags">
                <Pill tone="neutral">{p.language}</Pill>
                <Pill tone="neutral"><Icon name="branch" size={11} /> {p.defaultBranch}</Pill>
                <Pill tone={p.running ? 'accent' : 'neutral'}><Icon name={p.running ? 'play' : 'pause'} size={11} /> {p.running ? 'Running' : 'Paused'}</Pill>
              </div>
              <div className="project-card-stats">
                <div><span className="stat-num">{inFlight}</span><span className="stat-key">In flight</span></div>
                <div><span className="stat-num">{queued}</span><span className="stat-key">Queued</span></div>
                <div><span className="stat-num">{merged}</span><span className="stat-key">Merged</span></div>
                <div><span className="stat-num">{p.metrics.avgCycleHours}h</span><span className="stat-key">Avg cycle</span></div>
              </div>
              <div className="project-card-foot">
                {isConfirming ? (
                  <div className="delete-confirm" onClick={(e) => e.stopPropagation()}>
                    <span className="muted-text">Remove from Potts?</span>
                    <button className="btn btn-danger btn-xs" disabled={deleting} onClick={() => handleDelete(p.id)}>
                      {deleting ? 'Removing…' : 'Remove'}
                    </button>
                    <button className="btn btn-ghost btn-xs" onClick={() => setConfirmDelete(null)}>Cancel</button>
                  </div>
                ) : (
                  <>
                    {p.id === activeProjectId
                      ? <Pill tone="accent"><Icon name="dot" size={10} /> Active</Pill>
                      : <span className="muted-text">Click to open →</span>}
                    <div className="project-card-actions">
                      {onSyncProject && (
                        <button
                          className="btn btn-ghost btn-xs"
                          title="Sync from GitHub"
                          disabled={syncing === p.id}
                          onClick={(e) => handleSync(e, p.id)}
                        >
                          <Icon name={syncing === p.id ? 'loader' : 'refresh'} size={12} />
                        </button>
                      )}
                      <button
                        className="btn btn-ghost btn-xs project-card-delete"
                        title="Remove project"
                        onClick={(e) => { e.stopPropagation(); setConfirmDelete(p.id) }}
                      >
                        <Icon name="x" size={12} />
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
