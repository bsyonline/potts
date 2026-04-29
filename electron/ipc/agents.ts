import { ipcMain } from 'electron'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, resolve } from 'node:path'
import { parse } from 'smol-toml'
import { IPC, AGENT_ROLES } from './ipc-types.js'
import type { AgentsConfig, AgentRoleConfig, AgentRole, AgentDefinitionInput } from './ipc-types.js'
import type { CoordinatorManager } from '../../src/coordinator-manager.js'

const CONFIG_PATH = resolve(process.cwd(), 'potts.toml')

// ─── Legacy TOML helpers (kept for backward-compat GET_AGENTS / UPDATE_AGENTS) ─

function parseAgentsConfig(raw: string): AgentsConfig {
  const toml = parse(raw) as Record<string, unknown>
  const a = (toml.agent ?? {}) as Record<string, unknown>
  const defaults: AgentRoleConfig = {
    backend: a.backend as string | undefined,
    model:   a.model   as string | undefined,
    command: a.command as string | undefined,
  }
  const roles: Partial<Record<AgentRole, AgentRoleConfig>> = {}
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

// ─── Skills scanner ──────────────────────────────────────────────

const SKILLS_DIRS = [
  resolve(process.cwd(), 'skills'),
  resolve(process.env.HOME ?? '', '.claude', 'skills'),
]

function listSkills(): { path: string; name: string }[] {
  const results: { path: string; name: string }[] = []
  for (const dir of SKILLS_DIRS) {
    try {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.isFile() && entry.name.endsWith('.md')) {
          results.push({ path: resolve(dir, entry.name), name: basename(entry.name, '.md') })
        } else if (entry.isDirectory()) {
          const skillFile = resolve(dir, entry.name, 'SKILL.md')
          try {
            readFileSync(skillFile) // existence check
            results.push({ path: skillFile, name: entry.name })
          } catch { /* no SKILL.md */ }
        }
      }
    } catch { /* dir doesn't exist */ }
  }
  return results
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
    (_, { role, key, value }: { role: 'default' | AgentRole; key: keyof AgentRoleConfig; value: string | undefined }): { ok: boolean; error?: string } => {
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

  ipcMain.handle(IPC.SET_PIPELINE_CONFIG, (_, projectId: string, stage: string, agentId: number | null, enabled = true) => {
    const store = manager.getAgentStore(projectId)
    if (!store) throw new Error(`Project ${projectId} not found`)
    store.setPipelineConfig(stage as any, agentId, enabled)
    return { ok: true }
  })

  // ── Issue-level overrides ────────────────────────────────────────

  ipcMain.handle(IPC.SET_ISSUE_AGENT, (_, projectId: string, issueNumber: number, stage: string, agentId: number) => {
    const store = manager.getAgentStore(projectId)
    if (!store) throw new Error(`Project ${projectId} not found`)
    store.setIssueAgentOverride(issueNumber, stage as any, agentId)
    return { ok: true }
  })

  ipcMain.handle(IPC.DELETE_ISSUE_AGENT, (_, projectId: string, issueNumber: number, stage: string) => {
    const store = manager.getAgentStore(projectId)
    if (!store) throw new Error(`Project ${projectId} not found`)
    return store.deleteIssueAgentOverride(issueNumber, stage as any)
  })

  // ── Skills ───────────────────────────────────────────────────────

  ipcMain.handle(IPC.LIST_SKILLS, () => listSkills())
}


const CONFIG_PATH = resolve(process.cwd(), 'potts.toml')

function parseAgentsConfig(raw: string): AgentsConfig {
  const toml = parse(raw) as Record<string, unknown>
  const a = (toml.agent ?? {}) as Record<string, unknown>
  const defaults: AgentRoleConfig = {
    backend: a.backend as string | undefined,
    model:   a.model   as string | undefined,
    command: a.command as string | undefined,
  }
  const roles: Partial<Record<AgentRole, AgentRoleConfig>> = {}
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

/**
 * Find `[section]` in raw TOML and set `key = "value"`.
 * - If `value` is undefined/empty, removes the key.
 * - If the section doesn't exist, appends it.
 * - Handles commented-out lines (# model = ...).
 */
function patchTomlSection(
  raw: string,
  section: string,
  key: string,
  value: string | undefined,
): string {
  const sectionRe = new RegExp(`^\\[${escapeRe(section)}\\][ \\t]*$`, 'm')
  const sectionMatch = sectionRe.exec(raw)

  if (!sectionMatch) {
    // Section missing — append it only if we have a value to write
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

  // Match existing key, including commented-out variants
  const keyRe = new RegExp(`^([ \\t]*)#?[ \\t]*${escapeRe(key)}[ \\t]*=.*$`, 'm')

  if (!value) {
    // Remove the key line entirely
    const newContent = sectionContent.replace(keyRe, '').replace(/\n{3,}/g, '\n\n')
    return raw.slice(0, sectionStart) + newContent + raw.slice(sectionEnd)
  }

  if (keyRe.test(sectionContent)) {
    const newContent = sectionContent.replace(keyRe, `$1${key} = ${value}`)
    return raw.slice(0, sectionStart) + newContent + raw.slice(sectionEnd)
  }

  // Key not present — insert after section header
  const newContent = `\n${key} = ${value}` + sectionContent
  return raw.slice(0, sectionStart) + newContent + raw.slice(sectionEnd)
}

export function registerAgentsHandler(): void {
  // ── GET ─────────────────────────────────────────────────────────
  ipcMain.handle(IPC.GET_AGENTS, (_): AgentsConfig | null => {
    try {
      const raw = readFileSync(CONFIG_PATH, 'utf8')
      return parseAgentsConfig(raw)
    } catch {
      return null
    }
  })

  // ── UPDATE ───────────────────────────────────────────────────────
  ipcMain.handle(
    IPC.UPDATE_AGENTS,
    (
      _,
      {
        role,
        key,
        value,
      }: { role: 'default' | AgentRole; key: keyof AgentRoleConfig; value: string | undefined },
    ): { ok: boolean; error?: string } => {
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
}
