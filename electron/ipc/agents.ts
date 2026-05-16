import { app, ipcMain } from 'electron'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { parse } from 'smol-toml'
import { IPC, AGENT_ROLES } from './ipc-types.js'
import type { AgentsConfig, AgentRoleConfig, AgentRoleDeprecated, AgentDefinitionInput } from './ipc-types.js'
import type { PipelineStage } from '../../src/types.js'
import type { CoordinatorManager } from '../../src/coordinator-manager.js'

const CONFIG_PATH = resolve(process.cwd(), 'potts.toml')
const HOME = process.env.HOME ?? ''

const PIPELINE_SKILL_NAMES = {
  dev: 'test-driven-development-pipeline',
  review: 'requesting-code-review-pipeline',
  fix: 'receiving-code-review-pipeline',
} as const

type PipelineStageKey = keyof typeof PIPELINE_SKILL_NAMES
type Backend = 'claude' | 'codex' | 'opencode'

function shQuote(value: string): string {
  return `'${value.replace(/'/g, `'"'"'`)}'`
}

function resolveBuiltInSkillsDir(): string {
  const envDir = process.env['POTTS_SKILLS_DIR']
  if (envDir && existsSync(envDir)) return envDir

  const candidates = [
    resolve(process.cwd(), 'skills'),
    resolve(app.getAppPath(), 'skills'),
    resolve(process.resourcesPath, 'skills'),
    resolve(process.resourcesPath, 'app.asar.unpacked', 'skills'),
  ]
  for (const dir of candidates) {
    if (existsSync(dir)) return dir
  }
  return candidates[0]!
}

function builtInSkillPath(skillName: string): string {
  return resolve(resolveBuiltInSkillsDir(), skillName, 'SKILL.md')
}

function candidateSkillPaths(skillName: string, backend: Backend): string[] {
  const projectPath = builtInSkillPath(skillName)
  const userPath = HOME ? resolve(HOME, `.${backend}`, 'skills', skillName, 'SKILL.md') : ''
  const candidates = [projectPath, userPath].filter(Boolean)

  const pluginRoot = HOME ? resolve(HOME, `.${backend}`, 'plugins', 'cache') : ''
  if (!pluginRoot || !existsSync(pluginRoot)) return candidates

  try {
    for (const marketplace of readdirSync(pluginRoot, { withFileTypes: true })) {
      if (!marketplace.isDirectory()) continue
      const marketplaceDir = resolve(pluginRoot, marketplace.name)
      for (const plugin of readdirSync(marketplaceDir, { withFileTypes: true })) {
        if (!plugin.isDirectory()) continue
        const pluginDir = resolve(marketplaceDir, plugin.name)
        for (const version of readdirSync(pluginDir, { withFileTypes: true })) {
          if (!version.isDirectory()) continue
          candidates.push(resolve(pluginDir, version.name, 'skills', skillName, 'SKILL.md'))
        }
      }
    }
  } catch {
    // best effort only
  }

  return candidates
}

function installedCandidateSkillPaths(skillName: string, backend: Backend): string[] {
  const userPath = HOME ? resolve(HOME, `.${backend}`, 'skills', skillName, 'SKILL.md') : ''
  const candidates = [userPath].filter(Boolean)
  const pluginRoot = HOME ? resolve(HOME, `.${backend}`, 'plugins', 'cache') : ''
  if (!pluginRoot || !existsSync(pluginRoot)) return candidates
  try {
    for (const marketplace of readdirSync(pluginRoot, { withFileTypes: true })) {
      if (!marketplace.isDirectory()) continue
      const marketplaceDir = resolve(pluginRoot, marketplace.name)
      for (const plugin of readdirSync(marketplaceDir, { withFileTypes: true })) {
        if (!plugin.isDirectory()) continue
        const pluginDir = resolve(marketplaceDir, plugin.name)
        for (const version of readdirSync(pluginDir, { withFileTypes: true })) {
          if (!version.isDirectory()) continue
          candidates.push(resolve(pluginDir, version.name, 'skills', skillName, 'SKILL.md'))
        }
      }
    }
  } catch {
    // best effort only
  }
  return candidates
}

function getPipelineSkillsStatus() {
  const backends: Backend[] = ['claude', 'codex', 'opencode']
  const stages: PipelineStageKey[] = ['dev', 'review', 'fix']

  return stages.flatMap((stage) => {
    const skillName = PIPELINE_SKILL_NAMES[stage]
    return backends.map((backend) => {
      const projectSkillPath = builtInSkillPath(skillName)
      const builtInAvailable = existsSync(projectSkillPath)
      const preferredUserPath = HOME ? resolve(HOME, `.${backend}`, 'skills', skillName, 'SKILL.md') : null
      const expectedPaths = installedCandidateSkillPaths(skillName, backend)
      const resolvedPath = expectedPaths.find((path) => existsSync(path)) ?? null
      const recommendedInstallCommand = preferredUserPath
        ? `mkdir -p ${shQuote(dirname(preferredUserPath))} && cp ${shQuote(projectSkillPath)} ${shQuote(preferredUserPath)}`
        : null

      return {
        skillId: skillName,
        stage,
        backend,
        skillName,
        installed: Boolean(resolvedPath),
        builtInPath: projectSkillPath,
        builtInAvailable,
        resolvedPath,
        expectedPaths,
        recommendedInstallPath: preferredUserPath,
        recommendedInstallCommand,
      }
    })
  })
}

function listBuiltInSkillNames(): string[] {
  const skillsRoot = resolveBuiltInSkillsDir()
  if (!existsSync(skillsRoot)) return []
  try {
    return readdirSync(skillsRoot, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .filter((name) => existsSync(resolve(skillsRoot, name, 'SKILL.md')))
      .sort((a, b) => a.localeCompare(b))
  } catch {
    return []
  }
}

function stageForSkillName(skillName: string): PipelineStageKey | null {
  const found = (Object.entries(PIPELINE_SKILL_NAMES) as Array<[PipelineStageKey, string]>)
    .find(([, value]) => value === skillName)
  return found?.[0] ?? null
}

function getAllSkillsStatus() {
  const backends: Backend[] = ['claude', 'codex', 'opencode']
  const skillNames = listBuiltInSkillNames()
  return skillNames.flatMap((skillName) => {
    const stage = stageForSkillName(skillName)
    return backends.map((backend) => {
      const projectSkillPath = builtInSkillPath(skillName)
      const builtInAvailable = existsSync(projectSkillPath)
      const preferredUserPath = HOME ? resolve(HOME, `.${backend}`, 'skills', skillName, 'SKILL.md') : null
      const expectedPaths = installedCandidateSkillPaths(skillName, backend)
      const resolvedPath = expectedPaths.find((path) => existsSync(path)) ?? null
      const recommendedInstallCommand = preferredUserPath
        ? `mkdir -p ${shQuote(dirname(preferredUserPath))} && cp ${shQuote(projectSkillPath)} ${shQuote(preferredUserPath)}`
        : null
      return {
        skillId: skillName,
        stage,
        backend,
        skillName,
        installed: Boolean(resolvedPath),
        builtInPath: projectSkillPath,
        builtInAvailable,
        resolvedPath,
        expectedPaths,
        recommendedInstallPath: preferredUserPath,
        recommendedInstallCommand,
      }
    })
  })
}

function installPipelineSkill(backend: Backend, stage: PipelineStageKey): { ok: boolean; installedPath?: string; error?: string } {
  const skillName = PIPELINE_SKILL_NAMES[stage]
  const sourcePath = builtInSkillPath(skillName)
  if (!existsSync(sourcePath)) {
    return { ok: false, error: `Built-in pipeline skill not found: ${sourcePath}` }
  }

  if (!HOME) {
    return { ok: false, error: 'HOME is not set; cannot resolve tool skills directory' }
  }

  const targetPath = resolve(HOME, `.${backend}`, 'skills', skillName, 'SKILL.md')

  try {
    mkdirSync(dirname(targetPath), { recursive: true })
    copyFileSync(sourcePath, targetPath)
    return { ok: true, installedPath: targetPath }
  } catch (error) {
    return { ok: false, error: String(error) }
  }
}

function installSkill(backend: Backend, skillId: string): { ok: boolean; installedPath?: string; error?: string } {
  const sourcePath = builtInSkillPath(skillId)
  if (!existsSync(sourcePath)) {
    return { ok: false, error: `Built-in skill not found: ${sourcePath}` }
  }
  if (!HOME) {
    return { ok: false, error: 'HOME is not set; cannot resolve tool skills directory' }
  }
  const targetPath = resolve(HOME, `.${backend}`, 'skills', skillId, 'SKILL.md')
  try {
    mkdirSync(dirname(targetPath), { recursive: true })
    copyFileSync(sourcePath, targetPath)
    return { ok: true, installedPath: targetPath }
  } catch (error) {
    return { ok: false, error: String(error) }
  }
}

function getSkillBody(skillId: string): string {
  const sourcePath = builtInSkillPath(skillId)
  try {
    return existsSync(sourcePath) ? readFileSync(sourcePath, 'utf8') : ''
  } catch {
    return ''
  }
}

// ─── Legacy TOML helpers (kept for backward-compat GET_AGENTS / UPDATE_AGENTS) ─

function parseAgentsConfig(raw: string): AgentsConfig {
  const toml = parse(raw) as Record<string, unknown>
  const a = (toml.agent ?? {}) as Record<string, unknown>
  const defaults: AgentRoleConfig = {
    backend: a.backend as string | undefined,
    model:   a.model   as string | undefined,
    command: a.command as string | undefined,
  }
  const roles: Partial<Record<AgentRoleDeprecated, AgentRoleConfig>> = {}
  for (const role of AGENT_ROLES) {
    const r = (a[role] ?? {}) as Record<string, unknown>
    roles[role] = {
      backend: r.backend as string | undefined,
      model:   r.model   as string | undefined,
      command: r.command as string | undefined,
    }
  }
  return { defaults, roles }
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function patchTomlSection(
  raw: string,
  section: string,
  key: string,
  value: string | undefined,
): string {
  const sectionRe = new RegExp(`^\\[${escapeRe(section)}\\][ \\t]*$`, 'm')
  const sectionMatch = sectionRe.exec(raw)

  if (!sectionMatch) {
    if (!value) return raw
    return raw.trimEnd() + `\n\n[${section}]\n${key} = ${value}\n`
  }

  const sectionStart = sectionMatch.index + sectionMatch[0].length
  const afterSection = raw.slice(sectionStart)
  const nextSectionMatch = /^\[/m.exec(afterSection)
  const sectionEnd = nextSectionMatch
    ? sectionStart + nextSectionMatch.index
    : raw.length

  const sectionContent = raw.slice(sectionStart, sectionEnd)
  const keyRe = new RegExp(`^([ \\t]*)#?[ \\t]*${escapeRe(key)}[ \\t]*=.*$`, 'm')

  if (!value) {
    const newContent = sectionContent.replace(keyRe, '').replace(/\n{3,}/g, '\n\n')
    return raw.slice(0, sectionStart) + newContent + raw.slice(sectionEnd)
  }

  if (keyRe.test(sectionContent)) {
    const newContent = sectionContent.replace(keyRe, `$1${key} = ${value}`)
    return raw.slice(0, sectionStart) + newContent + raw.slice(sectionEnd)
  }

  const newContent = `\n${key} = ${value}` + sectionContent
  return raw.slice(0, sectionStart) + newContent + raw.slice(sectionEnd)
}

// ─── Handler registration ────────────────────────────────────────

export function registerAgentsHandler(manager: CoordinatorManager): void {
  // ── Legacy TOML handlers ─────────────────────────────────────────
  ipcMain.handle(IPC.GET_AGENTS, (_): AgentsConfig | null => {
    try {
      const raw = readFileSync(CONFIG_PATH, 'utf8')
      return parseAgentsConfig(raw)
    } catch {
      return null
    }
  })

  ipcMain.handle(
    IPC.UPDATE_AGENTS,
    (_, { role, key, value }: { role: 'default' | AgentRoleDeprecated; key: keyof AgentRoleConfig; value: string | undefined }): { ok: boolean; error?: string } => {
      const ALLOWED: Set<keyof AgentRoleConfig> = new Set(['backend', 'model', 'command'])
      if (!ALLOWED.has(key)) return { ok: false, error: `Key "${key}" is not editable` }
      try {
        const raw = readFileSync(CONFIG_PATH, 'utf8')
        const section = role === 'default' ? 'agent' : `agent.${role}`
        const strVal = value ? `"${value}"` : undefined
        const updated = patchTomlSection(raw, section, key, strVal)
        writeFileSync(CONFIG_PATH, updated, 'utf8')
        return { ok: true }
      } catch (err) {
        return { ok: false, error: String(err) }
      }
    },
  )

  // ── New SQLite-backed agent CRUD ─────────────────────────────────

  ipcMain.handle(IPC.LIST_AGENTS, (_, projectId: string) => {
    return manager.getAgentStore(projectId)?.listAgents() ?? []
  })

  ipcMain.handle(IPC.CREATE_AGENT, (_, projectId: string, input: AgentDefinitionInput) => {
    const store = manager.getAgentStore(projectId)
    if (!store) throw new Error(`Project ${projectId} not found`)
    return store.createAgent(input)
  })

  ipcMain.handle(IPC.UPDATE_AGENT, (_, projectId: string, id: number, patch: Partial<AgentDefinitionInput>) => {
    const store = manager.getAgentStore(projectId)
    if (!store) throw new Error(`Project ${projectId} not found`)
    return store.updateAgent(id, patch)
  })

  ipcMain.handle(IPC.DELETE_AGENT, (_, projectId: string, id: number) => {
    const store = manager.getAgentStore(projectId)
    if (!store) throw new Error(`Project ${projectId} not found`)
    return store.deleteAgent(id)
  })

  // ── Pipeline config ──────────────────────────────────────────────

  ipcMain.handle(IPC.GET_PIPELINE_CONFIG, (_, projectId: string) => {
    return manager.getAgentStore(projectId)?.getPipelineConfig() ?? []
  })

  ipcMain.handle(IPC.SET_PIPELINE_CONFIG, (_, projectId: string, stage: PipelineStage, agentId: number | null, enabled = true) => {
    const store = manager.getAgentStore(projectId)
    if (!store) throw new Error(`Project ${projectId} not found`)
    store.setPipelineConfig(stage, agentId, enabled)
    return { ok: true }
  })

  // ── Issue-level overrides ────────────────────────────────────────

  ipcMain.handle(IPC.GET_ISSUE_AGENTS, (_, projectId: string, issueNumber: number) => {
    return manager.getAgentStore(projectId)?.listIssueAgentOverrides(issueNumber) ?? []
  })

  ipcMain.handle(IPC.SET_ISSUE_AGENT, (_, projectId: string, issueNumber: number, stage: PipelineStage, agentId: number) => {
    const store = manager.getAgentStore(projectId)
    if (!store) throw new Error(`Project ${projectId} not found`)
    store.setIssueAgentOverride(issueNumber, stage, agentId)
    return { ok: true }
  })

  ipcMain.handle(IPC.DELETE_ISSUE_AGENT, (_, projectId: string, issueNumber: number, stage: PipelineStage) => {
    const store = manager.getAgentStore(projectId)
    if (!store) throw new Error(`Project ${projectId} not found`)
    return store.deleteIssueAgentOverride(issueNumber, stage)
  })

  // ── Agent stage default skills ─────────────────────────────────

  ipcMain.handle(IPC.GET_AGENT_STAGE_DEFAULT_SKILL, (_, projectId: string, agentId: number, stage: PipelineStage) => {
    const store = manager.getAgentStore(projectId)
    if (!store) throw new Error(`Project ${projectId} not found`)
    return store.getAgentStageDefaultSkill(agentId, stage)
  })

  ipcMain.handle(IPC.SET_AGENT_STAGE_DEFAULT_SKILL, (_, projectId: string, agentId: number, stage: PipelineStage, skillPath: string) => {
    const store = manager.getAgentStore(projectId)
    if (!store) throw new Error(`Project ${projectId} not found`)
    store.setAgentStageDefaultSkill(agentId, stage, skillPath)
    return { ok: true }
  })

  ipcMain.handle(IPC.DELETE_AGENT_STAGE_DEFAULT_SKILL, (_, projectId: string, agentId: number, stage: PipelineStage) => {
    const store = manager.getAgentStore(projectId)
    if (!store) throw new Error(`Project ${projectId} not found`)
    return store.deleteAgentStageDefaultSkill(agentId, stage)
  })

  ipcMain.handle(IPC.GET_PIPELINE_SKILLS_STATUS, () => getPipelineSkillsStatus())
  ipcMain.handle(IPC.GET_ALL_SKILLS_STATUS, () => getAllSkillsStatus())
  ipcMain.handle(IPC.INSTALL_PIPELINE_SKILL, (_, input: { backend: Backend; stage: PipelineStageKey }) => {
    return installPipelineSkill(input.backend, input.stage)
  })
  ipcMain.handle(IPC.INSTALL_SKILL, (_, input: { backend: Backend; skillId: string }) => {
    return installSkill(input.backend, input.skillId)
  })
  ipcMain.handle(IPC.GET_SKILL_BODY, (_, skillId: string) => getSkillBody(skillId))

}
