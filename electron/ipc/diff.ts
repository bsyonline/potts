import { ipcMain } from 'electron'
import type { CoordinatorManager } from '../../src/coordinator-manager.js'
import { createGitHubClient } from '../../src/github/client.js'
import type { DiffData, DiffFile, DiffHunk, DiffLine } from './ipc-types.js'
import { IPC } from './ipc-types.js'

function parsePatch(patch: string): DiffHunk[] {
  if (!patch) return []
  const hunks: DiffHunk[] = []
  let current: DiffHunk | null = null
  let lineNum = 0

  for (const raw of patch.split('\n')) {
    const hdrMatch = raw.match(/^@@\s+-\d+(?:,\d+)?\s+\+(\d+)(?:,\d+)?\s+@@(.*)/)
    if (hdrMatch) {
      if (current) hunks.push(current)
      lineNum = parseInt(hdrMatch[1], 10) - 1
      current = { header: raw, lines: [] }
      continue
    }
    if (!current) continue

    if (raw.startsWith('+')) {
      lineNum++
      current.lines.push({ kind: 'add', n: lineNum, text: raw.slice(1) })
    } else if (raw.startsWith('-')) {
      current.lines.push({ kind: 'del', n: lineNum + 1, text: raw.slice(1) })
    } else if (raw.startsWith('\\')) {
      // "No newline at end of file" marker — skip
    } else {
      lineNum++
      current.lines.push({ kind: 'ctx', n: lineNum, text: raw.slice(1) })
    }
  }
  if (current) hunks.push(current)
  return hunks
}

export function registerDiffHandler(manager: CoordinatorManager): void {
  ipcMain.handle(
    IPC.GET_DIFF,
    async (_, { projectId, prNumber }: { projectId: string; prNumber: number }): Promise<DiffData | null> => {
      const projectConfig = manager.getProjects().find((p) => p.id === projectId)
      if (!projectConfig) return null

      const client = createGitHubClient(projectConfig)

      try {
        const filesResp = await client.pulls.listFiles({
          owner: projectConfig.githubOwner,
          repo: projectConfig.githubRepo,
          pull_number: prNumber,
          per_page: 50,
        })

        const files: DiffFile[] = filesResp.data.map((f) => ({
          path: f.filename,
          additions: f.additions,
          deletions: f.deletions,
          hunks: parsePatch(f.patch ?? ''),
        }))

        return { pr: prNumber, files }
      } catch {
        return null
      }
    }
  )
}
