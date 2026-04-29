import React, { useState, useEffect, useCallback, useMemo } from 'react'
import type { IssueUI, ProjectInfo } from '../../electron/ipc/ipc-types'
import { WindowChrome, Sidebar, Icon, Pill } from './ui'
import { PipelineView } from './views/Pipeline'
import { IssuesView } from './views/Issues'
import { ReviewView } from './views/Review'
import { ActivityView, AgentsView, SettingsView } from './views/Misc'
import { ProjectsView } from './views/Projects'
import { useProjects, useIssues, isElectron } from '../hooks/useIpc'
import { useLiveIssueRefresh } from '../hooks/useLiveEvents'
import type { SimAgent, ActivityEvent } from '../hooks/useSimulation'

// ── Demo project used when no real projects are configured ────────
const DEMO_AGENTS: SimAgent[] = [
  { id: 'scheduler', name: 'Maestro', role: 'Scheduler', avatar: 'M', color: 'oklch(72% 0.13 230)', busy: false },
  { id: 'dev-1', name: 'Hopper', short: 'Hopper', role: 'Developer', avatar: 'H', color: 'oklch(62% 0.16 265)', persona: 'Methodical. Writes tests first.', model: 'opencode', busy: false },
  { id: 'rev-1', name: 'Lovelace', short: 'Lovelace', role: 'Reviewer', avatar: 'L', color: 'oklch(64% 0.14 25)', persona: 'Architecture-first.', model: 'opencode', busy: false },
]

const DEMO_PROJECT: ProjectInfo = {
  id: 'demo',
  name: 'Demo Project',
  org: 'demo',
  repo: 'demo/demo',
  description: 'Demo mode — configure potts.toml with a real repo to connect',
  language: 'TypeScript',
  defaultBranch: 'main',
  color: 'oklch(58% 0.18 268)',
  glyph: 'D',
  running: false,
  openIssues: 0,
  openPRs: 0,
  ciStatus: 'unknown',
  metrics: { mergedThisWeek: 0, avgCycleHours: 0, reviewIterations: 0 },
}

// ── Usable agents derived from project config ─────────────────────
function buildAgentsForProject(project: ProjectInfo): SimAgent[] {
  // For real projects, we show synthetic agents representing the coordinator roles
  return [
    { id: 'coordinator', name: 'Potts Coordinator', short: 'Coordinator', role: 'Scheduler', avatar: 'P', color: project.color, persona: 'Runs the pipeline loop', busy: project.running },
    { id: 'dev', name: 'Dev Agent', short: 'Dev', role: 'Developer', avatar: 'D', color: 'oklch(62% 0.16 265)', persona: 'Implements issues', busy: false },
    { id: 'review', name: 'Review Agent', short: 'Rev', role: 'Reviewer', avatar: 'R', color: 'oklch(64% 0.14 25)', persona: 'Reviews PRs', busy: false },
  ]
}

export function App() {
  const { projects: realProjects, loading: projectsLoading, reload: reloadProjects } = useProjects()

  const projects = realProjects.length > 0 ? realProjects : (isElectron ? [] : [DEMO_PROJECT])
  const isDemoMode = projects.length === 0

  const [activeProjectId, setActiveProjectId] = useState<string | null>(null)
  const [view, setView] = useState('pipeline')
  const [selectedIssue, setSelectedIssue] = useState<number | null>(null)
  const [reviewIssue, setReviewIssue] = useState<IssueUI | null>(null)
  const [sidebarLayout, setSidebarLayout] = useState<'default' | 'compact'>('default')
  const [activityFeed, setActivityFeed] = useState<ActivityEvent[]>([])
  // Optimistic running state — flips immediately on click, clears after server confirms
  const [optimisticRunning, setOptimisticRunning] = useState<boolean | null>(null)

  // Set default active project when projects load
  useEffect(() => {
    if (projects.length > 0 && !activeProjectId) {
      setActiveProjectId(projects[0].id)
    }
  }, [projects, activeProjectId])

  const activeProject = projects.find((p) => p.id === activeProjectId) || projects[0] || DEMO_PROJECT

  // Issues for active project
  const { issues, loading: issuesLoading, error: issuesError, reload: reloadIssues } = useIssues(activeProjectId)

  // All issues indexed by project for Projects view
  const [issuesByProject, setIssuesByProject] = useState<Record<string, IssueUI[]>>({})
  useEffect(() => {
    if (issues.length > 0 && activeProjectId) {
      setIssuesByProject((prev) => ({ ...prev, [activeProjectId]: issues }))
    }
  }, [issues, activeProjectId])

  // Live refresh on tick events
  useLiveIssueRefresh(activeProjectId, useCallback(() => {
    reloadIssues()
    reloadProjects()
  }, [reloadIssues, reloadProjects]))

  // Refresh when window regains focus (e.g. after running reset script in terminal)
  useEffect(() => {
    const handleFocus = () => {
      reloadProjects()
      reloadIssues()
    }
    window.addEventListener('focus', handleFocus)
    return () => window.removeEventListener('focus', handleFocus)
  }, [reloadProjects, reloadIssues])

  // Coordinator running state toggle
  const handleToggleRun = useCallback(async () => {
    if (!activeProjectId || !isElectron) return
    const project = projects.find((p) => p.id === activeProjectId)
    const isRunning = project?.running ?? false
    // Flip optimistically so the button responds immediately
    setOptimisticRunning(!isRunning)
    try {
      if (isRunning) {
        await window.potts.stopProject(activeProjectId)
      } else {
        await window.potts.startProject(activeProjectId)
      }
    } catch { /* ignore IPC errors */ }
    // Sync real state from server
    await reloadProjects()
    setOptimisticRunning(null)
  }, [activeProjectId, projects, reloadProjects])

  const agents = useMemo(() => {
    if (!activeProject || activeProject.id === 'demo') return DEMO_AGENTS
    return buildAgentsForProject(activeProject)
  }, [activeProject])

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

  const running = optimisticRunning ?? (activeProject?.running ?? false)

  return (
    <WindowChrome title={`Potts${activeProject ? ` — ${activeProject.name}` : ''}`}>
      <div className="app-shell">
        <Sidebar
          view={view}
          setView={setView}
          projects={projects.length > 0 ? projects : [DEMO_PROJECT]}
          activeProjectId={activeProjectId ?? DEMO_PROJECT.id}
          setActiveProjectId={handleSetActiveProject}
          runState={{ running, speed: 1 }}
          onToggleRun={handleToggleRun}
          sidebarLayout={sidebarLayout}
        />
        <main className="app-main">
          {issuesLoading && (
            <div className="content-loading-mask">
              <div className="content-loading-spinner" />
            </div>
          )}
          {view === 'projects' && (
            <ProjectsView
              projects={projects.length > 0 ? projects : [DEMO_PROJECT]}
              activeProjectId={activeProjectId ?? DEMO_PROJECT.id}
              onSelectProject={(id) => { handleSetActiveProject(id); setView('pipeline') }}
              issuesByProject={issuesByProject}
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
          {view === 'pipeline' && (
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
          {view === 'issues' && (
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
            />
          )}
          {view === 'review' && (
            <ReviewView
              project={activeProject}
              issue={reviewIssue || issues.find((i) => i.status === 'in-review' || i.status === 'review')}
              issues={issues}
              agents={agents}
            />
          )}
          {view === 'activity' && (
            <ActivityView activity={activityFeed} agents={agents} />
          )}
          {view === 'agents' && (
            <AgentsView agents={agents} issues={issues} projectId={activeProjectId} />
          )}
          {view === 'settings' && (
            <SettingsView project={activeProject} />
          )}

          {isDemoMode && (
            <div style={{
              position: 'absolute', bottom: 24, left: '50%', transform: 'translateX(-50%)',
              background: 'var(--text-1)', color: 'white', borderRadius: 999,
              padding: '8px 20px', fontSize: 12.5, display: 'flex', gap: 10, alignItems: 'center',
              boxShadow: 'var(--shadow-lg)', pointerEvents: 'none',
            }}>
              <Icon name="sparkle" size={14} />
              <span>Demo mode — configure <code style={{ opacity: 0.8 }}>potts.toml</code> with GITHUB_TOKEN to connect a real repo</span>
            </div>
          )}
        </main>
      </div>
    </WindowChrome>
  )
}
