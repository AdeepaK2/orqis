import { app, BrowserWindow, dialog, ipcMain, nativeTheme, screen, shell } from 'electron'
import { spawn, type ChildProcess } from 'child_process'
import { existsSync } from 'fs'
import { join, resolve } from 'path'

const BACKEND_PORT = Number(process.env.ORQIS_BACKEND_PORT ?? 8765)
const BACKEND_URL = `http://127.0.0.1:${BACKEND_PORT}`
/** apps/desktop/out/main → repository root */
const REPO_ROOT = resolve(__dirname, '../../../..')

let backend: ChildProcess | null = null

async function backendHealthy(): Promise<boolean> {
  try {
    const res = await fetch(`${BACKEND_URL}/api/health`, { signal: AbortSignal.timeout(800) })
    return res.ok
  } catch {
    return false
  }
}

interface EngineLaunch {
  python: string
  cwd: string
  env: Record<string, string>
}

/**
 * Development: the repository's .venv runs the engine from source, with data in .orqis/ and models in models/.
 * Installed app: the bundled Python in resources/engine (built by scripts/build-engine.ps1) runs the bundled
 * engine source, and everything it writes goes to the user's app-data folder so updates never touch it.
 */
function engineLaunch(): EngineLaunch | null {
  if (app.isPackaged) {
    const root = join(process.resourcesPath, 'engine')
    const python = join(root, 'python', process.platform === 'win32' ? 'python.exe' : 'bin/python3')
    if (!existsSync(python)) return null
    const userData = app.getPath('userData')
    return {
      python,
      cwd: root,
      env: {
        PYTHONPATH: [join(root, 'packages'), root].join(process.platform === 'win32' ? ';' : ':'),
        PYTHONNOUSERSITE: '1',
        PYTHONUTF8: '1',
        ORQIS_DATA_DIR: join(userData, 'data'),
        ORQIS_MODELS_DIR: join(userData, 'models'),
        ORQIS_RESULTS_DIR: join(userData, 'experiments'),
        ORQIS_VERSION: app.getVersion()
      }
    }
  }
  const python = process.platform === 'win32' ? join(REPO_ROOT, '.venv', 'Scripts', 'python.exe') : join(REPO_ROOT, '.venv', 'bin', 'python')
  return existsSync(python) ? { python, cwd: REPO_ROOT, env: {} } : null
}

/** Start the Python engine unless it is already running (e.g. started by hand in a terminal). */
async function startBackend(): Promise<void> {
  if (process.env.ORQIS_NO_BACKEND === '1' || (await backendHealthy())) return
  const launch = engineLaunch()
  if (!launch) {
    console.warn(
      app.isPackaged
        ? '[engine] The bundled engine is missing from this build (run scripts/build-engine.ps1 before packaging). Running in demo mode.'
        : '[engine] .venv not found — create it (see README). Running in demo mode.'
    )
    return
  }
  backend = spawn(launch.python, ['-m', 'uvicorn', 'apps.api.main:app', '--host', '127.0.0.1', '--port', String(BACKEND_PORT), '--log-level', 'warning'], {
    cwd: launch.cwd,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    // The engine exits on its own if this app goes away (even on a crash).
    env: { ...process.env, ...launch.env, ORQIS_PARENT_PID: String(process.pid) }
  })
  backend.stdout?.on('data', (d) => process.stdout.write(`[engine] ${d}`))
  backend.stderr?.on('data', (d) => process.stderr.write(`[engine] ${d}`))
  backend.on('exit', (code) => {
    console.log(`[engine] exited with code ${code}`)
    backend = null
  })
}

function stopBackend(): void {
  if (!backend || backend.pid === undefined) return
  if (process.platform === 'win32') {
    // A venv's python.exe is a launcher that runs the real interpreter as a child: kill the whole tree.
    spawn('taskkill', ['/pid', String(backend.pid), '/T', '/F'], { windowsHide: true })
  } else {
    backend.kill()
  }
  backend = null
}

function createWindow(): void {
  // Fit the window to the screen it opens on (many laptops are ~1280×720 logical at 150% scaling).
  const { width: sw, height: sh } = screen.getPrimaryDisplay().workAreaSize
  const win = new BrowserWindow({
    width: Math.min(1480, Math.round(sw * 0.94)),
    height: Math.min(920, Math.round(sh * 0.94)),
    minWidth: Math.min(1024, sw),
    minHeight: Math.min(640, sh),
    frame: false,
    show: false,
    title: 'Orqis Studio',
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0f1210' : '#f6f7f6',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: false,
      additionalArguments: [`--orqis-backend=${BACKEND_URL}`]
    }
  })

  win.once('ready-to-show', () => win.show())

  // Open external links in the user's browser, never inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url)
    return { action: 'deny' }
  })

  const sendMaximized = (): void => win.webContents.send('window:maximized', win.isMaximized())
  win.on('maximize', sendMaximized)
  win.on('unmaximize', sendMaximized)

  if (!app.isPackaged && process.env['ELECTRON_RENDERER_URL']) {
    win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    win.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

ipcMain.on('window:minimize', (e) => BrowserWindow.fromWebContents(e.sender)?.minimize())
ipcMain.on('window:toggle-maximize', (e) => {
  const win = BrowserWindow.fromWebContents(e.sender)
  if (!win) return
  if (win.isMaximized()) win.unmaximize()
  else win.maximize()
})
ipcMain.on('window:close', (e) => BrowserWindow.fromWebContents(e.sender)?.close())

// Folder picker for connecting workspace folders (the renderer can't see absolute paths on its own).
ipcMain.handle('dialog:pick-folder', async (e) => {
  const win = BrowserWindow.fromWebContents(e.sender)
  const res = win ? await dialog.showOpenDialog(win, { properties: ['openDirectory'] }) : await dialog.showOpenDialog({ properties: ['openDirectory'] })
  return res.canceled ? null : res.filePaths[0] ?? null
})
// Open files the agents created with their default app, or reveal them in Explorer.
ipcMain.handle('shell:open-path', (_e, p: string) => (typeof p === 'string' && p ? shell.openPath(p) : 'invalid path'))
ipcMain.on('shell:show-item', (_e, p: string) => {
  if (typeof p === 'string' && p) shell.showItemInFolder(p)
})

app.whenReady().then(() => {
  void startBackend()
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('will-quit', stopBackend)

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
