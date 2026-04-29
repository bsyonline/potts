import React, { useState, useEffect } from 'react'
import type { IssueUI, ProjectInfo, DiffData } from '../../../electron/ipc/ipc-types'
import { Icon, Pill, Avatar, Topbar, Empty } from '../ui'
import type { SimAgent } from '../../hooks/useSimulation'
import { isElectron } from '../../hooks/useIpc'

export const ReviewView = ({ project, issue, issues, agents }: {
  project: ProjectInfo
  issue: IssueUI | null | undefined
  issues: IssueUI[]
  agents: SimAgent[]
}) => {
  const targetIssue = issue
    || issues.find((i) => i.status === 'in-review' || i.status === 'review')
    || issues.find((i) => i.pr != null)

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
        title={<>PR #{targetIssue.pr} <span className="title-muted">· {targetIssue.title}</span></>}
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
  )
}
