import { app, BrowserWindow, ipcMain } from 'electron'
import { join, resolve } from 'node:path'
import { config as dotenvConfig } from 'dotenv'

// Load .env before any module that reads process.env (e.g. GITHUB_TOKEN)
dotenvConfig({ path: resolve(process.cwd(), '.env') })

import { CoordinatorManager } from '../src/coordinator-manager.js'
import { loadAllProjects } from '../src/config.js'
import { registerProjectsHandler } from './ipc/projects.js'
import { registerIssuesHandler } from './ipc/issues.js'
import { registerDiffHandler } from './ipc/diff.js'
import { registerSettingsHandler } from './ipc/settings.js'
import { registerAgentsHandler } from './ipc/agents.js'
import { registerEventForwarder } from './ipc/events.js'
import { IPC } from './ipc/ipc-types.js'

const isDev = !app.isPackaged

let mainWindow: BrowserWindow | null = null
let manager: CoordinatorManager | null = null

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 640,
    frame: false,
    backgroundColor: '#f5f5f0',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'hidden',
    trafficLightPosition: process.platform === 'darwin' ? { x: 14, y: 13 } : undefined,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  })

  if (isDev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
    mainWindow.webContents.openDevTools({ mode: 'detach' })
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

app.whenReady().then(() => {
  createWindow()

  // Load projects — gracefully handle missing GITHUB_TOKEN (demo mode)
  let projects: ReturnType<typeof loadAllProjects> = []
  try {
    projects = loadAllProjects()
  } catch (err) {
    console.warn('[main] Could not load projects (demo mode):', String(err))
  }

  manager = new CoordinatorManager(projects)

  // Register all IPC handlers
  registerProjectsHandler(manager)
  registerIssuesHandler(manager)
  registerDiffHandler(manager)
  registerSettingsHandler(manager)
  registerAgentsHandler(manager)

  if (mainWindow) {
    registerEventForwarder(mainWindow, manager)
  }

  // Window control
  ipcMain.on(IPC.WINDOW_CONTROL, (_, action: string) => {
    if (!mainWindow) return
    switch (action) {
      case 'close':    mainWindow.close(); break
      case 'minimize': mainWindow.minimize(); break
      case 'maximize': mainWindow.isMaximized() ? mainWindow.unmaximize() : mainWindow.maximize(); break
    }
  })

  // Do NOT auto-start — user must click "Run workflow" to start coordinators

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  manager?.stop()
  if (process.platform !== 'darwin') app.quit()
})
