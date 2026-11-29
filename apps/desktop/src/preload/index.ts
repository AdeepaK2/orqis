import { contextBridge, ipcRenderer } from 'electron'

const api = {
  platform: process.platform,
  window: {
    minimize: (): void => ipcRenderer.send('window:minimize'),
    toggleMaximize: (): void => ipcRenderer.send('window:toggle-maximize'),
    close: (): void => ipcRenderer.send('window:close'),
    onMaximizedChange: (cb: (maximized: boolean) => void): (() => void) => {
      const listener = (_: unknown, value: boolean): void => cb(value)
      ipcRenderer.on('window:maximized', listener)
      return () => ipcRenderer.removeListener('window:maximized', listener)
    }
  }
}

export type OrqisBridge = typeof api

contextBridge.exposeInMainWorld('orqis', api)
