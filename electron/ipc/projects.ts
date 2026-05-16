import { ipcMain } from 'electron'
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import type { CoordinatorManager } from '../../src/coordinator-manager.js'
import type { ProjectConfig } from '../../src/coordinator-manager.js'
import type { ProjectStore } from '../../src/storage/project-store.js'
import type { ProjectInfo, AddProjectInput } from './ipc-types.js'
import { IPC } from './ipc-types.js'

const ENV_PATH = resolve(process.cwd(), '.env')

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

// Auto-generate a UI color from a string hash
function colorForId(id: string): string {
  const hues = [268, 145, 25, 295, 65, 220, 340, 180]
  let hash = 0
  for (const ch of id) hash = (hash * 31 + ch.charCodeAt(0)) & 0xffffffff
  const hue = hues[Math.abs(hash) % hues.length]
  return `oklch(58% 0.16 ${hue})`
}

function glyphFor(name: string): string {
  return (name[0] ?? '?').toUpperCase()
}

export function registerProjectsHandler(
  manager: CoordinatorManager,
  projectStore: ProjectStore,
  defaults: { githubToken: string; skillsDir: string }
): void {
  ipcMain.handle(IPC.GET_PROJECTS, async (): Promise<ProjectInfo[]> => {
    return manager.getProjects().map((p) => ({
      id: p.id,
      name: p.name,
      org: p.githubOwner,
      repo: `${p.githubOwner}/${p.githubRepo}`,
      description: p.description ?? `${p.githubOwner}/${p.githubRepo}`,
      language: p.language ?? 'Unknown',
      defaultBranch: p.baseBranch,
      color: p.color ?? colorForId(p.id),
      glyph: p.glyph ?? glyphFor(p.name),
      running: manager.isBusy(p.id),
      openIssues: 0,   // filled in after GitHub fetch by get-issues
      openPRs: 0,
      ciStatus: 'unknown' as const,
      metrics: { mergedThisWeek: 0, avgCycleHours: 0, reviewIterations: 0 },
    }))
  })

  ipcMain.handle(IPC.START_PROJECT, (_, projectId: string): { running: boolean } => {
    manager.startProject(projectId)
    return { running: manager.isRunning(projectId) }
  })

  ipcMain.handle(IPC.STOP_PROJECT, (_, projectId: string): { running: boolean } => {
    manager.stopProject(projectId)
    return { running: manager.isRunning(projectId) }
  })

  ipcMain.handle(IPC.ADD_PROJECT, async (_, input: AddProjectInput): Promise<{ ok: boolean; projectId?: string; error?: string }> => {
    try {
      const githubToken = process.env.GITHUB_TOKEN ?? defaults.githubToken
      const projectId = `${input.owner}-${input.repo}`
      const cfg: ProjectConfig = {
        id: projectId,
        name: input.name ?? input.repo,
        description: undefined,
        language: undefined,
        color: undefined,
        glyph: undefined,
        githubToken,
        githubOwner: input.owner,
        githubRepo: input.repo,
        baseBranch: input.baseBranch ?? 'main',
        gitRemote: 'origin',
        pollIntervalMs: 5000,
        agentTimeoutMs: 0,
        agentIdleTimeoutMs: 300000,
        agentMaxRetries: 3,
        coordinatorDbPath: `.potts/potts.sqlite`,
        workspacePath: input.workspace,
        maxReviewFixLoops: 3,
        skillsDir: defaults.skillsDir,
        devCommand: '',
        reviewCommand: '',
        fixCommand: '',
        agentBackend: 'opencode',
        agentModel: input.model,
      }
      projectStore.upsertProject(cfg)
      manager.addProject(cfg)
      return { ok: true, projectId }
    } catch (e) {
      return { ok: false, error: String(e) }
    }
  })

  ipcMain.handle(IPC.DELETE_PROJECT, async (_, projectId: string): Promise<{ ok: boolean; error?: string }> => {
    try {
      manager.removeProject(projectId)
      projectStore.deleteProject(projectId)
      return { ok: true }
    } catch (e) {
      return { ok: false, error: String(e) }
    }
  })

  ipcMain.handle(IPC.ABORT_AGENT, (_, projectId: string, issueNumber: number): { ok: boolean } => {
    try {
      manager.abortAgent(projectId, issueNumber)
      return { ok: true }
    } catch (e) {
      console.error('Failed to abort agent:', e)
      return { ok: false }
    }
  })
}
