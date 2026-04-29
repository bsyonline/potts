import { contextBridge, ipcRenderer } from 'electron'
import { IPC } from './ipc/ipc-types.js'
import type {
  ProjectInfo, IssueUI, TaskRecord, DiffData, ProjectSettings,
  AgentsConfig, AgentRoleConfig, AgentRole, TickEvent, AddProjectInput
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
