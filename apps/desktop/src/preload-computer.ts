/** Narrow bridge for the packaged computer picker. Remote windows have no preload. */
import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('computerPicker', {
  view: () => ipcRenderer.invoke('dsh-computer:view'),
  select: (mode: string, address: string) => ipcRenderer.invoke('dsh-computer:select', mode, address),
})
