import { ipcMain } from 'electron'
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import type { CoordinatorManager } from '../../src/coordinator-manager.js'
import type { ProjectSettings, GlobalSettings } from './ipc-types.js'
import { IPC } from './ipc-types.js'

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

/** Allowed fields that can be updated via the Settings UI */
const ALLOWED_FIELDS = new Set<keyof ProjectSettings>([
  'maxReviewFixLoops',
  'pollIntervalMs',
  'agentIdleTimeoutMs',
  'agentMaxRetries',
  'baseBranch',
  'agentBackend',
  'agentModel',
])

export function registerSettingsHandler(manager: CoordinatorManager): void {
  ipcMain.handle(
    IPC.GET_SETTINGS,
    (_, projectId: string): ProjectSettings | null => {
      const p = manager.getProjects().find((proj) => proj.id === projectId)
      if (!p) return null
      const store = manager.getAgentStore(projectId)
      const override = store?.getProjectSettings() ?? {}
      return {
        maxReviewFixLoops: override.maxReviewFixLoops ?? p.maxReviewFixLoops,
        pollIntervalMs: override.pollIntervalMs ?? p.pollIntervalMs,
        agentIdleTimeoutMs: override.agentIdleTimeoutMs ?? p.agentIdleTimeoutMs,
        agentMaxRetries: override.agentMaxRetries ?? p.agentMaxRetries,
        baseBranch: override.baseBranch ?? p.baseBranch,
        agentBackend: override.agentBackend ?? p.agentBackend ?? 'opencode',
        agentModel: override.agentModel ?? p.agentModel ?? '',
        githubOwner: p.githubOwner,
        githubRepo: p.githubRepo,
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
        const store = manager.getAgentStore(projectId)
        if (!store) return { ok: false, error: `Project ${projectId} not found` }

        const dbPatch: Partial<ProjectSettings> = {
          maxReviewFixLoops: patch.maxReviewFixLoops,
          pollIntervalMs: patch.pollIntervalMs,
          agentIdleTimeoutMs: patch.agentIdleTimeoutMs,
          agentMaxRetries: patch.agentMaxRetries,
          baseBranch: patch.baseBranch,
          agentBackend: patch.agentBackend,
          agentModel: patch.agentModel,
        }
        store.setProjectSettings(dbPatch)
        manager.updateProjectRuntimeSettings(projectId, dbPatch)
        return { ok: true }
      } catch (err) {
        return { ok: false, error: String(err) }
      }
    }
  )

  ipcMain.handle(IPC.GET_GLOBAL_SETTINGS, (): GlobalSettings => {
    return { githubToken: maskToken(process.env.GITHUB_TOKEN ?? '') }
  })

  ipcMain.handle(
    IPC.UPDATE_GLOBAL_SETTINGS,
    (_, patch: Partial<GlobalSettings>): { ok: boolean; error?: string } => {
      try {
        if (typeof patch.githubToken === 'string' && patch.githubToken && !patch.githubToken.startsWith('•')) {
          patchEnv('GITHUB_TOKEN', patch.githubToken)
          process.env['GITHUB_TOKEN'] = patch.githubToken
          manager.setGlobalGithubToken(patch.githubToken)
        }
        return { ok: true }
      } catch (err) {
        return { ok: false, error: String(err) }
      }
    }
  )
}
