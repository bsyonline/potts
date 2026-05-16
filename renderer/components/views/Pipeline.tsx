import React, { useEffect, useMemo, useState } from 'react'
import type { AgentDefinitionUI, AgentRole, IssueAgentOverrideUI, IssueUI, PipelineStageConfigUI, ProjectInfo } from '../../../electron/ipc/ipc-types'
import { Icon, Pill, Avatar, StatusBadge, Topbar, Empty, labelTone } from '../ui'
import type { SimAgent } from '../../hooks/useSimulation'
import { isElectron, useAgentStore, usePipelineConfig } from '../../hooks/useIpc'

const PIPELINE_STAGES = [
  { id: 'queued',  label: 'Queued',  hint: 'Waiting for an agent' },
  { id: 'dev',     label: 'Dev',     hint: 'Writing code' },
  { id: 'review',  label: 'Review',  hint: 'Reading the PR' },
  { id: 'fixing',  label: 'Fixing',  hint: 'Addressing comments' },
  { id: 'merged',  label: 'Merged',  hint: 'Shipped to main' },
] as const

type PipelineStageId = typeof PIPELINE_STAGES[number]['id']

const STAGE_AGENT_ROLES: Record<PipelineStageId, SimAgent['role']> = {
  queued: 'Scheduler',
  dev: 'Developer',
  review: 'Reviewer',
  fixing: 'Developer',
  merged: 'Scheduler',
}

const STAGE_AGENT_FALLBACKS: Record<PipelineStageId, { name: string; avatar: string; color: string }> = {
  queued: { name: 'Scheduler', avatar: 'S', color: 'var(--stage-queued)' },
  dev: { name: 'Developer', avatar: 'D', color: 'var(--stage-dev)' },
  review: { name: 'Reviewer', avatar: 'R', color: 'var(--stage-review)' },
  fixing: { name: 'Developer', avatar: 'D', color: 'var(--stage-fixing)' },
  merged: { name: 'Scheduler', avatar: 'S', color: 'var(--stage-merged)' },
}

const STAGE_CUSTOM_AGENT_ROLES: Record<PipelineStageId, AgentRole | null> = {
  queued: 'developer',
  dev: 'developer',
  review: 'reviewer',
  fixing: 'fixer',
  merged: null,
}

function displayIssueTitle(title: string): string {
  return title.replace(/^\[(SMOKE|STRESS)\]\s*/i, '').trim()
}

const ROLE_COLORS: Record<string, string> = {
  developer: 'oklch(62% 0.16 265)',
  reviewer: 'oklch(64% 0.14 25)',
  fixer: 'oklch(60% 0.16 45)',
  verifier: 'oklch(58% 0.14 155)',
  brainstormer: 'oklch(60% 0.17 210)',
  designer: 'oklch(60% 0.17 335)',
  planner: 'oklch(56% 0.19 290)',
}

const agentAvatar = (agent: AgentDefinitionUI) => ({
  name: agent.name,
  avatar: agent.name.trim()[0]?.toUpperCase() ?? '?',
  color: ROLE_COLORS[agent.role] ?? 'var(--accent)',
})

const stageConfigKey = (issue: IssueUI, stageId: PipelineStageId): string | null => {
  if (stageId === 'queued' || stageId === 'dev') return 'dev'
  if (stageId === 'review') return 'review'
  if (stageId === 'fixing') return 'fix'
  return null
}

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
  const { agents: customAgents } = useAgentStore(project.id)
  const { config: pipelineConfig } = usePipelineConfig(project.id)
  const [issueOverrides, setIssueOverrides] = useState<Record<number, IssueAgentOverrideUI[]>>({})

  const grouped: Record<string, IssueUI[]> = {}
  PIPELINE_STAGES.forEach((s) => { grouped[s.id] = [] })
  issues.forEach((i) => {
    const s = i.status === 'in-review' ? 'review' : i.status
    if (grouped[s]) grouped[s].push(i)
    else if (s === 'blocked') {} // blocked shows in pipeline view as a special column could be added
  })
  // Sort issues within each stage by number (ascending)
  Object.keys(grouped).forEach((stageId) => {
    grouped[stageId].sort((a, b) => a.number - b.number)
  })

  const stats = {
    inFlight:   issues.filter((i) => !['queued', 'merged', 'blocked'].includes(i.status === 'in-review' ? 'review' : i.status)).length,
    queued:     grouped.queued?.length ?? 0,
    merged:     grouped.merged?.length ?? 0,
    busyAgents: agents.filter((a) => a.busy).length,
  }

  const issueNumbersKey = useMemo(() => issues.map((i) => i.number).sort((a, b) => a - b).join(','), [issues])

  useEffect(() => {
    if (!isElectron || !project.id || issueNumbersKey.length === 0) {
      setIssueOverrides({})
      return
    }

    let cancelled = false
    const issueNumbers = issueNumbersKey.split(',').map(Number).filter(Number.isFinite)
    Promise.all(
      issueNumbers.map(async (issueNumber) => {
        const overrides = await window.potts.getIssueAgents(project.id, issueNumber).catch(() => [])
        return [issueNumber, overrides] as const
      })
    ).then((entries) => {
      if (cancelled) return
      setIssueOverrides(Object.fromEntries(entries))
    })

    return () => { cancelled = true }
  }, [project.id, issueNumbersKey])

  const resolveCustomAgent = (issue: IssueUI, stageId: PipelineStageId): AgentDefinitionUI | null => {
    const configStage = stageConfigKey(issue, stageId)
    const role = STAGE_CUSTOM_AGENT_ROLES[stageId]
    if (!configStage || !role) return null

    const override = issueOverrides[issue.number]?.find((o) => o.stage === configStage)
    if (override) return customAgents.find((a: AgentDefinitionUI) => a.id === override.agentId) ?? null

    const cfg = pipelineConfig.find((c: PipelineStageConfigUI) => c.stage === configStage)
    if (cfg?.agentId != null) return customAgents.find((a: AgentDefinitionUI) => a.id === cfg.agentId) ?? null

    if (stageId === 'fixing') {
      return customAgents.find((a: AgentDefinitionUI) => a.role === 'fixer')
        ?? customAgents.find((a: AgentDefinitionUI) => a.role === 'developer')
        ?? null
    }
    return customAgents.find((a: AgentDefinitionUI) => a.role === role) ?? null
  }

  return (
    <div className="view view-pipeline">
      <Topbar
        title="Pipeline"
        subtitle={`Watch ${project.name} ship — ${stats.inFlight} in flight, ${stats.queued} queued`}
        actions={
          <>
            <Pill tone="neutral"><Icon name="branch" size={12} /> {project.defaultBranch}</Pill>
            <Pill tone={project.ciStatus === 'failing' ? 'danger' : 'success'}>
              <Icon name={project.ciStatus === 'failing' ? 'x' : 'check'} size={12} /> CI {project.ciStatus === 'unknown' ? 'passing' : project.ciStatus}
            </Pill>
          </>
        }
      />
      <div className="pipeline-stats">
        <Stat label="In flight"     value={stats.inFlight}  hint="Active across all stages" />
        <Stat label="Queued"        value={stats.queued}    hint="Awaiting a dev agent" />
        <Stat label="Shipped today" value={stats.merged}    hint="Merged to main" tone="success" />
        <Stat label="Working agents" value={`${stats.busyAgents}/${Math.max(0, agents.length - 1)}`} hint="Excludes scheduler" tone="accent" />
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
                const customAgent = resolveCustomAgent(issue, stage.id)
                const stageAgent =
                  customAgent
                    ? agentAvatar(customAgent)
                    : stage.id === 'dev' || stage.id === 'fixing'
                    ? dev ?? agents.find((a) => a.role === 'Developer') ?? STAGE_AGENT_FALLBACKS[stage.id]
                    : stage.id === 'review'
                      ? rev ?? agents.find((a) => a.role === 'Reviewer') ?? STAGE_AGENT_FALLBACKS[stage.id]
                      : null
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
                    <div className="issue-card-title">{displayIssueTitle(issue.title)}</div>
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
                        {stageAgent && stage.id !== 'queued' && stage.id !== 'merged' && (
                          <Avatar agent={stageAgent} size={20} ring={'busy' in stageAgent ? stageAgent.busy : false} />
                        )}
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
