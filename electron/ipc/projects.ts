import { ipcMain } from 'electron'
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { CoordinatorManager } from '../../src/coordinator-manager.js'
import { loadAllProjects } from '../../src/config.js'
import type { ProjectInfo, AddProjectInput } from './ipc-types.js'
import { IPC } from './ipc-types.js'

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

/** Remove the [[projects]] block with the given id from the raw TOML string */
function removeProjectBlock(raw: string, projectId: string): string {
  const lines = raw.split('\n')
  let blockStart = -1
  let blockEnd = lines.length

  for (let i = 0; i < lines.length; i++) {
    if (lines[i].trim() === '[[projects]]') {
      // Find end of this block (next [[projects]] or end of file)
      let j = i + 1
      while (j < lines.length && lines[j].trim() !== '[[projects]]') j++
      // Check if this block has our id
      const idLine = lines.slice(i, j).find((l) => /^\s*id\s*=/.test(l))
      const match = idLine?.match(/^\s*id\s*=\s*["'](.+?)["']/)
      if (match && match[1] === projectId) {
        blockStart = i
        blockEnd = j
        break
      }
    }
  }

  if (blockStart === -1) return raw
  const kept = [...lines.slice(0, blockStart), ...lines.slice(blockEnd)]
  return kept.join('\n').replace(/\n{3,}/g, '\n\n')
}

/** Append a new [[projects]] block to the raw TOML string */
function appendProjectBlock(raw: string, input: AddProjectInput): string {
  const id = `${input.owner}-${input.repo}`
  const name = input.name ?? input.repo
  const lines: string[] = [
    '',
    '[[projects]]',
    `id    = "${id}"`,
    `name  = "${name}"`,
    '',
    '[projects.github]',
    `owner = "${input.owner}"`,
    `repo  = "${input.repo}"`,
  ]
  if (input.baseBranch) lines.push(`base_branch = "${input.baseBranch}"`)
  lines.push('')
  lines.push('[projects.coordinator]')
  lines.push(`workspace = "${input.workspace}"`)
  if (input.backend || input.model) {
    lines.push('')
    lines.push('[projects.agent]')
    if (input.backend) lines.push(`backend = "${input.backend}"`)
    if (input.model)   lines.push(`model   = "${input.model}"`)
  }
  return raw.trimEnd() + '\n' + lines.join('\n') + '\n'
}

export function registerProjectsHandler(manager: CoordinatorManager): void {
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
      const configPath = resolve('potts.toml')
      const raw = readFileSync(configPath, 'utf8')
      const updated = appendProjectBlock(raw, input)
      writeFileSync(configPath, updated, 'utf8')
      const fresh = loadAllProjects()
      for (const p of fresh) {
        manager.addProject(p)
      }
      const projectId = `${input.owner}-${input.repo}`
      return { ok: true, projectId }
    } catch (e) {
      return { ok: false, error: String(e) }
    }
  })

  ipcMain.handle(IPC.DELETE_PROJECT, async (_, projectId: string): Promise<{ ok: boolean; error?: string }> => {
    try {
      const configPath = resolve('potts.toml')
      const raw = readFileSync(configPath, 'utf8')
      const updated = removeProjectBlock(raw, projectId)
      writeFileSync(configPath, updated, 'utf8')
      manager.removeProject(projectId)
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
