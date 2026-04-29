import { contextBridge, ipcRenderer } from 'electron'
import { IPC } from './ipc/ipc-types.js'
import type {
  ProjectInfo, IssueUI, TaskRecord, DiffData, ProjectSettings,
  AgentsConfig, AgentRoleConfig, AgentRole, TickEvent, AddProjectInput,
  AgentDefinitionUI, AgentDefinitionInput, PipelineStageConfigUI, SkillInfo
} from './ipc/ipc-types.js'

// Expose a typed `window.potts` API in the renderer (no nodeIntegration needed)
contextBridge.exposeInMainWorld('potts', {
  // ─── Requests ────────────────────────────────────────────────
  getProjects: (): Promise<ProjectInfo[]> =>
    ipcRenderer.invoke(IPC.GET_PROJECTS),

  getIssues: (projectId: string): Promise<IssueUI[]> =>
    ipcRenderer.invoke(IPC.GET_ISSUES, projectId),

  getTasks: (projectId: string, issueNumber?: number): Promise<TaskRecord[]> =>
    ipcRenderer.invoke(IPC.GET_TASKS, { projectId, issueNumber }),

  getDiff: (projectId: string, prNumber: number): Promise<DiffData | null> =>
    ipcRenderer.invoke(IPC.GET_DIFF, { projectId, prNumber }),

  getSettings: (projectId: string): Promise<ProjectSettings | null> =>
    ipcRenderer.invoke(IPC.GET_SETTINGS, projectId),

  updateSettings: (projectId: string, patch: Partial<ProjectSettings>): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke(IPC.UPDATE_SETTINGS, { projectId, patch }),

  /** @deprecated use listAgents / createAgent / updateAgent / deleteAgent */
  getAgents: (): Promise<AgentsConfig | null> =>
    ipcRenderer.invoke(IPC.GET_AGENTS),

  /** @deprecated */
  updateAgents: (
    role: 'default' | AgentRole,
    key: keyof AgentRoleConfig,
    value: string | undefined,
  ): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke(IPC.UPDATE_AGENTS, { role, key, value }),

  // ── Agent CRUD ─────────────────────────────────────────────
  listAgents: (projectId: string): Promise<AgentDefinitionUI[]> =>
    ipcRenderer.invoke(IPC.LIST_AGENTS, projectId),

  createAgent: (projectId: string, input: AgentDefinitionInput): Promise<AgentDefinitionUI> =>
    ipcRenderer.invoke(IPC.CREATE_AGENT, projectId, input),

  updateAgent: (projectId: string, id: number, patch: Partial<AgentDefinitionInput>): Promise<AgentDefinitionUI | null> =>
    ipcRenderer.invoke(IPC.UPDATE_AGENT, projectId, id, patch),

  deleteAgent: (projectId: string, id: number): Promise<boolean> =>
    ipcRenderer.invoke(IPC.DELETE_AGENT, projectId, id),

  // ── Pipeline config ────────────────────────────────────────
  getPipelineConfig: (projectId: string): Promise<PipelineStageConfigUI[]> =>
    ipcRenderer.invoke(IPC.GET_PIPELINE_CONFIG, projectId),

  setPipelineConfig: (projectId: string, stage: string, agentId: number | null, enabled?: boolean): Promise<{ ok: boolean }> =>
    ipcRenderer.invoke(IPC.SET_PIPELINE_CONFIG, projectId, stage, agentId, enabled),

  // ── Issue overrides ────────────────────────────────────────
  setIssueAgent: (projectId: string, issueNumber: number, stage: string, agentId: number): Promise<{ ok: boolean }> =>
    ipcRenderer.invoke(IPC.SET_ISSUE_AGENT, projectId, issueNumber, stage, agentId),

  deleteIssueAgent: (projectId: string, issueNumber: number, stage: string): Promise<boolean> =>
    ipcRenderer.invoke(IPC.DELETE_ISSUE_AGENT, projectId, issueNumber, stage),

  // ── Skills ─────────────────────────────────────────────────
  listSkills: (): Promise<SkillInfo[]> =>
    ipcRenderer.invoke(IPC.LIST_SKILLS),

  startProject: (projectId: string): Promise<{ running: boolean }> =>
    ipcRenderer.invoke(IPC.START_PROJECT, projectId),

  stopProject: (projectId: string): Promise<{ running: boolean }> =>
    ipcRenderer.invoke(IPC.STOP_PROJECT, projectId),

  addProject: (input: AddProjectInput): Promise<{ ok: boolean; projectId?: string; error?: string }> =>
    ipcRenderer.invoke(IPC.ADD_PROJECT, input),

  deleteProject: (projectId: string): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke(IPC.DELETE_PROJECT, projectId),

  triggerManualStep: (projectId: string, issueNumber: number): Promise<void> =>
    ipcRenderer.invoke(IPC.TRIGGER_MANUAL_STEP, { projectId, issueNumber }),

  windowControl: (action: 'close' | 'minimize' | 'maximize'): void =>
    ipcRenderer.send(IPC.WINDOW_CONTROL, action),

  // ─── Push subscriptions ───────────────────────────────────────
  onTick: (cb: (event: TickEvent) => void): (() => void) => {
    const listener = (_: unknown, event: TickEvent) => cb(event)
    ipcRenderer.on(IPC.TICK, listener)
    return () => ipcRenderer.removeListener(IPC.TICK, listener)
  },

  onStageChanged: (cb: (event: TickEvent) => void): (() => void) => {
    const listener = (_: unknown, event: TickEvent) => cb(event)
    ipcRenderer.on(IPC.STAGE_CHANGED, listener)
    return () => ipcRenderer.removeListener(IPC.STAGE_CHANGED, listener)
  },
})


// Expose a typed `window.potts` API in the renderer (no nodeIntegration needed)
contextBridge.exposeInMainWorld('potts', {
  // ─── Requests ────────────────────────────────────────────────
  getProjects: (): Promise<ProjectInfo[]> =>
    ipcRenderer.invoke(IPC.GET_PROJECTS),

  getIssues: (projectId: string): Promise<IssueUI[]> =>
    ipcRenderer.invoke(IPC.GET_ISSUES, projectId),

  getTasks: (projectId: string, issueNumber?: number): Promise<TaskRecord[]> =>
    ipcRenderer.invoke(IPC.GET_TASKS, { projectId, issueNumber }),

  getDiff: (projectId: string, prNumber: number): Promise<DiffData | null> =>
    ipcRenderer.invoke(IPC.GET_DIFF, { projectId, prNumber }),

  getSettings: (projectId: string): Promise<ProjectSettings | null> =>
    ipcRenderer.invoke(IPC.GET_SETTINGS, projectId),

  updateSettings: (projectId: string, patch: Partial<ProjectSettings>): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke(IPC.UPDATE_SETTINGS, { projectId, patch }),

  getAgents: (): Promise<AgentsConfig | null> =>
    ipcRenderer.invoke(IPC.GET_AGENTS),

  updateAgents: (
    role: 'default' | AgentRole,
    key: keyof AgentRoleConfig,
    value: string | undefined,
  ): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke(IPC.UPDATE_AGENTS, { role, key, value }),

  startProject: (projectId: string): Promise<{ running: boolean }> =>
    ipcRenderer.invoke(IPC.START_PROJECT, projectId),

  stopProject: (projectId: string): Promise<{ running: boolean }> =>
    ipcRenderer.invoke(IPC.STOP_PROJECT, projectId),

  addProject: (input: AddProjectInput): Promise<{ ok: boolean; projectId?: string; error?: string }> =>
    ipcRenderer.invoke(IPC.ADD_PROJECT, input),

  deleteProject: (projectId: string): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke(IPC.DELETE_PROJECT, projectId),

  triggerManualStep: (projectId: string, issueNumber: number): Promise<void> =>
    ipcRenderer.invoke(IPC.TRIGGER_MANUAL_STEP, { projectId, issueNumber }),

  windowControl: (action: 'close' | 'minimize' | 'maximize'): void =>
    ipcRenderer.send(IPC.WINDOW_CONTROL, action),

  // ─── Push subscriptions ───────────────────────────────────────
  onTick: (cb: (event: TickEvent) => void): (() => void) => {
    const listener = (_: unknown, event: TickEvent) => cb(event)
    ipcRenderer.on(IPC.TICK, listener)
    return () => ipcRenderer.removeListener(IPC.TICK, listener)
  },

  onStageChanged: (cb: (event: TickEvent) => void): (() => void) => {
    const listener = (_: unknown, event: TickEvent) => cb(event)
    ipcRenderer.on(IPC.STAGE_CHANGED, listener)
    return () => ipcRenderer.removeListener(IPC.STAGE_CHANGED, listener)
  },
})
