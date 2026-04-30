import { Coordinator } from './coordinator.js'
import type { AppConfig } from './config.js'
import { loadAllProjects } from './config.js'
import { TaskStore } from './storage/task-store.js'
import { AgentStore } from './storage/agent-store.js'
import { join, dirname } from 'node:path'
import { readFileSync } from 'node:fs'
import { parse as parseToml } from 'smol-toml'
import type { AgentRole } from './types.js'

// ─── TOML migration helper ────────────────────────────────────────────────────

const TOML_ROLE_TO_AGENT_ROLE: Record<string, AgentRole> = {
  dev:       'developer',
  review_1:  'reviewer',
  review_2:  'reviewer',
  review_3:  'reviewer',
  fixing_1:  'fixer',
  fixing_2:  'fixer',
  fixing_3:  'fixer',
  verify:    'verifier',
}

function migrateTomlAgents(agentStore: AgentStore, tomlPath: string): void {
  // Idempotent — skip if agents already exist
  if (agentStore.listAgents().length > 0) return

  let toml: Record<string, unknown>
  try {
    toml = parseToml(readFileSync(tomlPath, 'utf8')) as Record<string, unknown>
  } catch {
    return // potts.toml missing or unparseable — nothing to migrate
  }

  const agentSection = (toml.agent ?? {}) as Record<string, unknown>
  const defaultCmd = agentSection.command as string | undefined
  const defaultModel = agentSection.model as string | undefined
  const defaultBackend = agentSection.backend as string | undefined

  // Create a "default" developer agent if global settings are present
  if (defaultBackend || defaultModel || defaultCmd) {
    agentStore.createAgent({
      name: 'default',
      role: 'developer',
      prompt: null,
      backend: (defaultBackend as any) ?? 'claude',
      model: defaultModel ?? null,
      skills: [],
    })
  }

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

export class CoordinatorManager {
  private readonly entries = new Map<string, ProjectEntry>()
  private readonly callbacks: EventCallback[] = []

  constructor(private readonly projects: ProjectConfig[]) {
    const tomlPath = join(process.cwd(), 'potts.toml')
    for (const p of projects) {
      const taskStore = new TaskStore(p.coordinatorDbPath)
      const agentStore = new AgentStore(join(dirname(p.coordinatorDbPath), 'agents.sqlite'))
      migrateTomlAgents(agentStore, tomlPath)
      const coordinator = new Coordinator(p, agentStore, (event) => {
        this.emit(p.id, event)
      })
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
        this.emit(projectId, { type: 'error', error: String(err) })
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
    entry.running = false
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

  getProjects(): ProjectConfig[] {
    return Array.from(this.entries.values()).map((e) => e.config)
  }

  addProject(config: ProjectConfig): void {
    if (this.entries.has(config.id)) return  // already registered
    const taskStore = new TaskStore(config.coordinatorDbPath)
    const agentStore = new AgentStore(join(dirname(config.coordinatorDbPath), 'agents.sqlite'))
    const coordinator = new Coordinator(config, agentStore, (event) => {
      this.emit(config.id, event)
    })
    this.entries.set(config.id, { config, coordinator, taskStore, agentStore, running: false, ticking: false, manualBusy: false })
  }

  getTaskStore(projectId: string): TaskStore | undefined {
    return this.entries.get(projectId)?.taskStore
  }

  getAgentStore(projectId: string): AgentStore | undefined {
    return this.entries.get(projectId)?.agentStore
  }

  async triggerManualStep(projectId: string, issueNumber: number): Promise<void> {
    const entry = this.entries.get(projectId)
    if (!entry) throw new Error(`Project ${projectId} not found`)
    if (entry.running) throw new Error(`Cannot trigger manual step while project is running`)
    entry.manualBusy = true
    try {
      await entry.coordinator.tickForIssue(issueNumber)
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
      })
      if (wasRunning) this.startProject(projectId)
    } catch {
      // Ignore reload errors — user will see stale settings
    }
  }

  private emit(projectId: string, event: CoordinatorEvent): void {
    for (const cb of this.callbacks) {
      try { cb(projectId, event) } catch { /* ignore listener errors */ }
    }
  }
}
