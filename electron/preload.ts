import { contextBridge, ipcRenderer } from 'electron'
import { IPC } from './ipc/ipc-types.js'
import type {
  ProjectInfo, IssueUI, TaskRecord, DiffData, ProjectSettings, GlobalSettings,
  ActivityRecord,
  AgentsConfig, AgentRoleConfig, AgentRole, TickEvent, AddProjectInput,
  AgentDefinitionUI, AgentDefinitionInput, PipelineStageConfigUI, IssueAgentOverrideUI, PipelineSkillStatus, InstallPipelineSkillInput, InstallPipelineSkillResult,
  SkillStatus, InstallSkillInput,
  CreateIssueInput, CreateIssueResult, AgentOutputEvent,
  BrainstormSession, BrainstormMessage, BrainstormPlan, IssueDraft,
  BrainstormChunkEvent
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
  getActivity: (projectId: string): Promise<ActivityRecord[]> =>
    ipcRenderer.invoke(IPC.GET_ACTIVITY, { projectId }),

  getDiff: (projectId: string, prNumber: number): Promise<DiffData | null> =>
    ipcRenderer.invoke(IPC.GET_DIFF, { projectId, prNumber }),

  getSettings: (projectId: string): Promise<ProjectSettings | null> =>
    ipcRenderer.invoke(IPC.GET_SETTINGS, projectId),

  updateSettings: (projectId: string, patch: Partial<ProjectSettings>): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke(IPC.UPDATE_SETTINGS, { projectId, patch }),

  getGlobalSettings: (): Promise<GlobalSettings> =>
    ipcRenderer.invoke(IPC.GET_GLOBAL_SETTINGS),

  updateGlobalSettings: (patch: Partial<GlobalSettings>): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke(IPC.UPDATE_GLOBAL_SETTINGS, patch),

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
  getIssueAgents: (projectId: string, issueNumber: number): Promise<IssueAgentOverrideUI[]> =>
    ipcRenderer.invoke(IPC.GET_ISSUE_AGENTS, projectId, issueNumber),

  setIssueAgent: (projectId: string, issueNumber: number, stage: string, agentId: number): Promise<{ ok: boolean }> =>
    ipcRenderer.invoke(IPC.SET_ISSUE_AGENT, projectId, issueNumber, stage, agentId),

  deleteIssueAgent: (projectId: string, issueNumber: number, stage: string): Promise<boolean> =>
    ipcRenderer.invoke(IPC.DELETE_ISSUE_AGENT, projectId, issueNumber, stage),

  // ── Agent stage default skills ──────────────────────────────
  getAgentStageDefaultSkill: (projectId: string, agentId: number, stage: string): Promise<string | null> =>
    ipcRenderer.invoke(IPC.GET_AGENT_STAGE_DEFAULT_SKILL, projectId, agentId, stage),

  setAgentStageDefaultSkill: (projectId: string, agentId: number, stage: string, skillPath: string): Promise<{ ok: boolean }> =>
    ipcRenderer.invoke(IPC.SET_AGENT_STAGE_DEFAULT_SKILL, projectId, agentId, stage, skillPath),

  deleteAgentStageDefaultSkill: (projectId: string, agentId: number, stage: string): Promise<boolean> =>
    ipcRenderer.invoke(IPC.DELETE_AGENT_STAGE_DEFAULT_SKILL, projectId, agentId, stage),

  getPipelineSkillsStatus: (): Promise<PipelineSkillStatus[]> =>
    ipcRenderer.invoke(IPC.GET_PIPELINE_SKILLS_STATUS),
  getAllSkillsStatus: (): Promise<SkillStatus[]> =>
    ipcRenderer.invoke(IPC.GET_ALL_SKILLS_STATUS),

  installPipelineSkill: (input: InstallPipelineSkillInput): Promise<InstallPipelineSkillResult> =>
    ipcRenderer.invoke(IPC.INSTALL_PIPELINE_SKILL, input),
  installSkill: (input: InstallSkillInput): Promise<InstallPipelineSkillResult> =>
    ipcRenderer.invoke(IPC.INSTALL_SKILL, input),
  getSkillBody: (skillName: string): Promise<string> =>
    ipcRenderer.invoke(IPC.GET_SKILL_BODY, skillName),

  startProject: (projectId: string): Promise<{ running: boolean }> =>
    ipcRenderer.invoke(IPC.START_PROJECT, projectId),

  stopProject: (projectId: string): Promise<{ running: boolean }> =>
    ipcRenderer.invoke(IPC.STOP_PROJECT, projectId),

  abortAgent: (projectId: string, issueNumber: number): Promise<{ ok: boolean }> =>
    ipcRenderer.invoke(IPC.ABORT_AGENT, projectId, issueNumber),

  addProject: (input: AddProjectInput): Promise<{ ok: boolean; projectId?: string; error?: string }> =>
    ipcRenderer.invoke(IPC.ADD_PROJECT, input),

  deleteProject: (projectId: string): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke(IPC.DELETE_PROJECT, projectId),

  triggerManualStep: (projectId: string, issueNumber: number, options?: { skillPath?: string }): Promise<void> =>
    ipcRenderer.invoke(IPC.TRIGGER_MANUAL_STEP, { projectId, issueNumber, options }),

  createIssue: (projectId: string, input: CreateIssueInput): Promise<CreateIssueResult> =>
    ipcRenderer.invoke(IPC.CREATE_ISSUE, { projectId, input }),

  closeIssue: (projectId: string, nodeId: string): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke(IPC.CLOSE_ISSUE, { projectId, nodeId }),


  getBrainstormSession: (projectId: string): Promise<{ session: BrainstormSession; messages: BrainstormMessage[]; latestPlan: BrainstormPlan | null }> =>
    ipcRenderer.invoke(IPC.GET_BRAINSTORM_SESSION, projectId),

  appendBrainstormMessage: (projectId: string, message: string): Promise<BrainstormMessage> =>
    ipcRenderer.invoke(IPC.APPEND_BRAINSTORM_MESSAGE, projectId, message),

  runBrainstormTurn: (projectId: string, sessionId: string): Promise<{ reply: string }> =>
    ipcRenderer.invoke(IPC.RUN_BRAINSTORM_TURN, projectId, sessionId),

  generatePlanFromBrainstorm: (projectId: string, sessionId: string): Promise<{ version: number; planMarkdown: string; draftCount: number }> =>
    ipcRenderer.invoke(IPC.GENERATE_PLAN_FROM_BRAINSTORM, projectId, sessionId),

  listIssueDrafts: (projectId: string, sessionId: string, planVersion: number): Promise<IssueDraft[]> =>
    ipcRenderer.invoke(IPC.LIST_ISSUE_DRAFTS, projectId, sessionId, planVersion),

  createIssuesFromDrafts: (projectId: string, drafts: Array<{ draftId: number; title: string; body: string; labels: string[] }>): Promise<Array<{ draftId: number; ok: boolean; issueNumber?: number; htmlUrl?: string; error?: string }>> =>
    ipcRenderer.invoke(IPC.CREATE_ISSUES_FROM_DRAFTS, projectId, drafts),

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

  onAgentOutput: (cb: (event: AgentOutputEvent) => void): (() => void) => {
    const listener = (_: unknown, event: AgentOutputEvent) => cb(event)
    ipcRenderer.on(IPC.AGENT_OUTPUT, listener)
    return () => ipcRenderer.removeListener(IPC.AGENT_OUTPUT, listener)
  },

  onBrainstormChunk: (cb: (event: BrainstormChunkEvent) => void): (() => void) => {
    const listener = (_: unknown, event: BrainstormChunkEvent) => cb(event)
    ipcRenderer.on(IPC.BRAINSTORM_CHUNK, listener)
    return () => ipcRenderer.removeListener(IPC.BRAINSTORM_CHUNK, listener)
  },
}) as const

// Augment the global namespace to include the potts API
declare global {
  interface Window {
    potts: {
      getProjects(): Promise<ProjectInfo[]>;
      getIssues(projectId: string): Promise<IssueUI[]>;
      getTasks(projectId: string, issueNumber?: number): Promise<TaskRecord[]>;
      getActivity(projectId: string): Promise<ActivityRecord[]>;
      getDiff(projectId: string, prNumber: number): Promise<DiffData | null>;
      getSettings(projectId: string): Promise<ProjectSettings | null>;
      updateSettings(projectId: string, patch: Partial<ProjectSettings>): Promise<{ ok: boolean; error?: string }>;
      getGlobalSettings(): Promise<GlobalSettings>;
      updateGlobalSettings(patch: Partial<GlobalSettings>): Promise<{ ok: boolean; error?: string }>;
      getAgents(): Promise<AgentsConfig | null>;
      updateAgents(role: 'default' | AgentRole, key: keyof AgentRoleConfig, value: string | undefined): Promise<{ ok: boolean; error?: string }>;
      listAgents(projectId: string): Promise<AgentDefinitionUI[]>;
      createAgent(projectId: string, input: AgentDefinitionInput): Promise<AgentDefinitionUI>;
      updateAgent(projectId: string, id: number, patch: Partial<AgentDefinitionInput>): Promise<AgentDefinitionUI | null>;
      deleteAgent(projectId: string, id: number): Promise<boolean>;
      getPipelineConfig(projectId: string): Promise<PipelineStageConfigUI[]>;
      setPipelineConfig(projectId: string, stage: string, agentId: number | null, enabled?: boolean): Promise<{ ok: boolean }>;
      getIssueAgents(projectId: string, issueNumber: number): Promise<IssueAgentOverrideUI[]>;
      setIssueAgent(projectId: string, issueNumber: number, stage: string, agentId: number): Promise<{ ok: boolean }>;
      deleteIssueAgent(projectId: string, issueNumber: number, stage: string): Promise<boolean>;
      getAgentStageDefaultSkill(projectId: string, agentId: number, stage: string): Promise<string | null>;
      setAgentStageDefaultSkill(projectId: string, agentId: number, stage: string, skillPath: string): Promise<{ ok: boolean }>;
      deleteAgentStageDefaultSkill(projectId: string, agentId: number, stage: string): Promise<boolean>;
      getPipelineSkillsStatus(): Promise<PipelineSkillStatus[]>;
      getAllSkillsStatus(): Promise<SkillStatus[]>;
      installPipelineSkill(input: InstallPipelineSkillInput): Promise<InstallPipelineSkillResult>;
      installSkill(input: InstallSkillInput): Promise<InstallPipelineSkillResult>;
      getSkillBody(skillName: string): Promise<string>;
      startProject(projectId: string): Promise<{ running: boolean }>;
      stopProject(projectId: string): Promise<{ running: boolean }>;
      abortAgent(projectId: string, issueNumber: number): Promise<{ ok: boolean }>;
      addProject(input: AddProjectInput): Promise<{ ok: boolean; projectId?: string; error?: string }>;
      deleteProject(projectId: string): Promise<{ ok: boolean; error?: string }>;
      triggerManualStep(projectId: string, issueNumber: number, options?: { skillPath?: string }): Promise<void>;
      createIssue(projectId: string, input: CreateIssueInput): Promise<CreateIssueResult>;
      closeIssue(projectId: string, nodeId: string): Promise<{ ok: boolean; error?: string }>;
      getBrainstormSession(projectId: string): Promise<{ session: BrainstormSession; messages: BrainstormMessage[]; latestPlan: BrainstormPlan | null }>;
      appendBrainstormMessage(projectId: string, message: string): Promise<BrainstormMessage>;
      runBrainstormTurn(projectId: string, sessionId: string): Promise<{ reply: string }>;
      generatePlanFromBrainstorm(projectId: string, sessionId: string): Promise<{ version: number; planMarkdown: string; draftCount: number }>;
      listIssueDrafts(projectId: string, sessionId: string, planVersion: number): Promise<IssueDraft[]>;
      createIssuesFromDrafts(projectId: string, drafts: Array<{ draftId: number; title: string; body: string; labels: string[] }>): Promise<Array<{ draftId: number; ok: boolean; issueNumber?: number; htmlUrl?: string; error?: string }>>;
      windowControl(action: 'close' | 'minimize' | 'maximize'): void;
      onTick(cb: (event: TickEvent) => void): () => void;
      onStageChanged(cb: (event: TickEvent) => void): () => void;
      onAgentOutput(cb: (event: AgentOutputEvent) => void): () => void;
      onBrainstormChunk(cb: (event: BrainstormChunkEvent) => void): () => void;
    };
  }
}
