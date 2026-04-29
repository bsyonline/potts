import { ipcMain } from 'electron'
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { parse } from 'smol-toml'
import { IPC, AGENT_ROLES } from './ipc-types.js'
import type { AgentsConfig, AgentRoleConfig, AgentRole } from './ipc-types.js'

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
