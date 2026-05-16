import React, { useState, useEffect, useMemo } from 'react'
import type { IssueUI, ProjectInfo, DiffData } from '../../../electron/ipc/ipc-types'
import { Icon, Pill, Avatar, Topbar, Empty } from '../ui'
import type { SimAgent } from '../../hooks/useSimulation'
import { isElectron } from '../../hooks/useIpc'

function displayIssueTitle(title: string): string {
  return title.replace(/^\[(SMOKE|STRESS)\]\s*/i, '').trim()
}

const formatOpenedAgo = (iso: string): string => {
  const ts = Date.parse(iso)
  if (!Number.isFinite(ts)) return 'just now'
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000))
  if (diffSec < 60) return 'just now'
  const diffMin = Math.floor(diffSec / 60)
  if (diffMin < 60) return `${diffMin} minute${diffMin === 1 ? '' : 's'} ago`
  const diffHour = Math.floor(diffMin / 60)
  if (diffHour < 24) return `${diffHour} hour${diffHour === 1 ? '' : 's'} ago`
  const diffDay = Math.floor(diffHour / 24)
  if (diffDay < 30) return `${diffDay} day${diffDay === 1 ? '' : 's'} ago`
  const diffMonth = Math.floor(diffDay / 30)
  if (diffMonth < 12) return `${diffMonth} month${diffMonth === 1 ? '' : 's'} ago`
  const diffYear = Math.floor(diffMonth / 12)
  return `${diffYear} year${diffYear === 1 ? '' : 's'} ago`
}

export const ReviewView = ({ project, issue, issues, agents }: {
  project: ProjectInfo
  issue: IssueUI | null | undefined
  issues: IssueUI[]
  agents: SimAgent[]
}) => {
  const reviewIssues = useMemo(
    () => issues.filter((i) => i.status !== 'merged' && (i.status === 'in-review' || i.status === 'review' || i.pr != null)),
    [issues],
  )

  const [selectedIssueNumber, setSelectedIssueNumber] = useState<number | null>(issue?.number ?? null)

  useEffect(() => {
    setSelectedIssueNumber(issue?.number ?? null)
  }, [issue?.number, project.id])

  const targetIssue = useMemo(() => {
    if (selectedIssueNumber != null) {
      const selected = reviewIssues.find((i) => i.number === selectedIssueNumber)
      if (selected) return selected
    }
    if (issue) {
      const fromProp = reviewIssues.find((i) => i.number === issue.number)
      if (fromProp) return fromProp
    }
    return reviewIssues[0]
  }, [selectedIssueNumber, reviewIssues, issue])

  const [diff, setDiff] = useState<DiffData | null>(null)
  const [activeFile, setActiveFile] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!targetIssue?.pr || !isElectron) { setDiff(null); return }
    setLoading(true)
    window.potts.getDiff(project.id, targetIssue.pr)
      .then((d) => {
        setDiff(d)
        if (d?.files.length) setActiveFile(d.files[0].path)
      })
      .catch(() => setDiff(null))
      .finally(() => setLoading(false))
  }, [project.id, targetIssue?.pr])

  if (!targetIssue) {
    return <div className="view"><Empty title="No PR open" body="Run the workflow to open one." /></div>
  }

  const dev = agents.find((a) => a.id === targetIssue.assignee)
  const rev = agents.find((a) => a.id === (targetIssue.reviewer ?? undefined)) || agents.find((a) => a.role === 'Reviewer')
  const file = diff?.files.find((f) => f.path === activeFile) || diff?.files[0]

  return (
    <div className="view view-review">
      <Topbar
        title={<>PR #{targetIssue.pr ?? targetIssue.number} <span className="title-muted">· {displayIssueTitle(targetIssue.title)}</span></>}
        subtitle={
          <>
            <span className="muted-text">{project.repo}</span>
            <span className="dot-sep">·</span>
            {targetIssue.branch && <code className="branch-tag">{targetIssue.branch}</code>}
            <span className="dot-sep">→</span>
            <code className="branch-tag">{project.defaultBranch}</code>
          </>
        }
        actions={
          <>
            <Pill tone="neutral"><Icon name="branch" size={12} /> {project.defaultBranch}</Pill>
          </>
        }
      />
      <div className="review-master-layout">
        <aside className="review-pr-list">
          <div className="review-files-head">
            <span>PR List</span>
            <span className="muted-text">{reviewIssues.length}</span>
          </div>
          {reviewIssues.map((i) => (
            <button
              key={i.number}
              className={`review-file review-pr-item ${targetIssue.number === i.number ? 'active' : ''}`}
              onClick={() => setSelectedIssueNumber(i.number)}
            >
              <Icon name="pr" size={13} />
              <span className="review-pr-item-text">
                <span className="review-pr-item-title">{displayIssueTitle(i.title)}</span>
                <span className="review-pr-item-meta">
                  #{i.pr ?? i.number} opened {formatOpenedAgo(i.createdAt)} by {i.author}
                  {i.author.toLowerCase() === project.org.toLowerCase() ? ' Owner' : ''}
                </span>
              </span>
            </button>
          ))}
        </aside>

        <div className="review-layout">
          <div className="review-files">
            <div className="review-files-head">
              <span>Files changed</span>
              <span className="muted-text">{diff?.files.length ?? (loading ? '…' : '—')}</span>
            </div>
            {loading && <div className="muted-text" style={{ padding: '8px 12px', fontSize: 12 }}>Loading diff…</div>}
            {!loading && !diff && <div className="muted-text" style={{ padding: '8px 12px', fontSize: 12 }}>No diff available</div>}
            {diff?.files.map((f) => (
              <button
                key={f.path}
                className={`review-file ${activeFile === f.path ? 'active' : ''}`}
                onClick={() => setActiveFile(f.path)}
              >
                <Icon name="file" size={13} />
                <span className="review-file-path">{f.path}</span>
                <span className="review-file-stats">
                  <span className="add">+{f.additions}</span>
                  <span className="del">−{f.deletions}</span>
                </span>
              </button>
            ))}
            <div className="review-files-head" style={{ marginTop: 18 }}>
              <span>Participants</span>
            </div>
            {[dev, rev].filter(Boolean).map((a) => a && (
              <div key={a.id} className="review-participant">
                <Avatar agent={a} size={22} />
                <div>
                  <div className="participant-name">{a.short || a.name}</div>
                  <div className="participant-role">{a.role}</div>
                </div>
              </div>
            ))}
          </div>

          <div className="review-main">
            {file ? (
              <>
                <div className="diff-head">
                  <div className="diff-path"><Icon name="file" size={13} /><code>{file.path}</code></div>
                  <div className="diff-stats"><span className="add">+{file.additions}</span><span className="del">−{file.deletions}</span></div>
                </div>
                <div className="diff">
                  {file.hunks.map((hunk, hi) => (
                    <div key={hi} className="hunk">
                      <div className="hunk-header">{hunk.header}</div>
                      {hunk.lines.map((line, li) => (
                        <div key={li} className={`diff-line diff-line-${line.kind}`}>
                          <span className="diff-gutter">{line.kind === 'add' ? '+' : line.kind === 'del' ? '−' : ' '}</span>
                          <span className="diff-num">{line.n}</span>
                          <span className="diff-code">{line.text || '\u00A0'}</span>
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              </>
            ) : (
              !loading && <Empty title="Select a file" body="Pick a file from the left panel" />
            )}

            <div className="review-actions" style={{ marginTop: 16 }}>
              {targetIssue.htmlUrl && (
                <a className="btn" href={targetIssue.htmlUrl} target="_blank" rel="noreferrer">
                  <Icon name="eye" size={13} /> View on GitHub
                </a>
              )}
              <div style={{ flex: 1 }} />
              <button className="btn btn-primary" disabled={!targetIssue.pr}>
                <Icon name="merge" size={13} /> {targetIssue.status === 'merged' ? 'Merged' : 'Merge PR'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
