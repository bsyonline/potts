import { ipcMain } from 'electron'
import type { CoordinatorManager } from '../../src/coordinator-manager.js'
import { createGitHubClient } from '../../src/github/client.js'
import type { IssueUI, TaskRecord, CreateIssueInput, CreateIssueResult, ActivityRecord } from './ipc-types.js'
import { IPC } from './ipc-types.js'
import { readPipelineStage } from '../../src/github/labels.js'

/** Maps a backend PipelineStage to a simplified UI status */
function toUiStatus(stage: string | null): IssueUI['status'] {
  if (!stage || stage === 'todo') return 'queued'
  if (stage === 'done') return 'merged'
  if (stage === 'blocked') return 'blocked'
  if (stage === 'dev' || stage === 'in_dev') return 'dev'
  if (stage === 'review' || stage.startsWith('review')) return 'review'
  if (stage === 'fix' || stage.startsWith('fix') || stage.startsWith('fixing')) return 'fixing'
  if (stage === 'brainstorm' || stage === 'design' || stage === 'plan') return 'dev'
  return 'queued'
}

function branchName(title: string, number: number): string {
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '').slice(0, 40)
  return `agent/issue-${number}-${slug}`
}

function relativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime()
  const mins = Math.floor(diff / 60000)
  if (mins < 60) return `${mins} minutes ago`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours} hours ago`
  const days = Math.floor(hours / 24)
  return `${days} days ago`
}

export function registerIssuesHandler(manager: CoordinatorManager): void {
  ipcMain.handle(
    IPC.GET_ISSUES,
    async (_, projectId: string): Promise<IssueUI[]> => {
      const projectConfig = manager.getProjects().find((p) => p.id === projectId)
      if (!projectConfig) return []

      const client = createGitHubClient(projectConfig)
      const taskStore = manager.getTaskStore(projectId)

      let ghIssues: Awaited<ReturnType<typeof client.issues.listForRepo>>['data'] = []
      try {
        const allIssues = await client.paginate(client.issues.listForRepo, {
          owner: projectConfig.githubOwner,
          repo: projectConfig.githubRepo,
          state: 'all',
          per_page: 100,
        })
        ghIssues = allIssues.filter((i) => !i.pull_request)
      } catch (err) {
        console.error('[potts] GitHub issues fetch failed:', err)
        throw new Error(`GitHub API error: ${String(err)}`)
      }

      // Build PR map: issue_number → pr_number (from issue body mentions or branch name)
      const allPrs = await client.paginate(client.pulls.list, {
        owner: projectConfig.githubOwner,
        repo: projectConfig.githubRepo,
        state: 'all',
        per_page: 100,
      }).catch(() => null)

      const prByBranch = new Map<string, number>()
      const prByIssueNumber = new Map<number, number>()
      if (allPrs) {
        for (const pr of allPrs) {
          prByBranch.set(pr.head.ref, pr.number)
          const titleMatch = pr.title.match(/^Issue\s+#(\d+)\s*:/i)
          if (titleMatch) {
            const num = Number(titleMatch[1])
            if (Number.isFinite(num)) prByIssueNumber.set(num, pr.number)
          }
          const body = pr.body ?? ''
          const closeMatch = body.match(/\b(?:close|closes|closed|fix|fixes|fixed|resolve|resolves|resolved)\s+#(\d+)\b/i)
          if (closeMatch) {
            const num = Number(closeMatch[1])
            if (Number.isFinite(num)) prByIssueNumber.set(num, pr.number)
          }
        }
      }

      return ghIssues.map((issue): IssueUI => {
        const labels = issue.labels
          .map((l) => (typeof l === 'string' ? l : (l.name ?? '')))
          .filter(Boolean)

        const stage = readPipelineStage(labels)
        // A closed issue without a pipeline label is genuinely merged/done.
        // If it still has a pipeline label (e.g. after a reset), respect that label.
        const uiStatus = (issue.state === 'closed' && !stage) ? 'merged' : toUiStatus(stage)

        const branch = branchName(issue.title, issue.number)
        const pr = prByBranch.get(branch) ?? prByIssueNumber.get(issue.number) ?? null

        // Get latest task attempt from store
        const latestTask = taskStore?.getLatestTask(issue.number)

        return {
          number: issue.number,
          nodeId: issue.node_id,
          title: issue.title,
          labels: labels.filter((l) => !l.startsWith('pipeline:')),
          author: issue.user?.login ?? 'unknown',
          body: issue.body ?? '',
          status: uiStatus,
          pipelineStage: stage ?? (issue.state === 'closed' ? 'done' : 'todo'),
          assignee: null,     // backend agents are anonymous
          reviewer: null,
          pr,
          branch: stage && stage !== 'todo' && stage !== 'done' ? branch : null,
          filesChanged: 0,
          additions: 0,
          deletions: 0,
          createdAt: relativeTime(issue.created_at),
          mergedAt: issue.closed_at ? relativeTime(issue.closed_at) : null,
          htmlUrl: issue.html_url,
          attempt: latestTask?.attempt ?? 0,
        }
      })
    }
  )

  ipcMain.handle(
    IPC.GET_TASKS,
    async (_, { projectId, issueNumber }: { projectId: string; issueNumber?: number }): Promise<TaskRecord[]> => {
      const taskStore = manager.getTaskStore(projectId)
      if (!taskStore) return []
      return taskStore.listTasks(issueNumber)
    }
  )

  ipcMain.handle(
    IPC.GET_ACTIVITY,
    async (_, { projectId }: { projectId: string }): Promise<ActivityRecord[]> => {
      const taskStore = manager.getTaskStore(projectId)
      if (!taskStore) return []
      return taskStore.listActivity(400)
    }
  )

  ipcMain.handle(
    IPC.TRIGGER_MANUAL_STEP,
    async (
      _,
      {
        projectId,
        issueNumber,
        options,
      }: { projectId: string; issueNumber: number; options?: { skillPath?: string } }
    ): Promise<void> => {
      await manager.triggerManualStep(projectId, issueNumber, options)
    }
  )

  ipcMain.handle(
    IPC.CREATE_ISSUE,
    async (_, { projectId, input }: { projectId: string; input: CreateIssueInput }): Promise<CreateIssueResult> => {
      const projectConfig = manager.getProjects().find((p) => p.id === projectId)
      if (!projectConfig) return { ok: false, error: 'Project not found' }

      const client = createGitHubClient(projectConfig)
      try {
        const resp = await client.issues.create({
          owner: projectConfig.githubOwner,
          repo: projectConfig.githubRepo,
          title: input.title,
          body: input.body ?? '',
          labels: input.labels ?? [],
        })
        const issue = resp.data
        const issueUI: IssueUI = {
          number: issue.number,
          nodeId: issue.node_id,
          title: issue.title,
          labels: (issue.labels as Array<string | { name?: string }>)
            .map((l) => (typeof l === 'string' ? l : (l.name ?? '')))
            .filter(Boolean),
          author: issue.user?.login ?? 'unknown',
          body: issue.body ?? '',
          status: 'queued',
          pipelineStage: 'todo',
          assignee: null,
          reviewer: null,
          pr: null,
          branch: null,
          filesChanged: 0,
          additions: 0,
          deletions: 0,
          createdAt: 'just now',
          mergedAt: null,
          htmlUrl: issue.html_url,
          attempt: 0,
        }
        return { ok: true, issue: issueUI }
      } catch (err) {
        return { ok: false, error: String(err) }
      }
    }
  )

  ipcMain.handle(
    IPC.CLOSE_ISSUE,
    async (_, { projectId, nodeId }: { projectId: string; nodeId: string }): Promise<{ ok: boolean; error?: string }> => {
      const projectConfig = manager.getProjects().find((p) => p.id === projectId)
      if (!projectConfig) return { ok: false, error: 'Project not found' }

      const client = createGitHubClient(projectConfig)
      try {
        await (client as any).graphql(
          `mutation DeleteIssue($issueId: ID!) {
            deleteIssue(input: { issueId: $issueId }) { clientMutationId }
          }`,
          { issueId: nodeId }
        )
        return { ok: true }
      } catch (err) {
        return { ok: false, error: String(err) }
      }
    }
  )
}
