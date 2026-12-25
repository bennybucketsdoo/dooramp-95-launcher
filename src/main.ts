import { LauncherUpdates, running } from './launcher-updates'
import { syncOnline } from './online'
import { extractCover } from './covers'
import { SharedSettings } from './shared-settings'
import { Discovery } from './discovery'
import { app, BrowserWindow, WebContentsView, dialog, ipcMain, Menu, protocol, screen, session, shell } from 'electron'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { existsSync, readdirSync, statSync, readFileSync, writeFileSync, renameSync } from 'node:fs'
import { Library, Release } from './library'
import { allowsSignal, gamePolicy, supportsRooms } from './room-access'

app.setAppUserModelId('com.bennybucketsdoo.dooramp95.launcher')
protocol.registerSchemesAsPrivileged([{scheme:'dooramp',privileges:{standard:true,secure:true}}])
const profile=app.getPath('userData')
const updates=new LauncherUpdates(profile)
let launcherStatus='Checking launcher…',lastCheck=0,updating=false
const prefsPath=join(profile,'launcher.json')
const ui=join(__dirname,'../ui')
const homeURL=pathToFileURL(join(ui,'index.html')).href
const icon=join(ui,'icon.ico')
const defaults={selected:'v1.7.1',width:960,height:720,fullscreen:false,dev:true,sounds:false,folder:'',homeW:1100,homeH:575}
let prefs={...defaults}
let home:BrowserWindow,game:BrowserWindow|undefined,library:Library
let checking=false,quitting=false
const gameURL='dooramp://game/index.html'
function save(){
  writeFileSync(prefsPath+'.tmp',JSON.stringify(prefs,null,2))
  renameSync(prefsPath+'.tmp',prefsPath)
}
function notify(message:string){
  if(!home.isDestroyed()) home.webContents.send('changed',message)
}
function entry(id:unknown){
  const release=library.list().find(v=>v.id===id)
  if(!release) throw Error('Choose a version from the library.')
  return release
}
function snapshot(){
  const versions=library.list()
  const visible=versions.filter(v=>v.installed&&(prefs.dev||v.channel==='stable'))
  if(!visible.some(v=>v.id===prefs.selected)) prefs.selected=visible[0]?.id||''
  const cover=visible.find(v=>v.id===prefs.selected)?.sha256||''
  return {versions,prefs,version:running,launcherStatus,sources,cover}
}
function restrict(w:BrowserWindow){
  w.webContents.setWindowOpenHandler(()=>({action:'deny'}))
  w.webContents.on('will-navigate',event=>event.preventDefault())
  w.webContents.on('will-attach-webview',event=>event.preventDefault())
  w.webContents.on('will-prevent-unload',event=>event.preventDefault())
}
function gameSession(v:Release){
  return session.fromPartition('persist:build-'+v.sha256)
}
const artworkCache=new Map<string,ReturnType<typeof extractCover>>()
function serveArtwork(){
  session.defaultSession.protocol.handle('dooramp',req=>{
    const digest=/^dooramp:\/\/cover\/([a-f0-9]{64})$/.exec(req.url)?.[1]
    if(!digest||req.method!=='GET')return new Response(null,{status:404})
    const v=library.list().find(item=>item.installed&&item.sha256===digest)
    if(!v)return new Response(null,{status:404})
    try{
      if(!artworkCache.has(digest)){
        if(artworkCache.size>=3)artworkCache.delete(artworkCache.keys().next().value!)
        artworkCache.set(digest,extractCover(library.read(v.id)))
      }
      const art=artworkCache.get(digest)
      if(art)return new Response(new Uint8Array(art.bytes),{headers:{
        'Content-Type':art.mime,'X-Content-Type-Options':'nosniff','Cache-Control':'private, max-age=86400'
      }})
    }catch{ /* Leave the menu usable when a game is damaged. */ }
    return new Response(null,{status:404})
  })
}
const shared=new SharedSettings(profile)
// Read a previous version's settings on upgrade, even if the user immediately
// chooses a different game. Use a blank same-origin page, never the old game.
async function migrateSettings(selected:string){
  if(shared.initialized)return
  const candidates=library.list().map(v=>{
    const folder=join(profile,'Partitions','build-'+v.sha256,'Local Storage','leveldb')
    let time=0
    try{
      for(const name of readdirSync(folder))if(/\.(log|ldb)$/.test(name))
        time=Math.max(time,statSync(join(folder,name)).mtimeMs)
    }catch{}
    return {v,time}
  }).filter(c=>c.time).sort((a,b)=>Number(b.v.id===selected)-Number(a.v.id===selected)||b.time-a.time)
  for(const {v} of candidates){
    if(shared.initialized||quitting)return
    const ses=gameSession(v)
    const reader=new WebContentsView({webPreferences:{session:ses,nodeIntegration:false,contextIsolation:true,sandbox:true}})
    ses.protocol.handle('dooramp',()=>new Response('<!doctype html>',{headers:{'Content-Type':'text/html','Cache-Control':'no-store'}}))
    try{
      await reader.webContents.loadURL(gameURL)
      const raw=await reader.webContents.executeJavaScript("localStorage.getItem('dooramp95.settings.v1')")
      shared.seed(raw)
    }catch{ /* Try the next available profile. */ }
    finally{
      reader.webContents.close()
      ses.protocol.unhandle('dooramp')
    }
  }
}

function connectSettings(){
  for(const mode of ['load','save']){
    ipcMain.on('game-settings:'+mode,(event,raw)=>{
      if(!game||game.isDestroyed()||event.sender!==game.webContents||
        event.senderFrame!==game.webContents.mainFrame||event.senderFrame?.url!==gameURL){event.returnValue=false;return}
      try{
        event.returnValue=mode==='load'?shared.seed(raw):shared.save(raw)
      }catch{event.returnValue=false;notify('Could not save shared game settings.')}
    })
  }
}

function displaySize(width:number,height:number,launcher=false){
  const work=(home?screen.getDisplayMatching(home.getBounds()):screen.getPrimaryDisplay()).workAreaSize
  const scale=Math.min(1,(work.width-18)/width,(work.height-46)/height)
  return {width:Math.max(launcher?800:480,Math.round(width*scale)),height:Math.max(launcher?420:360,Math.round(height*scale))}
}
async function play(v:Release){
  if(game||!v.installed)throw Error('Select an installed version.')
  const bytes=library.read(v.id)
  const rooms=supportsRooms(v,bytes)
  const ses=gameSession(v)
  ses.setPermissionRequestHandler((_wc,perm,cb)=>cb(perm==='fullscreen'))
  ses.setPermissionCheckHandler((_wc,perm)=>perm==='fullscreen')
  ses.removeAllListeners('will-download')
  ses.on('will-download',event=>event.preventDefault())
  ses.webRequest.onBeforeRequest((d,done)=>{
    const internal=d.url===gameURL || d.url.startsWith('data:') || d.url.startsWith('blob:')
    done({cancel:!internal && !allowsSignal(rooms,d.resourceType,d.url)})
  })
  ses.protocol.handle('dooramp',req=>{
    if(req.url!==gameURL||req.method!=='GET')return new Response(null,{status:403})
    return new Response(new Uint8Array(bytes),{headers:{
      'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store',
      'Content-Security-Policy':gamePolicy(rooms)
    }})
  })
  const size=displaySize(prefs.width,prefs.height)
  const w=game=new BrowserWindow({...size,icon,show:false,useContentSize:true,minWidth:480,minHeight:360,
    backgroundColor:'#03060e',title:"Dooramp '95   •   "+v.id,autoHideMenuBar:true,
    webPreferences:{session:ses,preload:join(__dirname,"game-preload.js"),nodeIntegration:false,sandbox:true,contextIsolation:true,webSecurity:true,devTools:!app.isPackaged}})
  restrict(w)
  w.on('page-title-updated',e=>e.preventDefault())
  let htmlFull=false
  w.webContents.on('enter-html-full-screen',()=>{htmlFull=true;prefs.fullscreen=true})
  w.webContents.on('leave-html-full-screen',()=>{htmlFull=false;prefs.fullscreen=false})
  w.webContents.on('before-input-event',(e,i)=>{
    if(i.type!=='keyDown'||i.isAutoRepeat)return
    if(i.key==='F11'||(i.alt&&i.key==='Enter')){
      e.preventDefault()
      if(htmlFull)void w.webContents.executeJavaScript('document.exitFullscreen()',true).catch(()=>{})
      else if(w.isFullScreen())w.setFullScreen(false)
      else void w.webContents.executeJavaScript('document.documentElement.requestFullscreen()',true).catch(()=>{})
    }
    if(i.code==='KeyF'&&w.isFullScreen()&&!htmlFull){e.preventDefault();w.setFullScreen(false)}
  })
  w.on('enter-full-screen',()=>prefs.fullscreen=true)
  w.on('leave-full-screen',()=>prefs.fullscreen=false)
  w.on('resized',()=>{
    if(!w.isFullScreen()&&!htmlFull&&!w.isMaximized()&&!w.isMinimized()){
      const [width,height]=w.getContentSize()
      if(width>=460&&height>=320)Object.assign(prefs,{width,height})
    }
  })
  w.webContents.on('render-process-gone',(_e,d)=>{
    if(!w.isDestroyed())w.destroy()
    notify('Game closed ('+d.reason+'). Your library is available.')
  })
  w.on('closed',()=>{
    ses.protocol.unhandle('dooramp')
    game=undefined
    save()
    if(!quitting&&!home.isDestroyed()){home.show();home.focus();notify('')}
  })
  try{
    await w.loadURL(gameURL)
    if(w.isDestroyed())return
    w.show();home.hide();w.focus()
    if(prefs.fullscreen){
      // Enter the same DOM fullscreen mode that the game toggles with F.
      await w.webContents.executeJavaScript('document.documentElement.requestFullscreen()',true)
        .catch(()=>{if(!w.isDestroyed()) w.setFullScreen(true)})
    }
  }catch(error){if(!w.isDestroyed())w.destroy();throw error}
}
const ownerFile=join(profile,'owner.json')
let owner:Discovery|undefined
let cloud=false
let localBusy=false
const sources={local:'',git:'',github:'',feed:'Checking GitHub for game updates…'}
function openSources(){
  if(!existsSync(ownerFile))return
  try{
    const config=JSON.parse(readFileSync(ownerFile,'utf8'))
    if(typeof config.project!=='string'||!config.project)return
    owner=new Discovery(library,config.project,join(profile,'release-mirror.git'))
    cloud=config.github===true
    sources.local='Checking local builds…'
    if(cloud){sources.github='Checking GitHub…';sources.feed=''}
  }catch{sources.local='Check owner.json'}
}
function reconcile(before:Release[],message=''){
  const versions=library.list()
  const previous=before.find(v=>v.id===prefs.selected)
  if(previous&&!versions.some(v=>v.id===prefs.selected)){
    const next=versions.find(v=>v.sha256===previous.sha256)
    if(next){prefs.selected=next.id;save()}
  }
  const added=versions.filter(v=>v.installed&&!before.some(b=>b.id===v.id))
  if(added.length){
    const title=added.length===1?added[0].id:added.length+' builds'
    notify('Added '+title+(added.some(v=>v.channel!=='stable')&&!prefs.dev?' • Enable development builds in Versions.':''))
  }else if(message)notify(message)
  return added.length
}
async function scanLocal(manual=false){
  if(!owner||localBusy||quitting)return 0
  localBusy=true
  const start=library.list(),last=sources.local+sources.git
  try{
    try{await owner.refs();sources.git=''}catch{sources.git='Local Git unavailable'}
    try{await owner.files();sources.local='Local builds active'}catch{sources.local='Check local build files'}
    const n=reconcile(start)
    if(!n&&(manual||last!==sources.local+sources.git))notify('')
    return n
  }finally{localBusy=false}
}
async function checkLauncher(manual:boolean){
  if(updating||(!manual&&Date.now()-lastCheck<15*60_000))return
  updating=true
  lastCheck=Date.now()
  try{
    const previous=launcherStatus
    launcherStatus=await updates.check()
    notify(previous!==launcherStatus&&launcherStatus.includes('reopen')?launcherStatus:'')
  }catch{
    launcherStatus='Could not verify launcher updates • retrying later'
    notify('')
  }finally{updating=false}
}
async function check(manual:boolean){
  void checkLauncher(manual)
  if(checking){if(manual)notify('Already checking for new builds…');return}
  checking=true
  try{
    if(manual)notify('Checking for new builds…')
    const local=await scanLocal(manual)
    const before=library.list()
    let warning=''
    if(prefs.folder){
      try{await library.update(prefs.folder)}catch(e){warning='Update folder unavailable. '+(e as Error).message}
    }
    if(owner&&cloud){
      try{
        await owner.github()
        sources.github='GitHub checked '+new Date().toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})
      }catch{
        sources.github='GitHub unavailable • retrying automatically'
        if(manual)warning='GitHub unavailable. Check your connection and Git sign-in.'
      }
    }else{
      try{
        const {failed}=await syncOnline(library)
        sources.feed=failed.length?'Could not verify '+failed[0]+' • retrying':
          'GitHub checked '+new Date().toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})
        if(manual&&failed.length)warning=sources.feed
      }catch{
        sources.feed='GitHub unavailable • retrying automatically'
        if(manual)warning='Update unavailable. Your installed games are ready to play.'
      }
    }
    const n=reconcile(before,warning||(manual&&!local?'No new builds found.':''))
    if(!n&&!warning)notify('')
  }finally{checking=false}
}
async function command(action:string,arg:unknown){
  if(game&&action!=='state')throw Error('Close the game first.')
  switch(action){
    case 'state':return snapshot()
    case 'select': case 'play':{
      const v=entry(arg)
      if(!v.installed)throw Error('Install this version first.')
      prefs.selected=v.id
      if(v.channel!=='stable')prefs.dev=true
      save()
      if(action==='play')await play(v)
      break
    }
    case 'settings':{
      const a=arg as Partial<typeof prefs>
      for(const key of ['sounds','dev','fullscreen'] as const)if(typeof a[key]==='boolean')prefs[key]=a[key]
      if([640,800,960,1280,1600,1920].includes(Number(a.width))){prefs.width=Number(a.width);prefs.height=prefs.width*0.75}
      break
    }
    case 'folder':{
      const r=await dialog.showOpenDialog(home,{title:'Choose a private Dooramp update folder',properties:['openDirectory']})
      if(!r.canceled){prefs.folder=r.filePaths[0];save();await check(true)}
      break
    }
    case 'disconnect':prefs.folder='';break
    case 'check':await check(true);break
    case 'import':{
      const result=await dialog.showOpenDialog(home,{title:'Import a trusted Dooramp game',properties:['openFile'],filters:[{name:'Dooramp game',extensions:['html','zip']}]})
      if(!result.canceled){
        prefs.selected=library.importFile(result.filePaths[0]);prefs.dev=true
        if(!entry(prefs.selected).installed)library.install(prefs.selected)
        notify('Imported '+prefs.selected)
      }
      break
    }
    case 'reset':{
      const result=await dialog.showMessageBox(home,{type:'warning',buttons:['Cancel','Reset game settings'],defaultId:0,cancelId:0,
        message:'Reset shared game settings?',detail:'All versions will use default game options on their next launch. Season saves and launcher settings stay intact.'})
      if(result.response===1){
        shared.save(null)
        notify('Shared game settings reset.')
      }
      break
    }
    case 'remove':{
      const v=entry(arg)
      const result=await dialog.showMessageBox(home,{type:'warning',buttons:['Cancel','Remove'],defaultId:0,cancelId:0,
        message:'Remove '+v.id+'?',detail:'You can reinstall it offline. Saved preferences will be kept.'})
      if(result.response===1){library.remove(v.id);notify('Removed from installed versions.')}
      break
    }
    case 'install':library.install(entry(arg).id);break
    case 'files':shell.showItemInFolder(library.pathFor(entry(arg).id));break
    default:throw Error('Unknown action.')
  }
  const result=snapshot()
  save()
  return result
}
async function start(){
  Menu.setApplicationMenu(null)
  if(existsSync(prefsPath)){
    try{
      const data=JSON.parse(readFileSync(prefsPath,'utf8'))
      for(const key of Object.keys(defaults) as (keyof typeof defaults)[]){
        if(typeof data[key]===typeof defaults[key])Object.assign(prefs,{[key]:data[key]})
      }
    }catch{ /* A broken settings file must not block offline play. */ }
  }
  library=new Library(join(app.isPackaged?process.resourcesPath:app.getAppPath(),'games'),profile)
  openSources()
  serveArtwork()
  connectSettings()
  const size=displaySize(prefs.homeW,prefs.homeH,true)
  home=new BrowserWindow({...size,show:false,icon,minWidth:816,minHeight:470,useContentSize:true,title:"Dooramp '95 Launcher",
    backgroundColor:'#020714',webPreferences:{preload:join(__dirname,'preload.js'),sandbox:true,contextIsolation:true,nodeIntegration:false,devTools:!app.isPackaged}})
  restrict(home)
  home.on('resized',()=>{
    if(!home.isMaximized()&&!home.isMinimized())[prefs.homeW,prefs.homeH]=home.getContentSize()
  })
  home.on('close',()=>{quitting=true;if(game)game.destroy();save()})
  ipcMain.handle('launcher',async(e,action,arg)=>{
    if(e.sender!==home.webContents||e.senderFrame!==home.webContents.mainFrame||e.senderFrame.url!==homeURL)throw Error('Unauthorized window.')
    try{return {data:await command(action,arg)}}catch(err){return {error:(err as Error).message}}
  })
  await migrateSettings(prefs.selected).catch(()=>{ /* Games can still supply existing preferences on launch. */ })
  await home.loadURL(homeURL)
  home.show()
  try{updates.healthy()}catch{}
  void check(false)
  if(owner){
    home.on('focus',()=>{if(!game)void scanLocal()})
    setInterval(()=>{if(!game)void scanLocal()},10_000).unref()
  }
  setInterval(()=>{if(!game)void check(false)},5*60_000).unref()
}
app.on('before-quit',()=>quitting=true)
app.on('window-all-closed',()=>app.quit())
  app.on('second-instance',()=>{const w=game||home;if(w){if(w.isMinimized())w.restore();w.show();w.focus()}})
  app.whenReady().then(start).catch(e=>{dialog.showErrorBox('Dooramp Launcher',String(e));app.quit()})
