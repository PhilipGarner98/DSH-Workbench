import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { beforeEach, expect, it, onTestFinished, vi } from 'vitest'
import type { BrowserWindowConstructorOptions, MenuItemConstructorOptions } from 'electron'
import { readComputerProfile, saveComputerProfile } from '../src/computer-profile.ts'
import { runComputerPicker, type RemoteWindowOptions } from '../src/remote-window.ts'

const electron = await vi.hoisted(async () => {
  const { EventEmitter } = await import('node:events')
  const windows: FakeWindow[] = []
  const app = new EventEmitter()
  type Handler = (event: { sender: object; senderFrame: object }, ...args: string[]) => unknown
  const handlers = new Map<string, Handler>()
  const load = vi.fn<(window: FakeWindow, url: string) => Promise<void>>()
  const isolated = {
    setPermissionRequestHandler: vi.fn(), setPermissionCheckHandler: vi.fn(), setDevicePermissionHandler: vi.fn(),
    webRequest: { onBeforeRequest: vi.fn() },
  }
  class FakeWindow extends EventEmitter {
    private destroyed = false
    private url = ''
    menu: MenuItemConstructorOptions[] = []
    readonly webContents = Object.assign(new EventEmitter(), {
      mainFrame: { url: '' }, getURL: (): string => this.url,
      executeJavaScriptInIsolatedWorld: vi.fn(async () => true),
      setWindowOpenHandler: vi.fn(), navigationHistory: { clear: vi.fn() },
    })
    constructor(readonly options: BrowserWindowConstructorOptions) { super(); windows.push(this) }
    async loadFile(file: string): Promise<void> { this.webContents.mainFrame.url = pathToFileURL(file).href }
    loadURL(url: string): Promise<void> { return load(this, url) }
    navigate(url: string, status: number): void {
      this.url = url
      this.webContents.emit('did-navigate', {}, url, status)
    }
    destroy(): void { this.destroyed = true; this.emit('closed') }
    isDestroyed(): boolean { return this.destroyed }
    setMenu(menu: MenuItemConstructorOptions[]): void { this.menu = menu }
    removeMenu(): void {}
    setProgressBar(): void {}
    setTitle(): void {}
    show(): void {}
    isMinimized(): boolean { return false }
    focus(): void {}
    event(): { sender: object; senderFrame: object } {
      return { sender: this.webContents, senderFrame: this.webContents.mainFrame }
    }
  }
  return {
    windows, handlers, load, app, isolated, FakeWindow,
    exports: {
      app, BrowserWindow: FakeWindow,
      ipcMain: {
        handle: (name: string, handler: Handler) => handlers.set(name, handler),
        removeHandler: (name: string) => handlers.delete(name),
      },
      Menu: {
        getApplicationMenu: () => null, buildFromTemplate: (items: MenuItemConstructorOptions[]) => items,
        setApplicationMenu: vi.fn(),
      },
      session: { fromPartition: vi.fn(() => isolated) },
    },
  }
})
vi.mock('electron', () => electron.exports)

let options: RemoteWindowOptions
beforeEach(async () => {
  vi.clearAllMocks()
  electron.windows.length = 0
  electron.handlers.clear()
  const dir = await mkdtemp(join(tmpdir(), 'dsh-computer-ui-'))
  onTestFinished(() => rm(dir, { recursive: true, force: true }))
  options = { userData: dir, assets: '/assets', preload: '/preload-computer.cjs', language: 'sv', localAvailable: true, onFocus: vi.fn() }
})

it('only the packaged picker can select an execution computer; a server gets an isolated window without a preload', async () => {
  const run = runComputerPicker(options)
  await vi.waitFor(() => { expect(electron.handlers.has('dsh-computer:select')).toBe(true) })
  const select = electron.handlers.get('dsh-computer:select')!
  const picker = electron.windows[0]!
  expect(() => select({ ...picker.event(), senderFrame: {} }, 'local', '')).toThrow()
  expect(select(picker.event(), 'remote', 'http://nuc')).toBe('invalid')
  electron.load.mockImplementationOnce(async (window, url) => {
    expect(url).toBe('http://127.0.0.1:3080/?token=bootstrap')
    window.navigate('http://127.0.0.1:3080/', 200)
  })
  select(picker.event(), 'remote', 'http://127.0.0.1:3080/?token=bootstrap')
  await vi.waitFor(async () => {
    expect(await readComputerProfile(options.userData)).toEqual({ mode: 'remote', origin: 'http://127.0.0.1:3080' })
  })
  const remote = electron.windows[1]!
  expect(remote.options.webPreferences).toMatchObject({ sandbox: true, webSecurity: true, nodeIntegration: false, contextIsolation: true })
  expect(remote.options.webPreferences).not.toHaveProperty('preload')
  expect(electron.handlers.size).toBe(0)
  expect(remote.webContents.navigationHistory.clear).toHaveBeenCalledOnce()
  const locked = vi.fn()
  remote.webContents.emit('will-frame-navigate', { url: 'file:///local', preventDefault: locked })
  expect(locked).toHaveBeenCalledOnce()
  remote.destroy()
  expect(await run).toBe('quit')
  expect(electron.app.listenerCount('window-all-closed')).toBe(0)
})

it('reopens the picker on failed reconnect and can switch back to a local Host', async () => {
  await saveComputerProfile(options.userData, { mode: 'remote', origin: 'https://nuc.example' })
  electron.load.mockRejectedValueOnce(new Error('offline'))
  const run = runComputerPicker(options)
  await vi.waitFor(() => { expect(electron.handlers.has('dsh-computer:view')).toBe(true) })
  const event = electron.windows[1]!.event()
  expect(electron.handlers.get('dsh-computer:view')!(event))
    .toMatchObject({ problem: 'offline', origin: 'https://nuc.example' })
  electron.handlers.get('dsh-computer:select')!(event, 'local', '')
  expect(await run).toBe('local')
  expect(await readComputerProfile(options.userData)).toEqual({ mode: 'local' })
})

it('asks for a current sign-in link on a rejected or expired server cookie', async () => {
  await saveComputerProfile(options.userData, { mode: 'remote', origin: 'https://nuc.example' })
  electron.load.mockImplementationOnce(async (window, url) => { window.navigate(url, 401) })
  const run = runComputerPicker(options)
  await vi.waitFor(() => { expect(electron.handlers.has('dsh-computer:view')).toBe(true) })
  expect(electron.handlers.get('dsh-computer:view')!(electron.windows[1]!.event())).toMatchObject({ problem: 'auth' })
  electron.windows[1]!.destroy()
  expect(await run).toBe('quit')
})

it('explains how to upgrade an older server without showing its legacy interface', async () => {
  await saveComputerProfile(options.userData, { mode: 'remote', origin: 'https://nuc.example' })
  electron.load.mockImplementationOnce(async (window, url) => {
    window.webContents.executeJavaScriptInIsolatedWorld.mockResolvedValueOnce(false)
    window.navigate(url, 200)
  })
  const run = runComputerPicker(options)
  await vi.waitFor(() => { expect(electron.handlers.has('dsh-computer:view')).toBe(true) })
  const picker = electron.windows[1]!
  expect(electron.handlers.get('dsh-computer:view')!(picker.event())).toMatchObject({
    problem: 'updateHost', origin: 'https://nuc.example',
  })
  expect(electron.windows[0]?.options.show).toBe(false)
  picker.destroy()
  expect(await run).toBe('quit')
})

it('closes the owned local Host on exit and remembers local mode independent of its assigned port', async () => {
  await saveComputerProfile(options.userData, { mode: 'local' })
  const stop = vi.fn(async () => {})
  const lease = { url: new URL('http://127.0.0.1:41238/?token=local'), exited: new Promise(() => {}), stop }
  electron.load.mockImplementationOnce(async () => {}) // Packaged startup document.
  electron.load.mockImplementationOnce(async (window, url) => {
    expect(url).toBe(lease.url.href)
    window.navigate(lease.url.origin + '/', 200)
  })
  const run = runComputerPicker({ ...options, startLocal: async () => lease })
  await vi.waitFor(() => { expect(electron.windows[1]?.webContents.navigationHistory.clear).toHaveBeenCalledOnce() })
  const remote = electron.windows[1]!
  expect(remote.options.webPreferences).not.toHaveProperty('preload')
  remote.destroy()
  expect(await run).toBe('quit')
  expect(stop).toHaveBeenCalledOnce()
  expect(await readComputerProfile(options.userData)).toEqual({ mode: 'local' })
})
