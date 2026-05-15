import type { BrowserWindow } from 'electron'
import type { CoordinatorManager } from '../../src/coordinator-manager.js'
import { IPC } from './ipc-types.js'

export function registerEventForwarder(win: BrowserWindow, manager: CoordinatorManager): void {
  manager.onTickEvent((projectId, event) => {
    if (win.isDestroyed()) return
    win.webContents.send(IPC.TICK, { ...event, projectId, ts: Date.now() })

    if (event.type === 'stage-changed') {
      win.webContents.send(IPC.STAGE_CHANGED, {
        projectId,
        issueNumber: event.issueNumber,
        from: event.from,
        to: event.to,
        ts: Date.now(),
      })
    }

    if (event.type === 'agent-output') {
      win.webContents.send(IPC.AGENT_OUTPUT, {
        projectId,
        issueNumber: event.issueNumber,
        chunk: event.chunk,
        ts: Date.now(),
      })
    }
  })
}
