import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('launcher', {
  command: (action:string, value?:unknown) => ipcRenderer.invoke('launcher',action,value),
  onStatus: (handler:(message:string)=>void) =>
    ipcRenderer.on('changed',(_event, message:string)=>handler(message))
})
