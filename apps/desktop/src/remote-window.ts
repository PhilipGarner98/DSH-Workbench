/** Computer selection and server-only Electron lifecycle. The owning Host runs independently. */
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { app, BrowserWindow, ipcMain, Menu, session, type IpcMainInvokeEvent } from 'electron'
import { computerCopy } from './computer-copy.ts'
import { belongsToComputer, computerPartition, parseComputerAddress, readComputerProfile, saveComputerProfile } from './computer-profile.ts'

interface LocalLease {
  readonly url: URL
  readonly exited: Promise<unknown>
  stop(): Promise<void>
}

export interface RemoteWindowOptions {
  readonly userData: string
  readonly assets: string
  readonly preload: string
  readonly language: string
  readonly icon?: string
  readonly localAvailable: boolean
  readonly closing?: AbortSignal
  readonly startLocal?: (signal: AbortSignal, progress: (phase: 'installing' | 'starting') => void) => Promise<LocalLease>
  readonly onFocus: (focus: () => void) => void
}

type Choice = { mode: 'local' } | { mode: 'quit' } | { mode: 'remote'; url: URL }
type Problem = 'offline' | 'storage' | 'auth' | 'localFailed' | 'updateHost'
type VisitOutcome = 'quit' | 'choose' | Problem

function activate(window: BrowserWindow): void {
  if (window.isDestroyed()) return
  if (window.isMinimized()) window.restore()
  window.show()
  window.focus()
}

async function pick(options: RemoteWindowOptions, origin: string, problem?: Problem): Promise<Choice> {
  const page = join(options.assets, 'computer-picker.html')
  const pageUrl = pathToFileURL(page).href
  const copy = computerCopy(options.language)
  const window = new BrowserWindow({
    title: copy.title, width: 520, height: 550, minWidth: 340, minHeight: 420, show: false,
    ...(options.icon ? { icon: options.icon } : {}),
    webPreferences: { partition: 'agent-computer-picker', preload: options.preload, contextIsolation: true,
      nodeIntegration: false, sandbox: true, webSecurity: true, webviewTag: false },
  })
  options.onFocus(() => { activate(window) })
  window.removeMenu()
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-frame-navigate', (event) => { event.preventDefault() })
  const assertPicker = (event: IpcMainInvokeEvent): void => {
    if (window.isDestroyed() || event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame
      || event.senderFrame.url !== pageUrl) throw new Error('Rejected computer picker sender')
  }
  const choice = Promise.withResolvers<Choice>()
  ipcMain.handle('dsh-computer:view', (event) => {
    assertPicker(event)
    return { copy, language: options.language, localAvailable: options.localAvailable, origin, problem }
  })
  ipcMain.handle('dsh-computer:select', (event, mode: unknown, address: unknown) => {
    assertPicker(event)
    if (mode === 'local' && options.localAvailable) {
      choice.resolve({ mode: 'local' })
    } else {
      const url = mode === 'remote' ? parseComputerAddress(address) : undefined
      if (!url) return 'invalid'
      choice.resolve({ mode: 'remote', url })
    }
    return undefined
  })
  window.once('closed', () => { choice.resolve({ mode: 'quit' }) })
  try {
    await window.loadFile(page)
    if (!window.isDestroyed()) window.show()
    return await choice.promise
  } finally {
    ipcMain.removeHandler('dsh-computer:view')
    ipcMain.removeHandler('dsh-computer:select')
    if (!window.isDestroyed()) window.destroy()
  }
}

async function visit(options: RemoteWindowOptions, target: URL, local?: LocalLease): Promise<VisitOutcome> {
  const origin = target.origin
  const copy = computerCopy(options.language)
  const isolated = session.fromPartition(local ? 'agent-owned-local-host' : computerPartition(origin))
  isolated.setPermissionCheckHandler(() => false)
  isolated.setPermissionRequestHandler((_contents, _permission, finish) => { finish(false) })
  isolated.setDevicePermissionHandler(() => false)
  // Cookie scoping ignores ports. This partition must never send a Host cookie to a sibling listener.
  isolated.webRequest.onBeforeRequest((request, finish) => {
    const localResource = request.url.startsWith('data:') || request.url.startsWith('blob:')
    finish({ cancel: !localResource && !belongsToComputer(request.url, origin) })
  })
  const window = new BrowserWindow({
    width: 1280, height: 840, title: local ? 'Nod' : `Nod · ${origin}`, show: false,
    ...(options.icon ? { icon: options.icon } : {}),
    webPreferences: { session: isolated, contextIsolation: true, nodeIntegration: false,
      sandbox: true, webSecurity: true, webviewTag: false, navigateOnDragDrop: false },
  })
  options.onFocus(() => { activate(window) })
  const done = Promise.withResolvers<VisitOutcome>()
  if (local) void local.exited.then(() => { done.resolve('localFailed') }, () => { done.resolve('localFailed') })
  window.once('closed', () => { done.resolve('quit') })
  const previous = Menu.getApplicationMenu()
  const menu = Menu.buildFromTemplate([
    { label: app.name, submenu: [
      { label: copy.change, accelerator: 'CmdOrCtrl+Shift+K', click: () => { done.resolve('choose') } },
      { role: 'reload' }, { type: 'separator' }, { role: 'quit', label: copy.quit },
    ] },
    { label: copy.edit, role: 'editMenu' },
  ])
  if (process.platform === 'darwin') Menu.setApplicationMenu(menu)
  else window.setMenu(menu)
  const contents = window.webContents
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
  contents.on('will-attach-webview', (event) => { event.preventDefault() })
  contents.on('will-frame-navigate', (event) => {
    if (!belongsToComputer(event.url, origin)) event.preventDefault()
  })
  contents.on('will-redirect', (event, url) => { if (!belongsToComputer(url, origin)) event.preventDefault() })
  window.on('page-title-updated', (event) => { event.preventDefault() })
  let lastStatus = 0
  contents.on('did-navigate', (_event, _url, status) => { lastStatus = status })
  const timeout = setTimeout(() => { done.resolve('offline') }, 30_000)
  let saving: Promise<void> | undefined
  try {
    void window.loadURL(target.href).then(async () => {
      if (window.isDestroyed()) return
      if (lastStatus === 401 || lastStatus === 403) {
        done.resolve(local ? 'localFailed' : 'auth')
        return
      }
      if (lastStatus < 200 || lastStatus >= 400 || new URL(contents.getURL()).searchParams.has('token')) {
        done.resolve('offline')
        return
      }
      const compatible: unknown = await contents.executeJavaScriptInIsolatedWorld(1, [{
        code: 'document.querySelector(\'meta[name="dsh-workbench-client"]\')?.content === \'nod\'',
      }])
      if (window.isDestroyed()) return
      if (compatible !== true) {
        done.resolve(local ? 'localFailed' : 'updateHost')
        return
      }
      clearTimeout(timeout)
      window.show()
      contents.navigationHistory.clear()
      saving = saveComputerProfile(options.userData, local ? { mode: 'local' } : { mode: 'remote', origin })
        .catch(() => { done.resolve('storage') })
    }).catch(() => { done.resolve('offline') })
    return await done.promise
  } finally {
    clearTimeout(timeout)
    if (!window.isDestroyed()) window.destroy()
    if (process.platform === 'darwin') Menu.setApplicationMenu(previous)
    // An immediate switch to a different server must win over the previous origin's pending write.
    await saving
  }
}

async function visitLocal(options: RemoteWindowOptions, start: NonNullable<RemoteWindowOptions['startLocal']>): Promise<VisitOutcome> {
  const copy = computerCopy(options.language)
  const controller = new AbortController()
  const window = new BrowserWindow({
    title: copy.localStarting, width: 470, height: 245, show: true, minimizable: true,
    ...(options.icon ? { icon: options.icon } : {}),
    webPreferences: { partition: 'agent-local-progress', sandbox: true, contextIsolation: true, nodeIntegration: false },
  })
  window.removeMenu()
  options.onFocus(() => { activate(window) })
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-frame-navigate', (event) => { event.preventDefault() })
  const cancel = (): void => { controller.abort() }
  window.once('closed', cancel)
  window.setProgressBar(2)
  const html = '<!doctype html><meta charset="utf-8"><meta name="color-scheme" content="light dark">'
    + '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'">'
    + '<style>body{font:15px/1.5 system-ui;margin:28px}h1{font-size:20px;font-weight:500}progress{width:100%}</style>'
    + '<h1>' + copy.localSetup + '</h1><p>' + copy.localProgress + '</p><progress></progress>'
  let lease: LocalLease | undefined
  try {
    await window.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html))
    lease = await start(controller.signal, (phase) => {
      if (!window.isDestroyed()) window.setTitle(phase === 'installing' ? copy.localSetup : copy.localStarting)
    })
    if (controller.signal.aborted || options.closing?.aborted) return 'quit'
    window.removeListener('closed', cancel)
    window.destroy()
    return await visit(options, lease.url, lease)
  } catch {
    return controller.signal.aborted || options.closing?.aborted ? 'quit' : 'localFailed'
  } finally {
    if (!window.isDestroyed()) window.destroy()
    await lease?.stop()
  }
}

/**
 * Open the remembered execution computer or show selection, retrying rejected connections in the picker.
 * @param options - Packaged picker paths, locale and lifetime owner.
 * @returns Local startup requested, or the user's request to close the application.
 */
export async function runComputerPicker(options: RemoteWindowOptions): Promise<'local' | 'quit'> {
  const saved = await readComputerProfile(options.userData)
  let origin = saved.mode === 'remote' ? saved.origin : ''
  let choice: Choice | undefined = saved.mode === 'remote' ? { mode: 'remote', url: new URL(saved.origin) }
    : options.localAvailable && saved.mode === 'local' ? { mode: 'local' } : undefined
  if (choice?.mode === 'local' && !options.startLocal) return 'local'
  let problem: Problem | undefined
  // Windows may briefly have no windows while changing between the trusted picker and a Host partition.
  const changingWindows = (): void => {}
  app.on('window-all-closed', changingWindows)
  try {
    while (!options.closing?.aborted) {
      choice ??= await pick(options, origin, problem)
      if (choice.mode === 'quit') return 'quit'
      let result: VisitOutcome
      if (choice.mode === 'local') {
        if (!options.startLocal) {
          try { await saveComputerProfile(options.userData, { mode: 'local' }); return 'local' }
          catch { result = 'storage' }
        } else {
          result = await visitLocal(options, options.startLocal)
        }
      } else {
        origin = choice.url.origin
        result = await visit(options, choice.url)
      }
      if (result === 'quit') return 'quit'
      choice = undefined
      problem = result === 'choose' ? undefined : result
    }
    return 'quit'
  } finally {
    app.off('window-all-closed', changingWindows)
    options.onFocus(() => {})
  }
}
