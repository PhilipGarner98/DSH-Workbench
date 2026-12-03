/** Native desktop shell with its own local Host or a connection to an independently running server. */
import { app, BrowserWindow, dialog } from 'electron'
import { dirname, join } from 'node:path'
import { runComputerPicker } from '../src/remote-window.ts'
import { startLocalHost } from './local-host.mjs'

app.setName('DSH Workbench')
if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  let focusWindow = () => {}
  let finished = false
  const closing = new AbortController()
  app.on('second-instance', () => focusWindow())
  app.on('activate', () => focusWindow())
  app.on('window-all-closed', () => {})
  app.on('before-quit', event => {
    if (finished) return
    event.preventDefault()
    closing.abort()
    // The local owner finishes its Host disposal before this process can exit.
    for (const window of BrowserWindow.getAllWindows()) window.destroy()
  })
  app.whenReady().then(async () => {
    const userData = app.getPath('userData')
    await runComputerPicker({
      userData, closing: closing.signal,
      assets: join(import.meta.dirname, 'renderer'),
      icon: join(import.meta.dirname, 'renderer', 'nod-logo.png'),
      preload: join(import.meta.dirname, 'preload-computer.cjs'),
      language: app.getLocale(), localAvailable: true,
      startLocal: (signal, progress) => startLocalHost({
        userData, resources: dirname(app.getAppPath()), owner: join(import.meta.dirname, 'host-owner.mjs'),
      }, signal, progress),
      onFocus(focus) { focusWindow = focus },
    })
  }).catch(() => {
    if (!closing.signal.aborted) dialog.showErrorBox('DSH Workbench', 'The app could not start. Extract the complete ZIP and try again.')
  }).finally(() => { finished = true; app.quit() })
}
