// The sandbox's isolated world shares localStorage with the game. No IPC
// object or privileged API is exposed to game code.
import {ipcRenderer} from 'electron'

if(process.isMainFrame&&location.href==='dooramp://game/index.html'){
  const key='dooramp95.settings.v1'
  try{
    let previous:string|null=localStorage.getItem(key)
    const incoming=ipcRenderer.sendSync('game-settings:load',previous)
    if(typeof incoming==='string')localStorage.setItem(key,incoming)
    else if(incoming===null)localStorage.removeItem(key)
    previous=localStorage.getItem(key)
    const capture=()=>{
      const raw=localStorage.getItem(key)
      if(raw===previous)return
      if(ipcRenderer.sendSync('game-settings:save',raw))previous=raw
    }
    window.addEventListener('pagehide',capture)
    window.addEventListener('beforeunload',capture)
    document.addEventListener('visibilitychange',capture)
    window.setInterval(capture,500)
  }catch{ /* Storage failures must not stop the game. */ }
}
