import React, { useState } from 'react'
import type { IssueUI, ProjectInfo } from '../../../electron/ipc/ipc-types'
import { Icon, Pill, Avatar, StatusBadge, Topbar, Empty, labelTone } from '../ui'
import type { SimAgent } from '../../hooks/useSimulation'

export const IssuesView = ({ project, issues, agents, selectedIssue, setSelectedIssue, onOpenReview, syncError, syncing, onSync }: {
  project: ProjectInfo
  issues: IssueUI[]
  agents: SimAgent[]
  selectedIssue: number | null
  setSelectedIssue: (n: number | null) => void
  onOpenReview: (issue: IssueUI) => void
  syncError?: string | null
  syncing?: boolean
  onSync?: () => void
}) => {
  const [filter, setFilter] = useState('all')
  const [query, setQuery] = useState('')

  const filtered = issues.filter((i) => {
    const status = i.status === 'in-review' ? 'review' : i.status
    if (filter === 'open' && status === 'merged') return false
    if (filter === 'merged' && status !== 'merged') return false
    if (filter === 'active' && (status === 'queued' || status === 'merged')) return false
    if (query && !`${i.number} ${i.title}`.toLowerCase().includes(query.toLowerCase())) return false
    return true
  })

  const selected = selectedIssue ? issues.find((i) => i.number === selectedIssue) : filtered[0]

  return (
    <div className="view view-issues">
      <Topbar
        title="Issues"
        subtitle={`${filtered.length} of ${issues.length}`}
        actions={
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {onSync && (
              <button className="btn btn-ghost btn-sm" onClick={onSync} disabled={syncing} title="Sync from GitHub">
                <Icon name={syncing ? 'loader' : 'refresh'} size={13} />
                {syncing ? 'Syncing…' : 'Sync'}
              </button>
            )}
            <div className="search-input">
              <Icon name="search" size={13} />
              <input placeholder="Search issues" value={query} onChange={(e) => setQuery(e.target.value)} />
            </div>
          </div>
        }
      />
      {syncError && (
        <div className="sync-error-banner">
          <Icon name="warning" size={13} />
          <span>GitHub sync failed: {syncError}</span>
          {onSync && <button className="btn btn-ghost btn-xs" onClick={onSync}>Retry</button>}
        </div>
      )}
      <div className="issues-layout">
        <div className="issues-list">
          <div className="filter-tabs">
            {['all', 'open', 'active', 'merged'].map((f) => (
              <button key={f} className={`filter-tab ${filter === f ? 'active' : ''}`} onClick={() => setFilter(f)}>
                {f.charAt(0).toUpperCase() + f.slice(1)}
              </button>
            ))}
          </div>
          {filtered.map((i) => {
            const dev = agents.find((a) => a.id === i.assignee)
            const isSel = selected?.number === i.number
            return (
              <div key={i.number} className={`issue-row ${isSel ? 'active' : ''}`} onClick={() => setSelectedIssue(i.number)}>
                <div className="issue-row-num">#{i.number}</div>
                <div className="issue-row-main">
                  <div className="issue-row-title">{i.title}</div>
                  <div className="issue-row-meta">
                    <StatusBadge status={i.status} />
                    {i.labels.slice(0, 2).map((l) => <Pill key={l} tone={labelTone(l)}>{l}</Pill>)}
                    <span className="muted-text">opened {i.createdAt} by {i.author}</span>
                  </div>
                </div>
                <div className="issue-row-actors">
                  {dev && <Avatar agent={dev} size={20} />}
                </div>
              </div>
            )
          })}
          {filtered.length === 0 && <Empty title="No issues" body="No issues match the current filter" />}
        </div>
        <div className="issues-detail">
          {selected
            ? <IssueDetail issue={selected} agents={agents} onOpenReview={onOpenReview} project={project} onSync={onSync ?? (() => {})} />
            : <Empty title="No issue selected" body="Pick one from the list" />}
        </div>
      </div>
    </div>
  )
}

const IssueDetail = ({ issue, agents, onOpenReview, project, onSync }: {
  issue: IssueUI
  agents: SimAgent[]
  onOpenReview: (issue: IssueUI) => void
  project: ProjectInfo
  onSync: () => void
}) => {
  const dev = agents.find((a) => a.id === issue.assignee)
  const rev = agents.find((a) => a.id === (issue.reviewer ?? undefined))
  return (
    <div className="issue-detail">
      <div className="issue-detail-head">
        <div>
          <div className="issue-detail-num">{issue.author} · #{issue.number}</div>
          <h2>{issue.title}</h2>
          <div className="issue-detail-meta">
            <StatusBadge status={issue.status} />
            {issue.labels.map((l) => <Pill key={l} tone={labelTone(l)}>{l}</Pill>)}
            {issue.pipelineStage && issue.pipelineStage !== 'todo' && (
              <Pill tone="neutral"><Icon name="pipeline" size={11} /> {issue.pipelineStage}</Pill>
            )}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexShrink: 0 }}>
          {issue.pr && (
            <button className="btn btn-primary" onClick={() => onOpenReview(issue)}>
              <Icon name="pr" size={13} /> PR #{issue.pr}
            </button>
          )}
          {issue.htmlUrl && (
            <a className="btn" href={issue.htmlUrl} target="_blank" rel="noreferrer">
              <Icon name="eye" size={13} /> GitHub
            </a>
          )}
        </div>
      </div>
      <div className="issue-detail-body">
        <div className="issue-section">
          <div className="section-label">Description</div>
          <p>{issue.body || <span className="muted-text">No description provided.</span>}</p>
        </div>
        <div className="issue-section">
          <div className="section-label">Assignment</div>
          <div className="assignment-row">
            <div className="assignment-cell">
              <div className="assignment-role">Dev agent</div>
              {dev
                ? <div className="assignment-agent"><Avatar agent={dev} size={28} /><div><div className="agent-name">{dev.short || dev.name}</div><div className="agent-meta">{dev.model}</div></div></div>
                : <div className="assignment-empty">— unassigned</div>}
            </div>
            <div className="assignment-cell">
              <div className="assignment-role">Review agent</div>
              {rev
                ? <div className="assignment-agent"><Avatar agent={rev} size={28} /><div><div className="agent-name">{rev.short || rev.name}</div><div className="agent-meta">{rev.model}</div></div></div>
                : <div className="assignment-empty">— pending</div>}
            </div>
            {issue.pr && (
              <div className="assignment-cell">
                <div className="assignment-role">Pull request</div>
                <div className="assignment-agent">
                  <div className="pr-glyph"><Icon name="pr" size={14} /></div>
                  <div>
                    <div className="agent-name">PR #{issue.pr}</div>
                    <div className="agent-meta">{issue.branch} · +{issue.additions}/{issue.deletions}</div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
        {issue.attempt > 0 && (
          <div className="issue-section">
            <div className="section-label">Pipeline run</div>
            <div style={{ fontSize: 12.5, color: 'var(--text-2)' }}>
              Stage <code>{issue.pipelineStage}</code> · attempt #{issue.attempt}
            </div>
          </div>
        )}
        <div className="issue-section">
          <div className="section-label">Issue conversation</div>
          <div className="comment">
            <Avatar agent={{ avatar: issue.author?.[0]?.toUpperCase() ?? '?', color: 'oklch(70% 0.04 250)' }} size={24} />
            <div className="comment-body">
              <div className="comment-head"><strong>{issue.author}</strong> <span className="muted-text">opened this · {issue.createdAt}</span></div>
              <div className="comment-text">{issue.body}</div>
            </div>
          </div>
          {issue.branch && (
            <div className="comment">
              <Avatar agent={{ avatar: '⚡', color: 'var(--accent)' }} size={24} />
              <div className="comment-body">
                <div className="comment-head"><strong>Potts</strong> <span className="muted-text">started working</span></div>
                <div className="comment-text muted-text">Working on branch <code>{issue.branch}</code>.</div>
              </div>
            </div>
          )}
        </div>
        {!project.running && typeof window !== 'undefined' && window.potts && (
          <AgentTriggerPanel
            issue={issue}
            projectId={project.id}
            onSync={onSync}
          />
        )}
      </div>
    </div>
  )
}

function stageToTriggerLabel(pipelineStage: string): { stageLabel: string; buttonLabel: string } | null {
  if (!pipelineStage || pipelineStage === 'done' || pipelineStage === 'blocked') return null
  if (pipelineStage === 'todo' || pipelineStage === 'in_dev') {
    return { stageLabel: 'Dev stage', buttonLabel: 'Run Dev Agent' }
  }
  if (pipelineStage.startsWith('review_') || pipelineStage === 'verifying') {
    return { stageLabel: 'Review stage', buttonLabel: 'Run Review Agent' }
  }
  if (pipelineStage.startsWith('fixing_')) {
    return { stageLabel: 'Fix stage', buttonLabel: 'Run Fix Agent' }
  }
  if (pipelineStage.startsWith('self_fixing_')) {
    return { stageLabel: 'Self-fix stage', buttonLabel: 'Run Review Agent' }
  }
  return null
}

const AgentTriggerPanel = ({ issue, projectId, onSync }: {
  issue: IssueUI
  projectId: string
  onSync: () => void
}) => {
  const [running, setRunning] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  const trigger = stageToTriggerLabel(issue.pipelineStage)
  if (!trigger) return null

  const handleTrigger = async () => {
    if (running) return
    setRunning(true)
    setError(null)
    try {
      await window.potts.triggerManualStep(projectId, issue.number)
    } catch (e) {
      setError(String(e))
    } finally {
      setRunning(false)
      onSync()
    }
  }

  return (
    <div className="issue-section issue-trigger-panel">
      <div className="section-label">{trigger.stageLabel}</div>
      {error && (
        <div className="trigger-error">
          <Icon name="warning" size={13} /> {error}
        </div>
      )}
      <button
        className="btn btn-primary"
        onClick={handleTrigger}
        disabled={running}
        style={{ marginTop: 8 }}
      >
        <Icon name={running ? 'refresh' : 'play'} size={13} />
        {running ? 'Running…' : trigger.buttonLabel}
      </button>
    </div>
  )
}
