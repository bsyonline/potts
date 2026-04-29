import { useState, useEffect, useCallback } from 'react'
import type {
  ProjectInfo, IssueUI, TaskRecord, DiffData, ProjectSettings,
  AgentsConfig, AgentRoleConfig, AgentRole, AddProjectInput,
  AgentDefinitionUI, AgentDefinitionInput, PipelineStageConfigUI, SkillInfo
} from '../../electron/ipc/ipc-types'

// Type declaration for the window.potts API exposed by preload
declare global {
  interface Window {
    potts: {
      getProjects: () => Promise<ProjectInfo[]>
      getIssues: (projectId: string) => Promise<IssueUI[]>
      getTasks: (projectId: string, issueNumber?: number) => Promise<TaskRecord[]>
      getDiff: (projectId: string, prNumber: number) => Promise<DiffData | null>
      getSettings: (projectId: string) => Promise<ProjectSettings | null>
      updateSettings: (projectId: string, patch: Partial<ProjectSettings>) => Promise<{ ok: boolean; error?: string }>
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
      setIssueAgent: (projectId: string, issueNumber: number, stage: string, agentId: number) => Promise<{ ok: boolean }>
      deleteIssueAgent: (projectId: string, issueNumber: number, stage: string) => Promise<boolean>
      listSkills: () => Promise<SkillInfo[]>
      startProject: (projectId: string) => Promise<{ running: boolean }>
      stopProject: (projectId: string) => Promise<{ running: boolean }>
      addProject: (input: AddProjectInput) => Promise<{ ok: boolean; projectId?: string; error?: string }>
      deleteProject: (projectId: string) => Promise<{ ok: boolean; error?: string }>
      triggerManualStep: (projectId: string, issueNumber: number) => Promise<void>
      windowControl: (action: 'close' | 'minimize' | 'maximize') => void
      onTick: (cb: (event: import('../../electron/ipc/ipc-types').TickEvent) => void) => () => void
      onStageChanged: (cb: (event: import('../../electron/ipc/ipc-types').TickEvent) => void) => () => void
    }
  }
}

/** True when running inside Electron (window.potts is available) */
export const isElectron = typeof window !== 'undefined' && !!window.potts

export function useProjects() {
  const [projects, setProjects] = useState<ProjectInfo[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!isElectron) { setLoading(false); return }
    try {
      const data = await window.potts.getProjects()
      setProjects(data)
      setError(null)
    } catch (e) {
      setError(String(e))
    } finally {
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

  return { issues, loading, error, lastSynced, reload: load }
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

export function useSkills() {
  const [skills, setSkills] = useState<SkillInfo[]>([])

  useEffect(() => {
    if (!isElectron) return
    window.potts.listSkills().then(setSkills).catch(() => {})
  }, [])

  return skills
}

