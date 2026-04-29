// Simulation engine — drives the "live workflow" feel (demo/offline mode)
// Ported from ui/potts/simulation.jsx

import { useState, useEffect, useRef, useCallback } from 'react'
import type { IssueUI } from '../../electron/ipc/ipc-types'

export interface SimAgent {
  id: string
  name: string
  short?: string
  role: 'Scheduler' | 'Developer' | 'Reviewer'
  avatar: string
  color: string
  persona?: string
  model?: string
  busy: boolean
  workedOn?: number
  currentIssue?: number | null
}

const PHASE_STEPS = {
  dev: [
    { actor: 'dev',  text: (i: IssueUI) => `assigned #${i.number}`,                                  tick: 0.5 },
    { actor: 'dev',  text: (_i: IssueUI) => `reading issue and exploring repo`,                       tick: 1.0 },
    { actor: 'dev',  text: (i: IssueUI) => `created branch ${i.branch || `agent/issue-${i.number}`}`,tick: 0.8 },
    { actor: 'dev',  text: (_i: IssueUI) => `writing failing tests`,                                  tick: 1.2 },
    { actor: 'dev',  text: (_i: IssueUI) => `implementing fix`,                                       tick: 1.4 },
    { actor: 'dev',  text: (_i: IssueUI) => `running test suite locally`,                             tick: 1.0 },
    { actor: 'dev',  text: (i: IssueUI) => `pushing branch and opening PR #${i.pr || i.number + 176}`,tick: 0.6 },
    { actor: 'ci',   text: (_i: IssueUI) => `CI passed (1m 47s)`,                                     tick: 1.2 },
  ],
  review: [
    { actor: 'rev',  text: (i: IssueUI) => `reading PR #${i.pr || i.number + 176}`,  tick: 1.0 },
    { actor: 'rev',  text: (_i: IssueUI) => `checking test coverage`,                tick: 0.9 },
    { actor: 'rev',  text: (_i: IssueUI) => `inspecting diff for edge cases`,         tick: 1.1 },
    { actor: 'rev',  text: (_i: IssueUI) => `posting 2 inline comments`,              tick: 0.7 },
    { actor: 'rev',  text: (_i: IssueUI) => `requesting changes`,                     tick: 0.4 },
  ],
  fixing: [
    { actor: 'dev',  text: (_i: IssueUI) => `reading review comments`,   tick: 0.6 },
    { actor: 'dev',  text: (_i: IssueUI) => `tightening parsing logic`,  tick: 1.1 },
    { actor: 'dev',  text: (_i: IssueUI) => `addressing inline comments`,tick: 0.9 },
    { actor: 'dev',  text: (_i: IssueUI) => `pushing fix commits`,        tick: 0.5 },
    { actor: 'ci',   text: (_i: IssueUI) => `CI passed (1m 22s)`,         tick: 1.0 },
  ],
  reviewAgain: [
    { actor: 'rev',  text: (_i: IssueUI) => `re-reviewing changes`,                                  tick: 0.9 },
    { actor: 'rev',  text: (_i: IssueUI) => `marking comments resolved`,                             tick: 0.5 },
    { actor: 'rev',  text: (_i: IssueUI) => `approving PR`,                                          tick: 0.4 },
    { actor: 'rev',  text: (i: IssueUI) => `merging PR #${i.pr || i.number + 176} and closing #${i.number}`, tick: 0.6 },
  ],
} as const

type Phase = keyof typeof PHASE_STEPS
const PHASE_ORDER: Phase[] = ['dev', 'review', 'fixing', 'reviewAgain']

interface Runtime {
  phase: Phase
  stepIdx: number
  progress: number
  devId?: string
  revId?: string
}

export interface ActivityEvent {
  t: string
  kind: string
  actor: string
  issue?: number
  text: string
  _ts?: number
}

export function useSimulation(
  initialIssues: IssueUI[],
  agents: SimAgent[],
  { running, speed }: { running: boolean; speed: number }
) {
  const [issues, setIssues] = useState<IssueUI[]>(initialIssues)
  const [activity, setActivity] = useState<ActivityEvent[]>([])
  const [agentState, setAgentState] = useState<SimAgent[]>(() => agents.map((a) => ({ ...a })))

  const issuesRef = useRef(issues)
  useEffect(() => { issuesRef.current = issues }, [issues])
  const runtimes = useRef<Record<number, Runtime>>({})

  // Reset when initial issues change (project switch)
  useEffect(() => {
    setIssues(initialIssues)
    setActivity([])
    setAgentState(agents.map((a) => ({ ...a })))
    runtimes.current = {}
  }, [initialIssues])

  const pushActivity = useCallback((evt: Omit<ActivityEvent, 't' | '_ts'>) => {
    setActivity((prev) => [{ ...evt, t: 'just now', _ts: Date.now() }, ...prev].slice(0, 200))
  }, [])

  const setIssue = useCallback((number: number, patch: Partial<IssueUI>) => {
    setIssues((prev) => prev.map((i) => i.number === number ? { ...i, ...patch } : i))
  }, [])

  const setAgentBusy = useCallback((id: string | undefined, busy: boolean, issueNumber?: number) => {
    if (!id) return
    setAgentState((prev) => prev.map((a) => a.id === id ? { ...a, busy, currentIssue: busy ? issueNumber : null } : a))
  }, [])

  useEffect(() => {
    if (!running) return
    const intervalMs = 200

    const timer = setInterval(() => {
      // 1) Try to start queued issues
      setIssues((prev) => {
        const next = prev.map((x) => ({ ...x }))
        const busyDevs = new Set(
          Object.values(runtimes.current)
            .filter((r) => r.phase === 'dev' || r.phase === 'fixing')
            .map((r) => r.devId)
        )
        const freeDevs = agents.filter((a) => a.role === 'Developer' && !busyDevs.has(a.id))

        for (const issue of next) {
          if (issue.status === 'queued' && freeDevs.length > 0) {
            const dev = freeDevs.shift()!
            issue.assignee = dev.id
            issue.status = 'dev'
            issue.pr = issue.pr || issue.number + 176
            issue.branch = issue.branch || `agent/issue-${issue.number}`
            runtimes.current[issue.number] = { phase: 'dev', stepIdx: 0, progress: 0, devId: dev.id }
            setAgentBusy(dev.id, true, issue.number)
            pushActivity({ kind: 'assign', actor: 'scheduler', issue: issue.number, text: `assigned #${issue.number} to ${agents.find((a) => a.id === dev.id)?.short || dev.id}` })
            break
          }
        }
        return next
      })

      // 2) Advance running issues
      for (const [numStr, rt] of Object.entries(runtimes.current)) {
        const number = Number(numStr)
        const stepList = PHASE_STEPS[rt.phase] as readonly { actor: string; text: (i: IssueUI) => string; tick: number }[]
        const step = stepList[rt.stepIdx]
        if (!step) continue

        rt.progress += (intervalMs / 1000) / (step.tick * 2.0) * speed

        if (rt.progress >= 1) {
          const issueRef = issuesRef.current.find((p) => p.number === number) || ({ number } as IssueUI)
          const actorId = step.actor === 'dev' ? rt.devId : step.actor === 'rev' ? rt.revId : 'ci'
          const kind = step.actor === 'ci' ? 'ci' : (rt.phase === 'review' || rt.phase === 'reviewAgain' ? 'review' : 'commit')
          pushActivity({ kind, actor: actorId ?? 'system', issue: number, text: step.text(issueRef) })

          rt.stepIdx += 1
          rt.progress = 0

          if (rt.stepIdx >= stepList.length) {
            const orderIdx = PHASE_ORDER.indexOf(rt.phase)
            const nextPhase = PHASE_ORDER[orderIdx + 1]
            if (!nextPhase) {
              setIssue(number, { status: 'merged', mergedAt: 'just now' })
              setAgentBusy(rt.devId, false)
              if (rt.revId) setAgentBusy(rt.revId, false)
              pushActivity({ kind: 'merge', actor: rt.revId || 'scheduler', issue: number, text: `merged PR #${issueRef.pr} — closed #${number}` })
              delete runtimes.current[number]
            } else {
              if (nextPhase === 'review' || nextPhase === 'reviewAgain') {
                if (!rt.revId) {
                  const busyRevs = new Set(Object.values(runtimes.current).filter((r) => r.phase === 'review' || r.phase === 'reviewAgain').map((r) => r.revId))
                  const freeRev = agents.find((a) => a.role === 'Reviewer' && !busyRevs.has(a.id))
                  rt.revId = freeRev?.id || agents.find((a) => a.role === 'Reviewer')?.id
                  setAgentBusy(rt.revId, true, number)
                  pushActivity({ kind: 'assign', actor: 'scheduler', issue: number, text: `assigned review to ${agents.find((a) => a.id === rt.revId)?.short || rt.revId}` })
                }
                setIssue(number, { status: 'review', reviewer: rt.revId ?? null })
              } else if (nextPhase === 'fixing') {
                setIssue(number, { status: 'fixing' })
              }
              rt.phase = nextPhase
              rt.stepIdx = 0
              rt.progress = 0
            }
          }
        }
      }
    }, intervalMs)

    return () => clearInterval(timer)
  }, [running, speed, agents, pushActivity, setIssue, setAgentBusy])

  const totalProgress = (issueNumber: number): number | null => {
    const rt = runtimes.current[issueNumber]
    if (!rt) return null
    const total = PHASE_ORDER.reduce((acc, p) => acc + PHASE_STEPS[p].length, 0)
    let done = 0
    for (let i = 0; i < PHASE_ORDER.indexOf(rt.phase); i++) done += PHASE_STEPS[PHASE_ORDER[i]].length
    done += rt.stepIdx + rt.progress
    return Math.min(1, done / total)
  }

  const currentStepText = (issueNumber: number): { text: string; actor: string; progress: number; phase: Phase } | null => {
    const rt = runtimes.current[issueNumber]
    if (!rt) return null
    const step = (PHASE_STEPS[rt.phase] as readonly { actor: string; text: (i: IssueUI) => string; tick: number }[])[rt.stepIdx]
    if (!step) return null
    const issue = issuesRef.current.find((p) => p.number === issueNumber) || ({ number: issueNumber } as IssueUI)
    return { text: step.text(issue), actor: step.actor, progress: rt.progress, phase: rt.phase }
  }

  return { issues, activity, agentState, totalProgress, currentStepText }
}
