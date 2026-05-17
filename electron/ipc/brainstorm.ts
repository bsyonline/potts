import { ipcMain } from 'electron'
import { IPC } from './ipc-types.js'
import type { BrainstormService } from '../../src/brainstorm-service.js'

export function registerBrainstormHandler(service: BrainstormService): void {
  ipcMain.handle(IPC.GET_BRAINSTORM_SESSION, async (_, projectId: string) => service.getBrainstormSession(projectId))
  ipcMain.handle(IPC.APPEND_BRAINSTORM_MESSAGE, async (_, projectId: string, message: string) => service.appendBrainstormMessage(projectId, message))
  ipcMain.handle(IPC.RUN_BRAINSTORM_TURN, async (event, projectId: string, sessionId: string) => {
    const sender = event.sender
    const onChunk = (chunk: string) => {
      if (sender.isDestroyed()) return
      sender.send(IPC.BRAINSTORM_CHUNK, { projectId, sessionId, chunk, ts: Date.now() })
    }
    return service.runBrainstormTurn(projectId, sessionId, onChunk)
  })
  ipcMain.handle(IPC.GENERATE_PLAN_FROM_BRAINSTORM, async (_, projectId: string, sessionId: string) => service.generatePlanFromBrainstorm(projectId, sessionId))
  ipcMain.handle(IPC.LIST_ISSUE_DRAFTS, async (_, projectId: string, sessionId: string, planVersion: number) => service.listIssueDrafts(projectId, sessionId, planVersion))
  ipcMain.handle(IPC.CREATE_ISSUES_FROM_DRAFTS, async (_, projectId: string, drafts: Array<{ draftId: number; title: string; body: string; labels: string[] }>) => service.createIssuesFromDrafts(projectId, drafts))
}
