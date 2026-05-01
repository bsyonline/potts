import React, { useState, useCallback, useRef, useEffect, useMemo } from 'react'
import type { IssueUI, ProjectInfo, AgentDefinitionUI, PipelineStageConfigUI } from '../../../electron/ipc/ipc-types'
import { Icon, Pill, Avatar, StatusBadge, Topbar, Empty, labelTone } from '../ui'
import type { SimAgent } from '../../hooks/useSimulation'
import { useAgentStore, usePipelineConfig, useIssueAgentOverrides, useAgentLog, isElectron } from '../../hooks/useIpc'
export const IssuesView = ({ project, issues, agents, selectedIssue, setSelectedIssue, onOpenReview, syncError, syncing, onSync, onIssueCreated, onIssueDeleted }: {
  project: ProjectInfo
  issues: IssueUI[]
  agents: SimAgent[]
  selectedIssue: number | null
  setSelectedIssue: (n: number | null) => void
  onOpenReview: (issue: IssueUI) => void
  syncError?: string | null
  syncing?: boolean
  onSync?: () => void
  onIssueCreated?: (issue: IssueUI) => void
  onIssueDeleted?: (issueNumber: number) => void
}) => {
  const [filter, setFilter] = useState('all')
  const [query, setQuery] = useState('')
  const [showNewIssue, setShowNewIssue] = useState(false)

  const filtered = issues.filter((i) => {
    const status = i.status === 'in-review' ? 'review' : i.status
    if (filter === 'open' && status === 'merged') return false
    if (filter === 'merged' && status !== 'merged') return false
    if (filter === 'active' && (status === 'queued' || status === 'merged')) return false
    if (query && !`${i.number} ${i.title}`.toLowerCase().includes(query.toLowerCase())) return false
    return true
  }).sort((a, b) => a.number - b.number)

  const selected = selectedIssue ? issues.find((i) => i.number === selectedIssue) : filtered[0]

  return (
    <div className="view view-issues">
      <Topbar
        title="Issues"
        subtitle={`${filtered.length} of ${issues.length}`}
        actions={
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div className="search-input">
              <Icon name="search" size={13} />
              <input placeholder="Search issues" value={query} onChange={(e) => setQuery(e.target.value)} />
            </div>
            {onSync && (
              <button className="btn btn-ghost btn-sm" onClick={onSync} disabled={syncing} title="Sync from GitHub">
                <Icon name={syncing ? 'loader' : 'refresh'} size={13} />
                {syncing ? 'Syncing…' : 'Sync'}
              </button>
            )}
            <button className="btn btn-primary btn-sm" onClick={() => setShowNewIssue(true)}>
              <Icon name="plus" size={13} /> New Issue
            </button>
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
            ? <IssueDetail issue={selected} agents={agents} onOpenReview={onOpenReview} project={project} onDeleted={onIssueDeleted} />
            : <Empty title="No issue selected" body="Pick one from the list" />}
        </div>
      </div>
      {showNewIssue && (
        <NewIssueModal
          project={project}
          onClose={() => setShowNewIssue(false)}
          onCreated={(issue) => {
            setShowNewIssue(false)
            if (issue) onIssueCreated?.(issue)
          }}
        />
      )}
    </div>
  )
}

const NewIssueModal = ({ project, onClose, onCreated }: {
  project: ProjectInfo
  onClose: () => void
  onCreated: (issue?: IssueUI) => void
}) => {
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [labels, setLabels] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const hasGitHub = !!project.repo

  const handleSubmit = useCallback(async () => {
    if (!title.trim()) return
    setSubmitting(true)
    setError(null)
    try {
      if (isElectron && hasGitHub) {
        const labelList = labels.split(',').map((l) => l.trim()).filter(Boolean)
        const result = await window.potts.createIssue(project.id, {
          title: title.trim(),
          body: body.trim(),
          labels: labelList,
        })
        if (!result.ok) throw new Error(result.error ?? 'Unknown error')
        onCreated(result.issue)
      } else {
        onCreated()
      }
    } catch (e) {
      setError(String(e))
      setSubmitting(false)
    }
  }, [title, body, labels, project.id, hasGitHub, onCreated])

  // Close on Escape
  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [onClose])

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" style={{ width: 480 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>New Issue {hasGitHub ? `· ${project.repo}` : ''}</h3>
          <button className="modal-close" onClick={onClose}><Icon name="x" size={13} /></button>
        </div>
        <div className="modal-body">
          <div className="modal-row">
            <label>Title *</label>
            <input
              autoFocus
              placeholder="Short, descriptive title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) handleSubmit() }}
            />
          </div>
          <div className="modal-row">
            <label>Description</label>
            <textarea
              rows={5}
              placeholder="Describe the issue…"
              value={body}
              onChange={(e) => setBody(e.target.value)}
            />
          </div>
          <div className="modal-row">
            <label>Labels <span className="muted-text">(comma-separated)</span></label>
            <input
              placeholder="bug, enhancement, …"
              value={labels}
              onChange={(e) => setLabels(e.target.value)}
            />
          </div>
          {!hasGitHub && (
            <div className="sync-error-banner" style={{ marginTop: 0 }}>
              <Icon name="warning" size={13} />
              <span>No GitHub repo configured — issue will not be pushed.</span>
            </div>
          )}
          {error && (
            <div className="sync-error-banner" style={{ marginTop: 0 }}>
              <Icon name="warning" size={13} />
              <span>{error}</span>
            </div>
          )}
        </div>
        <div className="modal-foot">
          <button className="btn" onClick={onClose}>Cancel</button>
          <button
            className="btn btn-primary"
            onClick={handleSubmit}
            disabled={submitting || !title.trim()}
          >
            {submitting ? 'Creating…' : 'Create'}
          </button>
        </div>
      </div>
    </div>
  )
}

const AgentAssignSelect = ({ agent, candidates, onSelect }: {
  agent: AgentDefinitionUI | undefined
  candidates: AgentDefinitionUI[]
  onSelect: (id: number | null) => void
}) => {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])

  if (!isElectron) {
    return agent
      ? <div className="assignment-agent"><div className="agent-name">{agent.name}</div><div className="agent-meta">{agent.role}</div></div>
      : <div className="assignment-empty">— unassigned</div>
  }

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button
        className="assignment-agent-btn"
        onClick={() => setOpen(o => !o)}
        title="Change agent for this issue"
      >
        {agent
          ? <><span className="agent-name">{agent.name}</span><Icon name="chevronDown" size={11} /></>
          : <><span className="assignment-empty-inline">— unassigned</span><Icon name="chevronDown" size={11} /></>}
      </button>
      {open && (
        <div className="assignment-dropdown">
          <div
            className="assignment-dropdown-item"
            onClick={() => { onSelect(null); setOpen(false) }}
          >
            — use pipeline default
          </div>
          {candidates.map(a => (
            <div
              key={a.id}
              className={`assignment-dropdown-item${agent?.id === a.id ? ' active' : ''}`}
              onClick={() => { onSelect(a.id); setOpen(false) }}
            >
              {a.name}
              <span className="assignment-dropdown-meta">{a.role}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

const IssueDetail = ({ issue, agents, onOpenReview, project, onDeleted }: {
  issue: IssueUI
  agents: SimAgent[]
  onOpenReview: (issue: IssueUI) => void
  project: ProjectInfo
  onDeleted?: (issueNumber: number) => void
}) => {
  const { agents: customAgents } = useAgentStore(project.id)
  const { config: pipelineConfig } = usePipelineConfig(project.id)
  const { overrides: persistedOverrides, reload: reloadOverrides } = useIssueAgentOverrides(project.id, issue.number)
  const { lines: logLines, running: agentRunning } = useAgentLog(project.id, issue.number)
  const logEndRef = useRef<HTMLDivElement>(null)
  const [stageOverrides, setStageOverrides] = useState<Record<string, number | null>>({})
  const [triggerRunning, setTriggerRunning] = useState(false)
  const [manualRunActive, setManualRunActive] = useState(false)
  const [stopping, setStopping] = useState(false)
  const [triggerError, setTriggerError] = useState<string | null>(null)
  const [devManualSkillPath, setDevManualSkillPath] = useState('')
  const [reviewManualSkillPath, setReviewManualSkillPath] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)

  useEffect(() => {
    setStageOverrides({})
    setTriggerRunning(false)
    setManualRunActive(false)
    setStopping(false)
    setTriggerError(null)
    setDevManualSkillPath('')
    setReviewManualSkillPath('')
  }, [issue.number])

  useEffect(() => {
    logEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [logLines])

  const persistedOverrideMap = useMemo(() => {
    const map: Record<string, number> = {}
    for (const override of persistedOverrides) map[override.stage] = override.agentId
    return map
  }, [persistedOverrides])

  const getConfiguredAgentForStage = useCallback((stage: string): AgentDefinitionUI | undefined => {
    const overrideId = stageOverrides[stage] !== undefined ? stageOverrides[stage] : persistedOverrideMap[stage]
    if (overrideId != null) return customAgents.find((a: AgentDefinitionUI) => a.id === overrideId)

    const cfg = pipelineConfig.find((c: PipelineStageConfigUI) => c.stage === stage)
    if (cfg?.agentId != null) return customAgents.find((a: AgentDefinitionUI) => a.id === cfg.agentId)
    return undefined
  }, [customAgents, persistedOverrideMap, pipelineConfig, stageOverrides])

  const setStageAgent = useCallback(async (stage: string, agentId: number | null) => {
    setStageOverrides(prev => ({ ...prev, [stage]: agentId }))
    if (!isElectron) return
    if (agentId != null) {
      await window.potts.setIssueAgent(project.id, issue.number, stage, agentId)
    } else {
      await window.potts.deleteIssueAgent(project.id, issue.number, stage)
    }
    await reloadOverrides()
  }, [project.id, issue.number, reloadOverrides])

  const handleTrigger = useCallback(async () => {
    if (triggerRunning || manualRunActive || stopping) return
    setTriggerRunning(true)
    setManualRunActive(true)
    setTriggerError(null)
    try {
      const skillPath = isDevStage
        ? (devManualSkillPath || undefined)
        : isReviewStage
          ? (reviewManualSkillPath || undefined)
          : undefined
      await window.potts.triggerManualStep(project.id, issue.number, skillPath ? { skillPath } : undefined)
    } catch (e) {
      const message = String(e)
      if (!message.toLowerCase().includes('aborted by user')) {
        setTriggerError(message)
      }
    } finally {
      setTriggerRunning(false)
      setManualRunActive(false)
    }
  }, [
    triggerRunning,
    manualRunActive,
    stopping,
    project.id,
    issue.number,
    isDevStage,
    isReviewStage,
    devManualSkillPath,
    reviewManualSkillPath,
  ])

  const handleStop = useCallback(async () => {
    if (stopping) return
    setStopping(true)
    setTriggerError(null)
    setTriggerRunning(false)
    setManualRunActive(false)
    try {
      const result = await window.potts.abortAgent(project.id, issue.number)
      if (!result.ok) throw new Error('Failed to abort running agent')
    } catch (e) {
      setTriggerError(String(e))
    } finally {
      setStopping(false)
    }
  }, [stopping, project.id, issue.number])

  const handleDelete = useCallback(async () => {
    if (!isElectron) return
    setDeleting(true)
    try {
      const result = await window.potts.closeIssue(project.id, issue.nodeId)
      if (!result.ok) throw new Error(result.error)
      onDeleted?.(issue.number)
    } catch (e) {
      setTriggerError(String(e))
      setDeleting(false)
      setConfirmDelete(false)
    }
  }, [project.id, issue.number, onDeleted])

  const devAgent = getConfiguredAgentForStage('dev')
  const reviewAgent = getConfiguredAgentForStage('review')
  const devCandidates = customAgents.filter((a: AgentDefinitionUI) => a.role === 'developer')
  const reviewCandidates = customAgents.filter((a: AgentDefinitionUI) => a.role === 'reviewer')

  const isDevStage = ['todo', 'dev', 'in_dev'].includes(issue.pipelineStage)
  const isReviewStage = issue.pipelineStage === 'review' || issue.pipelineStage?.startsWith('review')
  const issueRunning = manualRunActive || triggerRunning || agentRunning || stopping
  const showAgentOutput = !!stageToTriggerLabel(issue.pipelineStage) || issueRunning || logLines.length > 0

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
          {isElectron && (
            confirmDelete
              ? <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                  <span style={{ fontSize: 12, color: 'var(--text-3)' }}>Delete issue?</span>
                  <button className="btn btn-danger btn-sm" onClick={handleDelete} disabled={deleting}>
                    {deleting ? 'Closing…' : 'Confirm'}
                  </button>
                  <button className="btn btn-ghost btn-sm" onClick={() => setConfirmDelete(false)}>Cancel</button>
                </div>
              : <button className="btn btn-ghost btn-sm" onClick={() => setConfirmDelete(true)} title="Close this issue on GitHub">
                  <Icon name="trash" size={13} />
                </button>
          )}
        </div>
      </div>
      <div className="issue-detail-body">
        <div className="issue-section">
          <div className="section-label">Description</div>
          <IssueMarkdown content={issue.body} emptyText="No description provided." />
        </div>
        <div className="issue-section">
          <div className="section-label">Assignment</div>
          <div className="assignment-row">
            <div className="assignment-cell">
              <div className="assignment-role">Dev agent</div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                <AgentAssignSelect
                  agent={devAgent}
                  candidates={devCandidates}
                  onSelect={(id) => setStageAgent('dev', id)}
                />
                {isElectron && isDevStage && (
                  <select
                    value={devManualSkillPath}
                    onChange={(e) => setDevManualSkillPath(e.target.value)}
                    style={{
                      fontSize: 11,
                      background: 'var(--surface-2)',
                      color: 'var(--text-1)',
                      border: '1px solid var(--line-2)',
                      borderRadius: 4,
                      padding: '2px 4px',
                      maxWidth: 190,
                    }}
                    title="Optional one-run skill override"
                  >
                    <option value="">auto-select skill</option>
                    {(devAgent?.skills ?? []).map((skill) => (
                      <option key={`dev-${skill}`} value={skill}>{skill}</option>
                    ))}
                  </select>
                )}
                {isElectron && isDevStage && (
                  <button
                    className="btn btn-ghost btn-icon"
                    onClick={issueRunning ? handleStop : handleTrigger}
                    disabled={stopping}
                    title={triggerError ?? (issueRunning ? 'Stop' : 'Run Dev Agent')}
                  >
                    <Icon name={issueRunning ? 'square' : 'play'} size={12} />
                  </button>
                )}
              </div>
            </div>
            <div className="assignment-cell">
              <div className="assignment-role">Review agent</div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                <AgentAssignSelect
                  agent={reviewAgent}
                  candidates={reviewCandidates}
                  onSelect={(id) => setStageAgent('review', id)}
                />
                {isElectron && isReviewStage && (
                  <select
                    value={reviewManualSkillPath}
                    onChange={(e) => setReviewManualSkillPath(e.target.value)}
                    style={{
                      fontSize: 11,
                      background: 'var(--surface-2)',
                      color: 'var(--text-1)',
                      border: '1px solid var(--line-2)',
                      borderRadius: 4,
                      padding: '2px 4px',
                      maxWidth: 190,
                    }}
                    title="Optional one-run skill override"
                  >
                    <option value="">auto-select skill</option>
                    {(reviewAgent?.skills ?? []).map((skill) => (
                      <option key={`review-${skill}`} value={skill}>{skill}</option>
                    ))}
                  </select>
                )}
                {isElectron && isReviewStage && (
                  <button
                    className="btn btn-ghost btn-icon"
                    onClick={issueRunning ? handleStop : handleTrigger}
                    disabled={stopping}
                    title={triggerError ?? (issueRunning ? 'Stop' : 'Run Review Agent')}
                  >
                    <Icon name={issueRunning ? 'square' : 'play'} size={12} />
                  </button>
                )}
              </div>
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
        {showAgentOutput && (
          <div className="issue-section">
            <div className="section-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              Agent output
              {agentRunning && <span style={{ width: 7, height: 7, borderRadius: '50%', background: 'var(--accent)', display: 'inline-block', animation: 'pulse 1.2s infinite' }} />}
            </div>
            <div style={{
              fontFamily: 'monospace',
              fontSize: 11.5,
              lineHeight: 1.55,
              background: 'var(--surface-2, #1a1a1a)',
              color: 'var(--text-code, #d4d4d4)',
              borderRadius: 6,
              padding: '10px 12px',
              maxHeight: 320,
              overflowY: 'auto',
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-all',
            }}>
              {logLines.length === 0
                ? <span style={{ color: 'var(--text-3, #555)' }}>Waiting for agent output…</span>
                : logLines.map((line, i) => <div key={i}>{line || ' '}</div>)
              }
              <div ref={logEndRef} />
            </div>
          </div>
        )}
        <div className="issue-section">
          <div className="section-label">Issue conversation</div>
          <div className="comment">
            <Avatar agent={{ avatar: issue.author?.[0]?.toUpperCase() ?? '?', color: 'oklch(70% 0.04 250)' }} size={24} />
            <div className="comment-body">
              <div className="comment-head"><strong>{issue.author}</strong> <span className="muted-text">opened this · {issue.createdAt}</span></div>
              <div className="comment-text">
                <IssueMarkdown content={issue.body} emptyText="No description provided." />
              </div>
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
      </div>
    </div>
  )
}

function IssueMarkdown({ content, emptyText }: { content?: string | null; emptyText: string }) {
  const raw = typeof content === 'string'
    ? content
    : content == null
      ? ''
      : typeof content === 'object'
        ? JSON.stringify(content, null, 2)
        : String(content)
  const text = raw.trim()
  if (!text) return <span className="muted-text">{emptyText}</span>

  return <div className="issue-markdown">{renderMarkdownLite(text)}</div>
}

function renderMarkdownLite(text: string): React.ReactNode[] {
  const lines = text.split(/\r?\n/)
  const nodes: React.ReactNode[] = []
  let i = 0
  let key = 0

  const nextKey = () => `md-${key++}`

  while (i < lines.length) {
    const line = lines[i]

    // fenced code block
    if (/^\s*```/.test(line)) {
      i += 1
      const codeLines: string[] = []
      while (i < lines.length && !/^\s*```/.test(lines[i])) {
        codeLines.push(lines[i])
        i += 1
      }
      if (i < lines.length) i += 1
      nodes.push(
        <pre key={nextKey()}>
          <code>{codeLines.join('\n')}</code>
        </pre>,
      )
      continue
    }

    // heading
    const heading = line.match(/^\s*(#{1,6})\s+(.*)$/)
    if (heading) {
      const level = heading[1].length
      const title = heading[2]
      const Tag = (`h${level}` as unknown) as keyof JSX.IntrinsicElements
      nodes.push(<Tag key={nextKey()}>{title}</Tag>)
      i += 1
      continue
    }

    // unordered list
    if (/^\s*[-*]\s+/.test(line)) {
      const items: string[] = []
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*]\s+/, ''))
        i += 1
      }
      nodes.push(
        <ul key={nextKey()}>
          {items.map((item) => <li key={nextKey()}>{item}</li>)}
        </ul>,
      )
      continue
    }

    // paragraph / blank line
    if (!line.trim()) {
      i += 1
      continue
    }

    const paragraph: string[] = [line]
    i += 1
    while (i < lines.length && lines[i].trim() && !/^\s*```/.test(lines[i]) && !/^\s*(#{1,6})\s+/.test(lines[i]) && !/^\s*[-*]\s+/.test(lines[i])) {
      paragraph.push(lines[i])
      i += 1
    }
    nodes.push(<p key={nextKey()}>{paragraph.join(' ')}</p>)
  }

  return nodes
}

function stageToTriggerLabel(pipelineStage: string): { stageLabel: string; buttonLabel: string } | null {
  if (!pipelineStage || pipelineStage === 'done' || pipelineStage === 'blocked') return null
  if (pipelineStage === 'todo' || pipelineStage === 'dev' || pipelineStage === 'in_dev') {
    return { stageLabel: 'Dev stage', buttonLabel: 'Run Dev Agent' }
  }
  if (pipelineStage === 'brainstorm') return { stageLabel: 'Brainstorm stage', buttonLabel: 'Run Brainstorm Agent' }
  if (pipelineStage === 'design') return { stageLabel: 'Design stage', buttonLabel: 'Run Design Agent' }
  if (pipelineStage === 'plan') return { stageLabel: 'Plan stage', buttonLabel: 'Run Plan Agent' }
  if (pipelineStage.startsWith('review_') || pipelineStage === 'verify' || pipelineStage === 'verifying') {
    return { stageLabel: 'Review stage', buttonLabel: 'Run Review Agent' }
  }
  if (pipelineStage.startsWith('fix_') || pipelineStage.startsWith('fixing_')) {
    return { stageLabel: 'Fix stage', buttonLabel: 'Run Fix Agent' }
  }
  if (pipelineStage.startsWith('self_fix_') || pipelineStage.startsWith('self_fixing_')) {
    return { stageLabel: 'Self-fix stage', buttonLabel: 'Run Review Agent' }
  }
  return null
}
