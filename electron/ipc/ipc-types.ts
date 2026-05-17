// Shared IPC channel names and TypeScript types for main ↔ renderer communication.
// Imported by both electron/main.ts and electron/preload.ts (and via window.potts in renderer).

import type { AgentRole, PipelineStage } from '../../src/types.js'

// Re-export types from backend so they're available to renderer and IPC handlers
export type { AgentRole, PipelineStage }

export const IPC = {
  // Request/response (ipcMain.handle / ipcRenderer.invoke)
  GET_PROJECTS:      'potts:get-projects',
  GET_ISSUES:        'potts:get-issues',
  GET_TASKS:         'potts:get-tasks',
  GET_ACTIVITY:      'potts:get-activity',
  GET_DIFF:          'potts:get-diff',
  GET_SETTINGS:         'potts:get-settings',
  UPDATE_SETTINGS:      'potts:update-settings',
  GET_GLOBAL_SETTINGS:  'potts:get-global-settings',
  UPDATE_GLOBAL_SETTINGS: 'potts:update-global-settings',
  START_PROJECT:     'potts:start-project',
  STOP_PROJECT:      'potts:stop-project',
  WINDOW_CONTROL:    'potts:window-control',

  /** @deprecated use CREATE_AGENT / LIST_AGENTS / UPDATE_AGENT / DELETE_AGENT */
  GET_AGENTS:        'potts:get-agents',
  /** @deprecated use UPDATE_AGENT */
  UPDATE_AGENTS:     'potts:update-agents',

  // Agent CRUD
  LIST_AGENTS:       'potts:list-agents',
  CREATE_AGENT:      'potts:create-agent',
  UPDATE_AGENT:      'potts:update-agent',
  DELETE_AGENT:      'potts:delete-agent',

  // Pipeline config
  GET_PIPELINE_CONFIG: 'potts:get-pipeline-config',
  SET_PIPELINE_CONFIG: 'potts:set-pipeline-config',

  // Issue-level agent overrides
  GET_ISSUE_AGENTS:  'potts:get-issue-agents',
  SET_ISSUE_AGENT:   'potts:set-issue-agent',
  DELETE_ISSUE_AGENT: 'potts:delete-issue-agent',

  // Agent stage default skills
  GET_AGENT_STAGE_DEFAULT_SKILL: 'potts:get-agent-stage-default-skill',
  SET_AGENT_STAGE_DEFAULT_SKILL: 'potts:set-agent-stage-default-skill',
  DELETE_AGENT_STAGE_DEFAULT_SKILL: 'potts:delete-agent-stage-default-skill',
  GET_PIPELINE_SKILLS_STATUS: 'potts:get-pipeline-skills-status',
  GET_ALL_SKILLS_STATUS: 'potts:get-all-skills-status',
  INSTALL_PIPELINE_SKILL: 'potts:install-pipeline-skill',
  INSTALL_SKILL: 'potts:install-skill',
  GET_SKILL_BODY: 'potts:get-skill-body',

  ADD_PROJECT:       'potts:add-project',
  DELETE_PROJECT:    'potts:delete-project',
  TRIGGER_MANUAL_STEP: 'potts:trigger-manual-step',
  ABORT_AGENT:       'potts:abort-agent',
  CREATE_ISSUE:      'potts:create-issue',
  CLOSE_ISSUE:       'potts:close-issue',

  GET_BRAINSTORM_SESSION: 'potts:get-brainstorm-session',
  APPEND_BRAINSTORM_MESSAGE: 'potts:append-brainstorm-message',
  RUN_BRAINSTORM_TURN: 'potts:run-brainstorm-turn',
  GENERATE_PLAN_FROM_BRAINSTORM: 'potts:generate-plan-from-brainstorm',
  LIST_ISSUE_DRAFTS: 'potts:list-issue-drafts',
  CREATE_ISSUES_FROM_DRAFTS: 'potts:create-issues-from-drafts',

  // Push events (ipcMain → renderer via webContents.send)
  TICK:              'potts:tick',
  STAGE_CHANGED:     'potts:stage-changed',
  AGENT_OUTPUT:      'potts:agent-output',
  BRAINSTORM_CHUNK:  'potts:brainstorm-chunk',
} as const

export interface BrainstormChunkEvent {
  projectId: string
  sessionId: string
  chunk: string
  ts: number
}

// ─── Data shapes ────────────────────────────────────────────────

export interface ProjectInfo {
  id: string
  name: string
  org: string
  repo: string           // "owner/repo"
  description: string
  language: string
  defaultBranch: string
  color: string
  glyph: string
  running: boolean
  openIssues: number
  openPRs: number
  ciStatus: 'passing' | 'failing' | 'unknown'
  metrics: { mergedThisWeek: number; avgCycleHours: number; reviewIterations: number }
}

/** UI-facing issue shape — maps backend PipelineStage → simplified UI status */
export interface IssueUI {
  number: number
  nodeId: string
  title: string
  labels: string[]
  author: string
  body: string
  status: 'queued' | 'dev' | 'review' | 'in-review' | 'fixing' | 'blocked' | 'merged'
  pipelineStage: string   // raw backend stage string
  assignee: string | null
  reviewer: string | null
  pr: number | null
  branch: string | null
  filesChanged: number
  additions: number
  deletions: number
  createdAt: string
  mergedAt: string | null
  htmlUrl: string
  attempt: number
}

export interface DiffLine {
  kind: 'add' | 'del' | 'ctx'
  n: number
  text: string
}

export interface DiffHunk {
  header: string
  lines: DiffLine[]
}

export interface DiffFile {
  path: string
  additions: number
  deletions: number
  hunks: DiffHunk[]
}

export interface DiffData {
  pr: number
  files: DiffFile[]
}

export interface AgentOutputEvent {
  projectId: string
  issueNumber: number
  chunk: string
  ts: number
}

export interface TaskRecord {
  id: number
  issueNumber: number
  stage: string
  role: string
  status: 'running' | 'succeeded' | 'failed' | 'blocked'
  attempt: number
  signalType: string | null
  errorSummary: string | null
  startedAt: string | null
  finishedAt: string | null
}

export interface ActivityRecord {
  id: number
  issueNumber: number | null
  kind: string
  actor: string
  text: string
  ts: string
}

export interface GlobalSettings {
  githubToken: string   // masked on read: '••••••••' + last 4 chars
}

export interface ProjectSettings {
  maxReviewFixLoops: number
  pollIntervalMs: number
  agentIdleTimeoutMs: number
  agentMaxRetries: number
  baseBranch: string
  agentBackend: string
  agentModel: string
  githubOwner: string
  githubRepo: string
}

// ─── Create issue input ────────────────────────────────────────

export interface CreateIssueInput {
  title: string
  body?: string
  labels?: string[]
}

export interface CreateIssueResult {
  ok: boolean
  issue?: IssueUI
  error?: string
}

// ─── Add project input ─────────────────────────────────────────

export interface AddProjectInput {
  name?: string
  owner: string
  repo: string
  workspace: string
  baseBranch?: string
  backend?: string
  model?: string
}

// ─── Agent config ───────────────────────────────────────────────

/** @deprecated — kept for backward-compat with TOML-based agent config */
export const AGENT_ROLES = ['dev', 'review', 'fix'] as const
/** @deprecated — use AgentRole from src/types instead */
export type AgentRoleDeprecated = typeof AGENT_ROLES[number]

/** @deprecated */
export interface AgentRoleConfig {
  backend?: string
  model?: string
  command?: string
}

/** @deprecated */
export interface AgentsConfig {
  defaults: AgentRoleConfig
  roles: Partial<Record<AgentRoleDeprecated, AgentRoleConfig>>
}

// ─── New agent types ─────────────────────────────────────────────

export interface AgentDefinitionUI {
  id: number
  name: string
  role: AgentRole
  prompt: string | null
  backend: 'claude' | 'codex' | 'opencode'
  model: string | null
  skills: string[]
  createdAt: string
  updatedAt: string
}

export type AgentBackend = AgentDefinitionUI['backend']

export type AgentDefinitionInput = Omit<AgentDefinitionUI, 'id' | 'createdAt' | 'updatedAt'>

export interface PipelineStageConfigUI {
  stage: string
  agentId: number | null
  enabled: boolean
}

export interface IssueAgentOverrideUI {
  issueNumber: number
  stage: string
  agentId: number
}

export interface AgentStageDefaultSkillUI {
  agentId: number
  stage: string
  skillPath: string
}

export interface PipelineSkillStatus {
  stage: 'dev' | 'review' | 'fix'
  backend: 'claude' | 'codex' | 'opencode'
  skillName: string
  installed: boolean
  builtInPath: string
  builtInAvailable: boolean
  resolvedPath: string | null
  expectedPaths: string[]
  recommendedInstallPath: string | null
  recommendedInstallCommand: string | null
}

export interface SkillStatus {
  skillId: string
  stage: 'dev' | 'review' | 'fix' | null
  backend: 'claude' | 'codex' | 'opencode'
  skillName: string
  installed: boolean
  builtInPath: string
  builtInAvailable: boolean
  resolvedPath: string | null
  expectedPaths: string[]
  recommendedInstallPath: string | null
  recommendedInstallCommand: string | null
}

export interface InstallPipelineSkillInput {
  backend: 'claude' | 'codex' | 'opencode'
  stage: 'dev' | 'review' | 'fix'
}

export interface InstallSkillInput {
  backend: 'claude' | 'codex' | 'opencode'
  skillId: string
}

export interface InstallPipelineSkillResult {
  ok: boolean
  installedPath?: string
  error?: string
}

// ─── Push event payloads ─────────────────────────────────────────

export interface StageChangedEvent {
  projectId: string
  issueNumber: number
  from: string
  to: string
  ts: number
}

export interface TickEvent {
  projectId: string
  status: 'ok' | 'error'
  issueNumber?: number
  stage?: string
  nextStage?: string
  summary?: string
  error?: string
  ts: number
}


export interface BrainstormSession {
  projectId: string
  sessionId: string
  title: string
  createdAt: string
  updatedAt: string
  status: string
}

export interface BrainstormMessage {
  id: number
  sessionId: string
  role: 'user' | 'agent' | 'system'
  content: string
  ts: string
}

export interface BrainstormPlan {
  id: number
  sessionId: string
  version: number
  planMarkdown: string
  planJson: string | null
  ts: string
}

export interface IssueDraft {
  id: number
  sessionId: string
  planVersion: number
  idx: number
  title: string
  body: string
  labels: string[]
  priority: 'high' | 'medium' | 'low'
  ts: string
  githubIssueNumber?: number | null
  githubIssueUrl?: string | null
}
