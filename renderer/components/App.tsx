import React, { useState, useEffect, useCallback, useMemo } from 'react'
import type { IssueUI, ProjectInfo, AgentDefinitionUI } from '../../electron/ipc/ipc-types'
import { WindowChrome, Sidebar } from './ui'
import { PipelineView } from './views/Pipeline'
import { IssuesView } from './views/Issues'
import { ReviewView } from './views/Review'
import { ActivityView, AgentsView, GlobalSettingsView, SettingsView, SkillsView } from './views/Misc'
import { ProjectsView } from './views/Projects'
import { BrainstormView } from './views/Brainstorm'
import { useProjects, useIssues, useAgentStore, useAllSkillsStatus, isElectron } from '../hooks/useIpc'
import { useStageChangedEvents } from '../hooks/useLiveEvents'
import type { SimAgent, ActivityEvent } from '../hooks/useSimulation'

function formatClock(ts: number): string {
  const d = new Date(ts)
  const pad2 = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`
}

function actorForStage(
  stage: string | undefined,
): ActivityEvent['actor'] {
  if (stage === 'dev' || stage === 'fix') return 'dev'
  if (stage === 'review') return 'review'
  return 'coordinator'
}

// ── Usable agents derived from project config ─────────────────────
function buildAgentsForProject(project: ProjectInfo, storedAgents: AgentDefinitionUI[]): SimAgent[] {
  const devAgent = storedAgents.find((a) => a.role === 'developer')
  const reviewAgent = storedAgents.find((a) => a.role === 'reviewer')
  // For real projects, we show synthetic agents representing the coordinator roles
  return [
    { id: 'coordinator', name: 'Potts Coordinator', short: 'Coordinator', role: 'Scheduler', avatar: 'P', color: project.color, persona: 'Runs the pipeline loop', busy: project.running },
    { id: 'dev', name: devAgent?.name ?? 'Dev Agent', short: devAgent?.name ?? 'Dev', role: 'Developer', avatar: (devAgent?.name?.[0] ?? 'D').toUpperCase(), color: 'oklch(62% 0.16 265)', persona: 'Implements issues', busy: false },
    { id: 'review', name: reviewAgent?.name ?? 'Review Agent', short: reviewAgent?.name ?? 'Rev', role: 'Reviewer', avatar: (reviewAgent?.name?.[0] ?? 'R').toUpperCase(), color: 'oklch(64% 0.14 25)', persona: 'Reviews PRs', busy: false },
  ]
}

export function App() {
  const { projects: realProjects, loading: projectsLoading, reload: reloadProjects } = useProjects()

  const projects = realProjects

  const [activeProjectId, setActiveProjectId] = useState<string | null>(null)
  const [view, setView] = useState('pipeline')
  const [selectedIssue, setSelectedIssue] = useState<number | null>(null)
  const [reviewIssue, setReviewIssue] = useState<IssueUI | null>(null)
  const [sidebarLayout, setSidebarLayout] = useState<'default' | 'compact'>('default')
  const [activityFeed, setActivityFeed] = useState<ActivityEvent[]>([])
  // Optimistic running state — flips immediately on click, clears after server confirms
  const [optimisticRunning, setOptimisticRunning] = useState<boolean | null>(null)
  const [isTogglingRun, setIsTogglingRun] = useState(false)

  const pushActivity = useCallback((evt: Omit<ActivityEvent, 't' | '_ts'> & { ts?: number }) => {
    const ts = evt.ts ?? Date.now()
    const { ts: _tsIgnore, ...rest } = evt
    setActivityFeed((prev) => [{ ...rest, t: formatClock(ts), _ts: ts }, ...prev].slice(0, 300))
  }, [])

  // When projects list updates from backend, clear optimistic state to reflect real state
  useEffect(() => {
    if (optimisticRunning !== null) {
      console.log(`[App] projects updated, clearing optimistic state`)
      setOptimisticRunning(null)
    }
  }, [projects])

  // Periodically sync project state with backend to ensure UI is always in sync
  // This prevents situations where project.running doesn't match the UI display
  useEffect(() => {
    if (!isElectron || !activeProjectId || isTogglingRun) return
    
    const syncProjectState = async () => {
      try {
        await reloadProjects()
      } catch (err) {
        console.error(`[syncProjectState] failed to sync:`, err)
      }
    }
    
    // Sync every 3 seconds to keep state fresh
    const interval = setInterval(syncProjectState, 3000)
    return () => clearInterval(interval)
  }, [activeProjectId, isElectron, reloadProjects, isTogglingRun])

  // Set default active project when projects load
  useEffect(() => {
    if (projects.length > 0 && !activeProjectId) {
      setActiveProjectId(projects[0].id)
    }
  }, [projects, activeProjectId])

  const activeProject = projects.find((p) => p.id === activeProjectId) || projects[0]

  // Issues for active project
  const { issues, loading: issuesLoading, error: issuesError, reload: reloadIssues, addIssue, removeIssue, updateIssueStage } = useIssues(activeProjectId)

  const {
    agents: storedAgents,
    loading: agentsLoading,
    create: createAgent,
    update: updateAgent,
    remove: removeAgent,
  } = useAgentStore(activeProjectId)
  const { rows: skillRows } = useAllSkillsStatus()
  const skillsCount = useMemo(() => new Set(skillRows.map((row) => row.skillName)).size, [skillRows])

  // All issues indexed by project for Projects view
  const [issuesByProject, setIssuesByProject] = useState<Record<string, IssueUI[]>>({})
  useEffect(() => {
    if (issues.length > 0 && activeProjectId) {
      setIssuesByProject((prev) => ({ ...prev, [activeProjectId]: issues }))
    }
  }, [issues, activeProjectId])

  // Patch the single issue that changed — no network request needed
  useStageChangedEvents(activeProjectId, useCallback((event) => {
    updateIssueStage(event.issueNumber, event.to)
  }, [updateIssueStage]))

  useEffect(() => {
    if (!isElectron || !activeProjectId) return
    window.potts.getActivity(activeProjectId)
      .then((rows) => {
        const mapped: ActivityEvent[] = rows.map((row) => {
          const ms = Date.parse(row.ts)
          const ts = Number.isFinite(ms) ? ms : Date.now()
          return {
            t: formatClock(ts),
            kind: row.kind,
            actor: row.actor,
            issue: row.issueNumber ?? undefined,
            text: row.text,
            _ts: ts,
          }
        })
        setActivityFeed(mapped)
      })
      .catch(() => setActivityFeed([]))
  }, [activeProjectId])

  useEffect(() => {
    if (!isElectron || !activeProjectId) return

    const unsubTick = window.potts.onTick((event) => {
      if (event.projectId !== activeProjectId) return
      const tick = event as unknown as {
        type?: string
        issueNumber?: number
        from?: string
        to?: string
        summary?: string
        stage?: string
        status?: 'ok' | 'error'
        error?: string
        ts?: number
      }
      if (tick.type === 'agent-output') return

      const issue = typeof tick.issueNumber === 'number' ? tick.issueNumber : undefined
      if (tick.status === 'error') {
        pushActivity({
          kind: 'review',
          actor: 'coordinator',
          issue,
          text: tick.error ? `pipeline error: ${tick.error}` : 'pipeline error',
          ts: tick.ts,
        })
        return
      }

      if (tick.summary) {
        const normalizedSummary = tick.summary.replace(/^Coordinator\s*/i, '')
        const summaryActor = tick.type === 'stage-changed'
          ? actorForStage(tick.from)
          : actorForStage(tick.stage)
        pushActivity({
          kind: 'commit',
          actor: summaryActor,
          issue,
          text: normalizedSummary,
          ts: tick.ts,
        })
      }
    })

    const unsubStage = window.potts.onStageChanged((event) => {
      if (event.projectId !== activeProjectId) return
      pushActivity({
        kind: event.to === 'done' ? 'merge' : event.to === 'review' ? 'review' : 'commit',
        actor: 'coordinator',
        issue: event.issueNumber,
        text: `moved ${event.from} → ${event.to}`,
        ts: event.ts,
      })
    })

    return () => {
      unsubTick()
      unsubStage()
    }
  }, [activeProjectId, pushActivity])

  const handleSyncProject = useCallback(async (projectId: string) => {
    if (!isElectron) return
    const data = await window.potts.getIssues(projectId).catch(() => null)
    if (data) setIssuesByProject((prev) => ({ ...prev, [projectId]: data }))
  }, [])

  const running = optimisticRunning ?? Boolean(activeProject?.running)
  const reviewCandidates = issues.filter((i) =>
    i.status !== 'merged' && (i.status === 'review' || i.status === 'in-review' || i.pr != null)
  )


  // Coordinator running state toggle
  const handleToggleRun = useCallback(async () => {
    if (!activeProjectId || !isElectron) {
      console.log(`[handleToggleRun] early return: activeProjectId=${activeProjectId}, isElectron=${isElectron}`)
      return
    }
    if (isTogglingRun) return

    // Use current UI state for instant feedback; sync backend state asynchronously.
    const willStop = running
    setIsTogglingRun(true)
    setOptimisticRunning(!running)

    try {
      if (willStop) {
        await window.potts.stopProject(activeProjectId)
      } else {
        await window.potts.startProject(activeProjectId)
      }
    } catch (err) {
      console.error(`[handleToggleRun] IPC call failed:`, err instanceof Error ? err.message : err)
      // Revert optimistic state on IPC failure.
      setOptimisticRunning(running)
    } finally {
      void reloadProjects().finally(() => {
        setIsTogglingRun(false)
        setOptimisticRunning(null)
      })
    }
  }, [activeProjectId, reloadProjects, running, isTogglingRun])

  const agents = useMemo(() => (activeProject ? buildAgentsForProject(activeProject, storedAgents) : []), [activeProject, storedAgents])

  const onOpenIssue = (issue: IssueUI) => { setSelectedIssue(issue.number); setView('issues') }
  const onOpenReview = (issue: IssueUI) => { setReviewIssue(issue); setView('review') }

  const handleSetActiveProject = (id: string) => {
    setActiveProjectId(id)
    setOptimisticRunning(null)
    setSelectedIssue(null)
    setReviewIssue(null)
    setActivityFeed([])
  }

  if (projectsLoading) {
    return (
      <WindowChrome title="Potts">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', color: 'var(--text-3)' }}>
          Loading…
        </div>
      </WindowChrome>
    )
  }

  return (
    <WindowChrome title={`Potts${activeProject ? ` — ${activeProject.name}` : ''}`}>
      <div className="app-shell">
        <Sidebar
          view={view}
          setView={setView}
          projects={projects}
          activeProjectId={activeProjectId ?? ''}
          setActiveProjectId={handleSetActiveProject}
          runState={{ running, speed: 1, toggling: isTogglingRun }}
          onToggleRun={handleToggleRun}
          sidebarLayout={sidebarLayout}
          itemCounts={{
            issues: issues.length,
            review: reviewCandidates.length,
            skills: skillsCount,
            agents: storedAgents.length,
          }}
        />
        <main className="app-main">
          {issuesLoading && (
            <div className="content-loading-mask">
              <div className="content-loading-spinner" />
            </div>
          )}
          {view === 'projects' && (
            <ProjectsView
              projects={projects}
              activeProjectId={activeProjectId ?? ''}
              onSelectProject={(id) => { handleSetActiveProject(id); setView('pipeline') }}
              issuesByProject={issuesByProject}
              onSyncProject={handleSyncProject}
              onProjectAdded={async (newProjectId) => {
                await reloadProjects()
                handleSetActiveProject(newProjectId)
                setView('issues')
              }}
              onProjectDeleted={async () => {
                await reloadProjects()
                // If deleted project was active, switch to first remaining project
                setActiveProjectId((prev) => {
                  const remaining = realProjects.filter((p) => p.id !== prev)
                  return remaining[0]?.id ?? null
                })
              }}
            />
          )}

          {view === 'pipeline' && activeProject && (
            <PipelineView
              project={activeProject}
              issues={issues}
              agents={agents}
              totalProgress={() => null}
              currentStepText={() => null}
              onOpenIssue={onOpenIssue}
              onOpenReview={onOpenReview}
            />
          )}
          {view === 'brainstorm' && activeProject && (
            <BrainstormView project={activeProject} />
          )}
          {view === 'issues' && activeProject && (
            <IssuesView
              project={activeProject}
              issues={issues}
              agents={agents}
              selectedIssue={selectedIssue}
              setSelectedIssue={setSelectedIssue}
              onOpenReview={onOpenReview}
              syncError={issuesError}
              syncing={issuesLoading}
              onSync={reloadIssues}
              onIssueCreated={addIssue}
              onIssueDeleted={removeIssue}
              onGoToSkills={() => setView('skills')}
            />
          )}
          {view === 'review' && activeProject && (
            <ReviewView
              project={activeProject}
              issue={reviewIssue || reviewCandidates.find((i) => i.status === 'in-review' || i.status === 'review')}
              issues={issues}
              agents={agents}
            />
          )}
          {view === 'activity' && (
            <ActivityView activity={activityFeed} agents={agents} />
          )}
          {view === 'agents' && activeProject && (
            <AgentsView
              agents={agents}
              issues={issues}
              storedAgents={storedAgents}
              loading={agentsLoading}
              createAgent={createAgent}
              updateAgent={updateAgent}
              removeAgent={removeAgent}
            />
          )}
          {view === 'skills' && (
            <SkillsView />
          )}
          {view === 'settings' && !activeProject && (
            <GlobalSettingsView />
          )}
          {view === 'settings' && activeProject && (
            <SettingsView project={activeProject} />
          )}
        </main>
      </div>
    </WindowChrome>
  )
}
