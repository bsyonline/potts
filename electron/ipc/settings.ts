import { ipcMain } from 'electron'
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { parse } from 'smol-toml'
import type { CoordinatorManager } from '../../src/coordinator-manager.js'
import type { ProjectSettings } from './ipc-types.js'
import { IPC } from './ipc-types.js'

const CONFIG_PATH = resolve(process.cwd(), 'potts.toml')
const ENV_PATH    = resolve(process.cwd(), '.env')

/** Mask a token for display: show only last 4 chars */
function maskToken(token: string): string {
  if (!token) return ''
  if (token.length <= 4) return '••••'
  return '••••••••' + token.slice(-4)
}

/** Write or update a key=value line in .env */
function patchEnv(key: string, value: string): void {
  let content = existsSync(ENV_PATH) ? readFileSync(ENV_PATH, 'utf8') : ''
  const lineRe = new RegExp(`^${key}=.*$`, 'm')
  if (lineRe.test(content)) {
    content = content.replace(lineRe, `${key}=${value}`)
  } else {
    content = content.trimEnd() + (content ? '\n' : '') + `${key}=${value}\n`
  }
  writeFileSync(ENV_PATH, content, 'utf8')
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * Patch a key inside a [section] block that appears within the raw TOML string.
 * Handles commented-out lines and missing keys.
 */
function patchTomlSection(raw: string, section: string, key: string, strVal: string): string {
  const sectionRe = new RegExp(`^\\[${escapeRe(section)}\\][ \\t]*$`, 'm')
  const sectionMatch = sectionRe.exec(raw)

  if (!sectionMatch) {
    return raw.trimEnd() + `\n\n[${section}]\n${key} = ${strVal}\n`
  }

  const sectionStart = sectionMatch.index + sectionMatch[0].length
  const afterSection = raw.slice(sectionStart)
  const nextSectionMatch = /^\[/m.exec(afterSection)
  const sectionEnd = nextSectionMatch ? sectionStart + nextSectionMatch.index : raw.length
  const sectionContent = raw.slice(sectionStart, sectionEnd)

  const keyRe = new RegExp(`^([ \\t]*)#?[ \\t]*${escapeRe(key)}[ \\t]*=.*$`, 'm')
  if (keyRe.test(sectionContent)) {
    const newContent = sectionContent.replace(keyRe, `$1${key} = ${strVal}`)
    return raw.slice(0, sectionStart) + newContent + raw.slice(sectionEnd)
  }
  // Insert after section header
  const newContent = `\n${key} = ${strVal}` + sectionContent
  return raw.slice(0, sectionStart) + newContent + raw.slice(sectionEnd)
}

/**
 * Patch a key inside a [[projects]] block identified by id.
 * Splits the file into [[projects]] chunks, finds the matching one, patches it.
 */
function patchProjectBlock(raw: string, projectId: string, section: string, key: string, strVal: string): string {
  // Split at every [[projects]] boundary (keep the tag in each chunk)
  const chunks = raw.split(/(?=\[\[projects\]\])/m)
  const idx = chunks.findIndex((chunk) =>
    /^\[\[projects\]\]/m.test(chunk) &&
    new RegExp(`^id\\s*=\\s*"${escapeRe(projectId)}"`, 'm').test(chunk)
  )
  if (idx === -1) return raw  // project not found — no-op
  chunks[idx] = patchTomlSection(chunks[idx]!, section, key, strVal)
  return chunks.join('')
}

/** Allowed fields that can be updated via the Settings UI */
const ALLOWED_FIELDS = new Set<keyof ProjectSettings>([
  'reviewLayers',
  'maxReviewFixLoops',
  'pollIntervalMs',
  'agentIdleTimeoutMs',
  'agentMaxRetries',
  'baseBranch',
  'agentBackend',
  'agentModel',
  'githubToken',
])

export function registerSettingsHandler(manager: CoordinatorManager): void {
  ipcMain.handle(
    IPC.GET_SETTINGS,
    (_, projectId: string): ProjectSettings | null => {
      const p = manager.getProjects().find((proj) => proj.id === projectId)
      if (!p) return null
      return {
        reviewLayers: p.reviewLayers,
        maxReviewFixLoops: p.maxReviewFixLoops,
        pollIntervalMs: p.pollIntervalMs,
        agentIdleTimeoutMs: p.agentIdleTimeoutMs,
        agentMaxRetries: p.agentMaxRetries,
        baseBranch: p.baseBranch,
        agentBackend: 'opencode',
        agentModel: '',
        githubOwner: p.githubOwner,
        githubRepo: p.githubRepo,
        githubToken: maskToken(p.githubToken),
      }
    }
  )

  ipcMain.handle(
    IPC.UPDATE_SETTINGS,
    (_, { projectId, patch }: { projectId: string; patch: Partial<ProjectSettings> }): { ok: boolean; error?: string } => {
      // Validate patch keys against allowlist
      for (const key of Object.keys(patch)) {
        if (!ALLOWED_FIELDS.has(key as keyof ProjectSettings)) {
          return { ok: false, error: `Field "${key}" is not editable` }
        }
      }

      try {
        const raw = readFileSync(CONFIG_PATH, 'utf8')
        let updated = raw

        // coordinator-level fields → write into [projects.coordinator] of the matching [[projects]] block
        const coordinatorFieldMap: Partial<Record<keyof ProjectSettings, string>> = {
          reviewLayers:       'review_layers',
          maxReviewFixLoops:  'max_review_fix_loops',
          pollIntervalMs:     'poll_interval_ms',
          agentIdleTimeoutMs: 'agent_idle_timeout_ms',
          agentMaxRetries:    'max_retries',
        }
        // github-level fields
        const githubFieldMap: Partial<Record<keyof ProjectSettings, string>> = {
          baseBranch: 'base_branch',
        }

        for (const [key, val] of Object.entries(patch)) {
          if (key === 'githubToken') {
            if (typeof val === 'string' && val && !val.startsWith('\u2022')) {
              patchEnv('GITHUB_TOKEN', val)
              process.env['GITHUB_TOKEN'] = val
            }
            continue
          }

          const strVal = typeof val === 'string' ? `"${val}"` : String(val)

          if (coordinatorFieldMap[key as keyof ProjectSettings]) {
            const tomlKey = coordinatorFieldMap[key as keyof ProjectSettings]!
            updated = patchProjectBlock(updated, projectId, 'projects.coordinator', tomlKey, strVal)
          } else if (githubFieldMap[key as keyof ProjectSettings]) {
            const tomlKey = githubFieldMap[key as keyof ProjectSettings]!
            updated = patchProjectBlock(updated, projectId, 'projects.github', tomlKey, strVal)
          }
        }

        writeFileSync(CONFIG_PATH, updated, 'utf8')
        manager.reloadProjectConfig(projectId)
        return { ok: true }
      } catch (err) {
        return { ok: false, error: String(err) }
      }
    }
  )
}
