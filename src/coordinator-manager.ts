import { Coordinator } from './coordinator.js'
import type { AppConfig } from './config.js'
import { loadAllProjects } from './config.js'
import { TaskStore } from './storage/task-store.js'
import { AgentStore } from './storage/agent-store.js'
import type { ProjectSettingsOverride } from './storage/agent-store.js'
import { join } from 'node:path'
import { existsSync, readFileSync } from 'node:fs'
import { parse as parseToml } from 'smol-toml'
import type { AgentRole } from './types.js'

// ─── TOML migration helper ────────────────────────────────────────────────────

const TOML_ROLE_TO_AGENT_ROLE: Record<string, AgentRole> = {
  dev:    'developer',
  review: 'reviewer',
  fix:    'fixer',
}

type StageSkillMap = {
  brainstorm: string[]
  dev: string[]
  plan: string[]
  review: string[]
  fix: string[]
}

function pipelineSkillMap(skillsDir: string): StageSkillMap {
  return {
    brainstorm: [join(skillsDir, 'brainstorming-pipeline', 'SKILL.md')],
    dev: [
      join(skillsDir, 'test-driven-development-pipeline', 'SKILL.md'),
      join(skillsDir, 'finishing-a-development-branch-pipeline', 'SKILL.md'),
    ],
    plan: [join(skillsDir, 'writing-plans-pipeline', 'SKILL.md')],
    review: [join(skillsDir, 'requesting-code-review-pipeline', 'SKILL.md')],
    fix: [
      join(skillsDir, 'receiving-code-review-pipeline', 'SKILL.md'),
      join(skillsDir, 'systematic-debugging-pipeline', 'SKILL.md'),
    ],
  }
}

export function ensurePipelineStageSkills(agentStore: AgentStore, skillsDir: string): void {
  const map = pipelineSkillMap(skillsDir)
  const agents = agentStore.listAgents()

  for (const agent of agents) {
    const desiredStages: Array<keyof StageSkillMap> = []

    if (agent.role === 'brainstormer') desiredStages.push('brainstorm')
    if (agent.role === 'developer') desiredStages.push('dev', 'fix')
    if (agent.role === 'planner') desiredStages.push('plan')
    if (agent.role === 'reviewer') desiredStages.push('review')
    if (agent.role === 'fixer') desiredStages.push('fix')

    if (desiredStages.length === 0) continue

    const nextSkills = [...agent.skills]
    let changedSkills = false

    for (const stage of desiredStages) {
      const skillPaths = map[stage].filter((skillPath) => existsSync(skillPath))
      if (skillPaths.length === 0) continue

      for (const skillPath of skillPaths) {
        if (!nextSkills.includes(skillPath)) {
          nextSkills.push(skillPath)
          changedSkills = true
        }
      }

      const currentDefault = agentStore.getAgentStageDefaultSkill(agent.id, stage)
      if (!currentDefault || !existsSync(currentDefault)) {
        agentStore.setAgentStageDefaultSkill(agent.id, stage, skillPaths[0]!)
      }
    }

    if (changedSkills) {
      agentStore.updateAgent(agent.id, { skills: nextSkills })
    }
  }
}

function migrateTomlAgents(agentStore: AgentStore, tomlPath: string): void {
  // Idempotent — skip if agents already exist
  if (agentStore.listAgents().length > 0) return

  let toml: Record<string, unknown>
  try {
    toml = parseToml(readFileSync(tomlPath, 'utf8')) as Record<string, unknown>
  } catch {
    // potts.toml missing or unparseable — nothing to migrate
    return
  }

  const agentSection = (toml.agent ?? {}) as Record<string, unknown>
  // Create per-role agents from [agent.<role>] sections
  for (const [tomlRole, agentRole] of Object.entries(TOML_ROLE_TO_AGENT_ROLE)) {
    const section = agentSection[tomlRole] as Record<string, unknown> | undefined
    if (!section) continue
    const backend = section.backend as string | undefined
    const model = section.model as string | undefined
    const cmd = section.command as string | undefined
    if (!cmd && !backend && !model) continue // only migrate entries with overrides
    const name = `${tomlRole}-agent`
    agentStore.createAgent({
      name,
      role: agentRole,
      prompt: null,
      backend: (backend as any) ?? 'claude',
      model: model ?? null,
      skills: [],
    })
  }
}

export interface ProjectConfig extends AppConfig {
  id: string
  name: string
  description?: string
  language?: string
  color?: string
  glyph?: string
}

export type CoordinatorEvent =
  | { type: 'tick-ok'; issueNumber?: number; stage?: string }
  | { type: 'stage-changed'; issueNumber: number; from: string; to: string; summary?: string }
  | { type: 'agent-output'; issueNumber: number; chunk: string }
  | { type: 'error'; error: string; issueNumber?: number }

type EventCallback = (projectId: string, event: CoordinatorEvent) => void

interface ProjectEntry {
  config: ProjectConfig
  coordinator: Coordinator
  taskStore: TaskStore
  agentStore: AgentStore
  timer?: ReturnType<typeof setInterval>
  running: boolean
  ticking: boolean   // prevents overlapping tick executions
  manualBusy: boolean
}

function applyProjectSettingsOverride(config: ProjectConfig, override: ProjectSettingsOverride): void {
  if (override.maxReviewFixLoops != null) config.maxReviewFixLoops = override.maxReviewFixLoops
  if (override.pollIntervalMs != null) config.pollIntervalMs = override.pollIntervalMs
  if (override.agentIdleTimeoutMs != null) config.agentIdleTimeoutMs = override.agentIdleTimeoutMs
  if (override.agentMaxRetries != null) config.agentMaxRetries = override.agentMaxRetries
  if (override.baseBranch) config.baseBranch = override.baseBranch
  if (override.agentBackend) config.agentBackend = override.agentBackend as ProjectConfig['agentBackend']
  if (override.agentModel != null) config.agentModel = override.agentModel
}

export class CoordinatorManager {
  private readonly entries = new Map<string, ProjectEntry>()
  private readonly callbacks: EventCallback[] = []

  constructor(private readonly projects: ProjectConfig[]) {
    const tomlPath = join(process.cwd(), 'potts.toml')
    for (const p of projects) {
      const taskStore = new TaskStore(p.coordinatorDbPath, p.id)
      const agentStore = new AgentStore(p.coordinatorDbPath, p.id)
      applyProjectSettingsOverride(p, agentStore.getProjectSettings())
      migrateTomlAgents(agentStore, tomlPath)
      ensurePipelineStageSkills(agentStore, p.skillsDir)
      const coordinator = new Coordinator(p, agentStore, (event) => {
        this.emit(p.id, event)
      }, p.id)
      this.entries.set(p.id, { config: p, coordinator, taskStore, agentStore, running: false, ticking: false, manualBusy: false })
    }
  }

  start(): void {
    for (const [id] of this.entries) {
      this.startProject(id)
    }
  }

  startProject(projectId: string): void {
    const entry = this.entries.get(projectId)
    if (!entry || entry.running) return
    if (entry.manualBusy) throw new Error(`Cannot start project while a manual step is running`)
    entry.running = true

    const tick = async () => {
      if (entry.ticking) return  // skip if previous tick is still running
      entry.ticking = true
      try {
        await entry.coordinator.tick()
        this.emit(projectId, { type: 'tick-ok' })
      } catch (err) {
        const errorText = String(err)
        console.error(`[coordinator-manager] tick failed for ${projectId}:`, err)
        this.emit(projectId, { type: 'error', error: errorText })
        if (errorText.includes('lacks Issues write permission for labels')) {
          this.stopProject(projectId)
        }
      } finally {
        entry.ticking = false
      }
    }

    // First tick immediately then on interval
    tick()
    entry.timer = setInterval(tick, entry.config.pollIntervalMs)
  }

  stopProject(projectId: string): void {
    const entry = this.entries.get(projectId)
    if (!entry) return
    entry.coordinator.abortRunningAgent()
    entry.running = false
    entry.manualBusy = false
    if (entry.timer) {
      clearInterval(entry.timer)
      entry.timer = undefined
    }
  }

  stop(): void {
    for (const [id] of this.entries) {
      this.stopProject(id)
    }
  }

  isRunning(projectId: string): boolean {
    return this.entries.get(projectId)?.running ?? false
  }

  isBusy(projectId: string): boolean {
    const entry = this.entries.get(projectId)
    if (!entry) return false
    return entry.running || entry.manualBusy || entry.coordinator.hasRunningAgent()
  }

  getProjects(): ProjectConfig[] {
    return Array.from(this.entries.values()).map((e) => e.config)
  }

  addProject(config: ProjectConfig): void {
    if (this.entries.has(config.id)) return  // already registered
    const taskStore = new TaskStore(config.coordinatorDbPath, config.id)
    const agentStore = new AgentStore(config.coordinatorDbPath, config.id)
    applyProjectSettingsOverride(config, agentStore.getProjectSettings())
    ensurePipelineStageSkills(agentStore, config.skillsDir)
    const coordinator = new Coordinator(config, agentStore, (event) => {
      this.emit(config.id, event)
    }, config.id)
    this.entries.set(config.id, { config, coordinator, taskStore, agentStore, running: false, ticking: false, manualBusy: false })
  }

  getTaskStore(projectId: string): TaskStore | undefined {
    return this.entries.get(projectId)?.taskStore
  }

  getAgentStore(projectId: string): AgentStore | undefined {
    return this.entries.get(projectId)?.agentStore
  }

  async triggerManualStep(projectId: string, issueNumber: number, options?: { skillPath?: string }): Promise<void> {
    const entry = this.entries.get(projectId)
    if (!entry) throw new Error(`Project ${projectId} not found`)
    if (entry.running) throw new Error(`Cannot trigger manual step while project is running`)
    entry.manualBusy = true
    try {
      await entry.coordinator.tickForIssue(issueNumber, options)
    } finally {
      entry.manualBusy = false
    }
  }

  onTickEvent(cb: EventCallback): void {
    this.callbacks.push(cb)
  }

  removeProject(projectId: string): void {
    const entry = this.entries.get(projectId)
    if (!entry) return
    if (entry.running) this.stopProject(projectId)
    this.entries.delete(projectId)
  }

  reloadProjectConfig(projectId: string): void {
    // Reload the config from disk and update the running coordinator
    try {
      const fresh = loadAllProjects()
      const updated = fresh.find((p) => p.id === projectId)
      if (!updated) return
      const entry = this.entries.get(projectId)
      if (!entry) return
      // Stop and restart with new config
      const wasRunning = entry.running
      this.stopProject(projectId)
      Object.assign(entry.config, updated)
      entry.coordinator = new Coordinator(updated, entry.agentStore, (event) => {
        this.emit(projectId, event)
      }, projectId)
      if (wasRunning) this.startProject(projectId)
    } catch {
      // Ignore reload errors — user will see stale settings
    }
  }

  updateProjectRuntimeSettings(projectId: string, patch: ProjectSettingsOverride): void {
    const entry = this.entries.get(projectId)
    if (!entry) return

    applyProjectSettingsOverride(entry.config, patch)

    if ('pollIntervalMs' in patch && entry.running) {
      if (entry.timer) clearInterval(entry.timer)
      const tick = async () => {
        if (entry.ticking) return
        entry.ticking = true
        try {
          await entry.coordinator.tick()
          this.emit(projectId, { type: 'tick-ok' })
        } catch (err) {
          const errorText = String(err)
          console.error(`[coordinator-manager] tick failed for ${projectId}:`, err)
          this.emit(projectId, { type: 'error', error: errorText })
          if (errorText.includes('lacks Issues write permission for labels')) {
            this.stopProject(projectId)
          }
        } finally {
          entry.ticking = false
        }
      }
      entry.timer = setInterval(tick, entry.config.pollIntervalMs)
    }
  }

  setGlobalGithubToken(token: string): void {
    for (const entry of this.entries.values()) {
      entry.config.githubToken = token
    }
  }

  abortAgent(projectId: string, issueNumber: number): void {
    const entry = this.entries.get(projectId)
    if (!entry) return
    entry.coordinator.abortAgent(issueNumber)
  }

  private emit(projectId: string, event: CoordinatorEvent): void {
    const taskStore = this.entries.get(projectId)?.taskStore
    if (taskStore) {
      if (event.type === 'stage-changed') {
        taskStore.appendActivity({
          issueNumber: event.issueNumber,
          kind: event.to === 'done' ? 'merge' : event.to === 'review' ? 'review' : 'commit',
          actor: 'coordinator',
          text: `moved ${event.from} → ${event.to}`,
        })
        if (event.summary) {
          const actor = event.from === 'dev' || event.from === 'fix'
            ? 'dev'
            : event.from === 'review'
              ? 'review'
              : 'coordinator'
          taskStore.appendActivity({
            issueNumber: event.issueNumber,
            kind: 'commit',
            actor,
            text: event.summary.replace(/^Coordinator\s*/i, ''),
          })
        }
      } else if (event.type === 'error') {
        taskStore.appendActivity({
          issueNumber: event.issueNumber ?? null,
          kind: 'review',
          actor: 'coordinator',
          text: `pipeline error: ${event.error}`,
        })
      }
    }

    for (const cb of this.callbacks) {
      try { cb(projectId, event) } catch { /* ignore listener errors */ }
    }
  }
}
