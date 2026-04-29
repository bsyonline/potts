import React from 'react'
import type { IssueUI, ProjectInfo } from '../../../electron/ipc/ipc-types'
import { Icon, Pill, Avatar, StatusBadge, Topbar, Empty, labelTone } from '../ui'
import type { SimAgent } from '../../hooks/useSimulation'

const PIPELINE_STAGES = [
  { id: 'queued',  label: 'Queued',  hint: 'Waiting for an agent' },
  { id: 'dev',     label: 'Dev',     hint: 'Writing code' },
  { id: 'review',  label: 'Review',  hint: 'Reading the PR' },
  { id: 'fixing',  label: 'Fixing',  hint: 'Addressing comments' },
  { id: 'merged',  label: 'Merged',  hint: 'Shipped to main' },
]

const Stat = ({ label, value, hint, tone = 'neutral' }: { label: string; value: React.ReactNode; hint?: string; tone?: string }) => (
  <div className={`stat stat-${tone}`}>
    <div className="stat-label">{label}</div>
    <div className="stat-value">{value}</div>
    {hint && <div className="stat-hint">{hint}</div>}
  </div>
)

export const PipelineView = ({ project, issues, agents, totalProgress, currentStepText, onOpenIssue, onOpenReview }: {
  project: ProjectInfo
  issues: IssueUI[]
  agents: SimAgent[]
  totalProgress: (n: number) => number | null
  currentStepText: (n: number) => { text: string; actor: string } | null
  onOpenIssue: (issue: IssueUI) => void
  onOpenReview: (issue: IssueUI) => void
}) => {
  const grouped: Record<string, IssueUI[]> = {}
  PIPELINE_STAGES.forEach((s) => { grouped[s.id] = [] })
  issues.forEach((i) => {
    const s = i.status === 'in-review' ? 'review' : i.status
    if (grouped[s]) grouped[s].push(i)
    else if (s === 'blocked') {} // blocked shows in pipeline view as a special column could be added
  })

  const stats = {
    inFlight:   issues.filter((i) => !['queued', 'merged', 'blocked'].includes(i.status === 'in-review' ? 'review' : i.status)).length,
    queued:     grouped.queued?.length ?? 0,
    merged:     grouped.merged?.length ?? 0,
    busyAgents: agents.filter((a) => a.busy).length,
  }

  return (
    <div className="view view-pipeline">
      <Topbar
        title="Pipeline"
        subtitle={`${project.name} · ${stats.inFlight} in flight, ${stats.queued} queued`}
        actions={
          <>
            <Pill tone="neutral"><Icon name="branch" size={12} /> {project.defaultBranch}</Pill>
          </>
        }
      />
      <div className="pipeline-stats">
        <Stat label="In flight"     value={stats.inFlight}  hint="Active across all stages" />
        <Stat label="Queued"        value={stats.queued}    hint="Awaiting a dev agent" />
        <Stat label="Shipped"       value={stats.merged}    hint="Merged to main" tone="success" />
        <Stat label="Agents"        value={`${stats.busyAgents}/${Math.max(0, agents.length - 1)}`} hint="Working agents" tone="accent" />
      </div>
      <div className="pipeline-board">
        {PIPELINE_STAGES.map((stage) => (
          <div key={stage.id} className="pipeline-col">
            <div className="pipeline-col-head">
              <div className="pipeline-col-title">
                <span className={`stage-dot stage-${stage.id}`} />
                <span>{stage.label}</span>
                <span className="pipeline-col-count">{grouped[stage.id]?.length ?? 0}</span>
              </div>
              <div className="pipeline-col-hint">{stage.hint}</div>
            </div>
            <div className="pipeline-col-body">
              {(grouped[stage.id]?.length ?? 0) === 0 && <div className="pipeline-empty">—</div>}
              {(grouped[stage.id] ?? []).map((issue) => {
                const dev = agents.find((a) => a.id === issue.assignee)
                const rev = agents.find((a) => a.id === (issue.reviewer ?? undefined))
                const step = currentStepText(issue.number)
                const prog = totalProgress(issue.number)
                return (
                  <div
                    key={issue.number}
                    className="issue-card"
                    onClick={() => (issue.status === 'in-review' || issue.status === 'review') ? onOpenReview(issue) : onOpenIssue(issue)}
                  >
                    <div className="issue-card-head">
                      <span className="issue-num">#{issue.number}</span>
                      <div className="issue-labels">
                        {issue.labels.slice(0, 2).map((l) => <Pill key={l} tone={labelTone(l)}>{l}</Pill>)}
                      </div>
                    </div>
                    <div className="issue-card-title">{issue.title}</div>
                    {step && (
                      <div className="issue-step">
                        <span className={`step-dot step-${step.actor}`} />
                        <span className="step-text">{step.text}</span>
                      </div>
                    )}
                    {prog != null && (
                      <div className="issue-progress">
                        <div className="issue-progress-fill" style={{ width: `${Math.round(prog * 100)}%` }} />
                      </div>
                    )}
                    <div className="issue-card-foot">
                      <div className="issue-actors">
                        {dev && <Avatar agent={dev} size={20} ring />}
                        {rev && <Avatar agent={rev} size={20} ring />}
                      </div>
                      {issue.pr && <span className="issue-pr">PR #{issue.pr}</span>}
                      {issue.mergedAt && <span className="issue-pr">{issue.mergedAt}</span>}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
