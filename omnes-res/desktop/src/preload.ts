// The page's only door to the Windows app: sync status and the connect/disconnect/sync buttons.
import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';

contextBridge.exposeInMainWorld('omnesDesktop', {
  status: () => ipcRenderer.invoke('sync:status'),
  connect: (server: string, password: string, device: string) => ipcRenderer.invoke('sync:connect', String(server), String(password), String(device)),
  disconnect: () => ipcRenderer.invoke('sync:disconnect'),
  syncNow: () => ipcRenderer.invoke('sync:now'),
  onStatus: (cb: (s: unknown) => void) => {
    const h = (_e: IpcRendererEvent, s: unknown) => cb(s);
    ipcRenderer.on('sync:status', h);
    return () => ipcRenderer.removeListener('sync:status', h);
  },
});
