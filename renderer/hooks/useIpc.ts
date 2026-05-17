import { useState, useEffect, useCallback, useRef } from 'react'
import type {
  ProjectInfo, IssueUI, TaskRecord, DiffData, ProjectSettings, GlobalSettings,
  ActivityRecord,
  AgentsConfig, AgentRoleConfig, AgentRole, AddProjectInput,
  AgentDefinitionUI, AgentDefinitionInput, PipelineStageConfigUI, IssueAgentOverrideUI, PipelineSkillStatus, InstallPipelineSkillInput, InstallPipelineSkillResult, AgentOutputEvent, SkillStatus, InstallSkillInput,
  StageChangedEvent, CreateIssueInput, CreateIssueResult,
  BrainstormSession, BrainstormMessage, BrainstormPlan, IssueDraft
} from '../../electron/ipc/ipc-types'

// Type declaration for the window.potts API exposed by preload
declare global {
  interface Window {
    potts: {
      getProjects: () => Promise<ProjectInfo[]>
      getIssues: (projectId: string) => Promise<IssueUI[]>
      getTasks: (projectId: string, issueNumber?: number) => Promise<TaskRecord[]>
      getActivity: (projectId: string) => Promise<ActivityRecord[]>
      getDiff: (projectId: string, prNumber: number) => Promise<DiffData | null>
      getSettings: (projectId: string) => Promise<ProjectSettings | null>
      updateSettings: (projectId: string, patch: Partial<ProjectSettings>) => Promise<{ ok: boolean; error?: string }>
      getGlobalSettings: () => Promise<GlobalSettings>
      updateGlobalSettings: (patch: Partial<GlobalSettings>) => Promise<{ ok: boolean; error?: string }>
      /** @deprecated */
      getAgents: () => Promise<AgentsConfig | null>
      /** @deprecated */
      updateAgents: (role: 'default' | AgentRole, key: keyof AgentRoleConfig, value: string | undefined) => Promise<{ ok: boolean; error?: string }>
      listAgents: (projectId: string) => Promise<AgentDefinitionUI[]>
      createAgent: (projectId: string, input: AgentDefinitionInput) => Promise<AgentDefinitionUI>
      updateAgent: (projectId: string, id: number, patch: Partial<AgentDefinitionInput>) => Promise<AgentDefinitionUI | null>
      deleteAgent: (projectId: string, id: number) => Promise<boolean>
      getPipelineConfig: (projectId: string) => Promise<PipelineStageConfigUI[]>
      setPipelineConfig: (projectId: string, stage: string, agentId: number | null, enabled?: boolean) => Promise<{ ok: boolean }>
      getIssueAgents: (projectId: string, issueNumber: number) => Promise<IssueAgentOverrideUI[]>
      setIssueAgent: (projectId: string, issueNumber: number, stage: string, agentId: number) => Promise<{ ok: boolean }>
      deleteIssueAgent: (projectId: string, issueNumber: number, stage: string) => Promise<boolean>
      getAgentStageDefaultSkill: (projectId: string, agentId: number, stage: string) => Promise<string | null>
      setAgentStageDefaultSkill: (projectId: string, agentId: number, stage: string, skillPath: string) => Promise<{ ok: boolean }>
      deleteAgentStageDefaultSkill: (projectId: string, agentId: number, stage: string) => Promise<boolean>
      getPipelineSkillsStatus: () => Promise<PipelineSkillStatus[]>
      getAllSkillsStatus: () => Promise<SkillStatus[]>
      installPipelineSkill: (input: InstallPipelineSkillInput) => Promise<InstallPipelineSkillResult>
      installSkill: (input: InstallSkillInput) => Promise<InstallPipelineSkillResult>
      getSkillBody: (skillName: string) => Promise<string>
      startProject: (projectId: string) => Promise<{ running: boolean }>
      stopProject: (projectId: string) => Promise<{ running: boolean }>
      abortAgent: (projectId: string, issueNumber: number) => Promise<{ ok: boolean }>
      addProject: (input: AddProjectInput) => Promise<{ ok: boolean; projectId?: string; error?: string }>
      deleteProject: (projectId: string) => Promise<{ ok: boolean; error?: string }>
      triggerManualStep: (projectId: string, issueNumber: number, options?: { skillPath?: string }) => Promise<void>
      createIssue: (projectId: string, input: CreateIssueInput) => Promise<CreateIssueResult>
      closeIssue: (projectId: string, nodeId: string) => Promise<{ ok: boolean; error?: string }>
      getBrainstormSession: (projectId: string) => Promise<{ session: BrainstormSession; messages: BrainstormMessage[]; latestPlan: BrainstormPlan | null }>
      appendBrainstormMessage: (projectId: string, message: string) => Promise<BrainstormMessage>
      runBrainstormTurn: (projectId: string, sessionId: string) => Promise<{ reply: string }>
      generatePlanFromBrainstorm: (projectId: string, sessionId: string) => Promise<{ version: number; planMarkdown: string; draftCount: number }>
      listIssueDrafts: (projectId: string, sessionId: string, planVersion: number) => Promise<IssueDraft[]>
      createIssuesFromDrafts: (projectId: string, drafts: Array<{ draftId: number; title: string; body: string; labels: string[] }>) => Promise<Array<{ draftId: number; ok: boolean; issueNumber?: number; htmlUrl?: string; error?: string }>>
      windowControl: (action: 'close' | 'minimize' | 'maximize') => void
      onTick: (cb: (event: import('../../electron/ipc/ipc-types').TickEvent) => void) => () => void
      onStageChanged: (cb: (event: StageChangedEvent) => void) => () => void
      onAgentOutput: (cb: (event: AgentOutputEvent) => void) => () => void
    }
  }
}

/** True when running inside Electron (window.potts is available) */
export const isElectron = typeof window !== 'undefined' && !!window.potts

function toUiStatus(stage: string): IssueUI['status'] {
  if (!stage || stage === 'todo') return 'queued'
  if (stage === 'done') return 'merged'
  if (stage === 'blocked') return 'blocked'
  if (stage === 'dev' || stage === 'in_dev') return 'dev'
  if (stage === 'review' || stage.startsWith('review')) return 'review'
  if (stage === 'fix' || stage.startsWith('fix') || stage.startsWith('fixing')) return 'fixing'
  if (stage === 'brainstorm' || stage === 'design' || stage === 'plan') return 'dev'
  return 'queued'
}

export function useProjects() {
  const [projects, setProjects] = useState<ProjectInfo[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const latestLoadIdRef = useRef(0)

  const load = useCallback(async () => {
    if (!isElectron) { setLoading(false); return }
    const loadId = ++latestLoadIdRef.current
    try {
      const data = await window.potts.getProjects()
      if (loadId !== latestLoadIdRef.current) return
      setProjects(data)
      setError(null)
    } catch (e) {
      if (loadId !== latestLoadIdRef.current) return
      setError(String(e))
    } finally {
      if (loadId !== latestLoadIdRef.current) return
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  return { projects, loading, error, reload: load }
}

export function useIssues(projectId: string | null) {
  const [issues, setIssues] = useState<IssueUI[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [lastSynced, setLastSynced] = useState<Date | null>(null)

  // Clear stale issues immediately when project changes
  useEffect(() => {
    setIssues([])
    setError(null)
    setLastSynced(null)
  }, [projectId])

  const load = useCallback(async () => {
    if (!isElectron || !projectId) return
    setLoading(true)
    try {
      const data = await window.potts.getIssues(projectId)
      setIssues(data)
      setError(null)
      setLastSynced(new Date())
    } catch (e) {
      setError(String(e))
    } finally {
      setLoading(false)
    }
  }, [projectId])

  useEffect(() => { load() }, [load])

  const addIssue = useCallback((issue: IssueUI) => {
    setIssues(prev => [issue, ...prev])
  }, [])

  const removeIssue = useCallback((issueNumber: number) => {
    setIssues(prev => prev.filter(i => i.number !== issueNumber))
  }, [])

  const updateIssueStage = useCallback((issueNumber: number, toStage: string) => {
    setIssues(prev => prev.map(i =>
      i.number === issueNumber
        ? { ...i, pipelineStage: toStage, status: toUiStatus(toStage) }
        : i
    ))
  }, [])

  return { issues, loading, error, lastSynced, reload: load, addIssue, removeIssue, updateIssueStage }
}

export function useAddProject() {
  const [loading, setLoading] = useState(false)

  const addProject = useCallback(async (input: AddProjectInput): Promise<{ ok: boolean; projectId?: string; error?: string }> => {
    if (!isElectron) return { ok: false, error: 'Not running in Electron' }
    setLoading(true)
    try {
      return await window.potts.addProject(input)
    } finally {
      setLoading(false)
    }
  }, [])

  return { addProject, loading }
}

export function useDeleteProject() {
  const [loading, setLoading] = useState(false)

  const deleteProject = useCallback(async (projectId: string): Promise<{ ok: boolean; error?: string }> => {
    if (!isElectron) return { ok: false, error: 'Not running in Electron' }
    setLoading(true)
    try {
      return await window.potts.deleteProject(projectId)
    } finally {
      setLoading(false)
    }
  }, [])

  return { deleteProject, loading }
}

export function useDiff(projectId: string | null, prNumber: number | null) {
  const [diff, setDiff] = useState<DiffData | null>(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!isElectron || !projectId || !prNumber) return
    setLoading(true)
    window.potts.getDiff(projectId, prNumber)
      .then(setDiff)
      .catch(() => setDiff(null))
      .finally(() => setLoading(false))
  }, [projectId, prNumber])

  return { diff, loading }
}

export function useSettings(projectId: string | null) {
  const [settings, setSettings] = useState<ProjectSettings | null>(null)

  const load = useCallback(async () => {
    if (!isElectron || !projectId) return
    const data = await window.potts.getSettings(projectId).catch(() => null)
    if (data) setSettings(data)
  }, [projectId])

  useEffect(() => { load() }, [load])

  const update = useCallback(async (patch: Partial<ProjectSettings>) => {
    if (!isElectron || !projectId) return { ok: false }
    const result = await window.potts.updateSettings(projectId, patch)
    if (result.ok) {
      // Re-fetch from server so we get the value that was actually written to disk
      load()
    }
    return result
  }, [projectId, load])

  return { settings, update, reload: load }
}

export function useGlobalSettings() {
  const [settings, setSettings] = useState<GlobalSettings | null>(null)

  const load = useCallback(async () => {
    if (!isElectron) return
    const data = await window.potts.getGlobalSettings().catch(() => null)
    if (data) setSettings(data)
  }, [])

  useEffect(() => { load() }, [load])

  const update = useCallback(async (patch: Partial<GlobalSettings>) => {
    if (!isElectron) return { ok: false }
    const result = await window.potts.updateGlobalSettings(patch)
    if (result.ok) load()
    return result
  }, [load])

  return { settings, update }
}

export function useAgents() {
  const [agents, setAgents] = useState<AgentsConfig | null>(null)
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    if (!isElectron) return
    const data = await window.potts.getAgents().catch(() => null)
    setAgents(data)
  }, [])

  useEffect(() => { load() }, [load])

  const update = useCallback(
    async (role: 'default' | AgentRole, key: keyof AgentRoleConfig, value: string | undefined) => {
      if (!isElectron) return { ok: false }
      setSaving(true)
      const result = await window.potts.updateAgents(role, key, value).catch(
        (e) => ({ ok: false, error: String(e) })
      )
      if (result.ok) {
        // Optimistically update local state
        setAgents((prev) => {
          if (!prev) return prev
          if (role === 'default') {
            return { ...prev, defaults: { ...prev.defaults, [key]: value } }
          }
          return {
            ...prev,
            roles: {
              ...prev.roles,
              [role]: { ...prev.roles[role], [key]: value },
            },
          }
        })
      }
      setSaving(false)
      return result
    },
    [],
  )

  return { agents, saving, reload: load, update }
}

export function useAgentStore(projectId: string | null) {
  const [agents, setAgents] = useState<AgentDefinitionUI[]>([])
  const [loading, setLoading] = useState(false)

  const load = useCallback(async () => {
    if (!isElectron || !projectId) return
    setLoading(true)
    try { setAgents(await window.potts.listAgents(projectId)) }
    catch { /* ignore */ }
    finally { setLoading(false) }
  }, [projectId])

  useEffect(() => { load() }, [load])

  const create = useCallback(async (input: AgentDefinitionInput) => {
    if (!isElectron || !projectId) return null
    const agent = await window.potts.createAgent(projectId, input)
    setAgents((prev) => [...prev, agent])
    return agent
  }, [projectId])

  const update = useCallback(async (id: number, patch: Partial<AgentDefinitionInput>) => {
    if (!isElectron || !projectId) return null
    const agent = await window.potts.updateAgent(projectId, id, patch)
    if (agent) setAgents((prev) => prev.map((a) => a.id === id ? agent : a))
    return agent
  }, [projectId])

  const remove = useCallback(async (id: number) => {
    if (!isElectron || !projectId) return false
    const ok = await window.potts.deleteAgent(projectId, id)
    if (ok) setAgents((prev) => prev.filter((a) => a.id !== id))
    return ok
  }, [projectId])

  return { agents, loading, reload: load, create, update, remove }
}

export function usePipelineConfig(projectId: string | null) {
  const [config, setConfig] = useState<PipelineStageConfigUI[]>([])

  const load = useCallback(async () => {
    if (!isElectron || !projectId) return
    const data = await window.potts.getPipelineConfig(projectId).catch(() => [])
    setConfig(data)
  }, [projectId])

  useEffect(() => { load() }, [load])

  const set = useCallback(async (stage: string, agentId: number | null, enabled?: boolean) => {
    if (!isElectron || !projectId) return
    await window.potts.setPipelineConfig(projectId, stage, agentId, enabled)
    load()
  }, [projectId, load])

  return { config, reload: load, set }
}

export function useIssueAgentOverrides(projectId: string | null, issueNumber: number | null) {
  const [overrides, setOverrides] = useState<IssueAgentOverrideUI[]>([])

  const load = useCallback(async () => {
    if (!isElectron || !projectId || issueNumber == null) {
      setOverrides([])
      return
    }
    const data = await window.potts.getIssueAgents(projectId, issueNumber).catch(() => [])
    setOverrides(data)
  }, [projectId, issueNumber])

  useEffect(() => { load() }, [load])

  return { overrides, reload: load }
}

export function useAgentStageDefaultSkill(projectId: string | null, agentId: number | null, stage: string) {
  const [skillPath, setSkillPath] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!isElectron || !projectId || agentId == null) {
      setSkillPath(null)
      return
    }
    const value = await window.potts.getAgentStageDefaultSkill(projectId, agentId, stage).catch(() => null)
    setSkillPath(value)
  }, [projectId, agentId, stage])

  useEffect(() => { load() }, [load])

  const set = useCallback(async (next: string | null) => {
    if (!isElectron || !projectId || agentId == null) return
    if (next) {
      await window.potts.setAgentStageDefaultSkill(projectId, agentId, stage, next)
    } else {
      await window.potts.deleteAgentStageDefaultSkill(projectId, agentId, stage)
    }
    await load()
  }, [projectId, agentId, stage, load])

  return { skillPath, set, reload: load }
}

export function usePipelineSkillsStatus() {
  const [rows, setRows] = useState<PipelineSkillStatus[]>([])
  const [loading, setLoading] = useState(false)

  const load = useCallback(async () => {
    if (!isElectron) return
    setLoading(true)
    try {
      const data = await window.potts.getPipelineSkillsStatus().catch(() => [])
      setRows(data)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  const install = useCallback(async (input: InstallPipelineSkillInput) => {
    if (!isElectron) return { ok: false, error: 'Not running in Electron' }
    const result = await window.potts.installPipelineSkill(input)
    await load()
    return result
  }, [load])

  return { rows, loading, reload: load, install }
}

export function useAllSkillsStatus() {
  const [rows, setRows] = useState<SkillStatus[]>([])
  const [loading, setLoading] = useState(false)

  const load = useCallback(async () => {
    if (!isElectron) return
    setLoading(true)
    try {
      const data = await window.potts.getAllSkillsStatus().catch(() => [])
      setRows(data)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  const install = useCallback(async (input: InstallSkillInput) => {
    if (!isElectron) return { ok: false, error: 'Not running in Electron' }
    const result = await window.potts.installSkill(input)
    await load()
    return result
  }, [load])

  return { rows, loading, reload: load, install }
}

export function useSkillBody(skillName: string | null) {
  const [body, setBody] = useState('')
  const [loading, setLoading] = useState(false)

  const load = useCallback(async () => {
    if (!isElectron || !skillName) {
      setBody('')
      return
    }
    setLoading(true)
    try {
      const data = await window.potts.getSkillBody(skillName).catch(() => '')
      setBody(data)
    } finally {
      setLoading(false)
    }
  }, [skillName])

  useEffect(() => { load() }, [load])
  return { body, loading, reload: load }
}

const AGENT_ABORT_SENTINEL = '[potts:agent-aborted]'

// Strip ANSI escape codes for plain-text display
function stripAnsi(str: string): string {
  // eslint-disable-next-line no-control-regex
  return str.replace(/\x1b\[[0-9;]*[mGKHF]/g, '').replace(/\x1b\].*?\x07/g, '')
}

/** Accumulates live agent stdout/stderr chunks for a specific issue. */
export function useAgentLog(projectId: string | null, issueNumber: number | null) {
  const [lines, setLines] = useState<string[]>([])
  const [running, setRunning] = useState(false)

  useEffect(() => {
    if (!isElectron || !projectId || issueNumber == null) return
    setLines([])
    setRunning(false)

    if (typeof window.potts.onAgentOutput !== 'function') return
    const unsub = window.potts.onAgentOutput((event) => {
      if (event.projectId !== projectId || event.issueNumber !== issueNumber) return
      if (event.chunk === AGENT_ABORT_SENTINEL) {
        setRunning(false)
        return
      }
      const text = stripAnsi(event.chunk)
      if (!text) return
      setRunning(true)
      setLines((prev) => {
        const combined = (prev.length > 0 ? prev[prev.length - 1] : '') + text
        const split = combined.split('\n')
        return [...prev.slice(0, -1), ...split]
      })
    })

    const unsubStage = window.potts.onStageChanged((event) => {
      if (event.projectId !== projectId) return
      if (event.issueNumber !== issueNumber) return
      setRunning(false)
    })

    return () => { unsub(); unsubStage() }
  }, [projectId, issueNumber])

  return { lines, running }
}
