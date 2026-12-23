type GameInfo = import('./library').Release
type Settings = {selected:string,dev:boolean,width:number,height:number,fullscreen:boolean,sounds:boolean,folder:string}
type Snapshot = {launcherStatus:string,cover:string,versions:GameInfo[],prefs:Settings,version:string,sources:Record<string,string>}
interface Window{
  launcher:{command:(action:string,arg?:unknown)=>Promise<{error?:string,data:Snapshot}>,onStatus:(fn:(message:string)=>void)=>void}
  courts:Record<string,{name:string,club:string|null}>
}
const el=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T
const picker=el<HTMLSelectElement>('version'),widthPicker=el<HTMLSelectElement>('width')
const modal=document.querySelector('dialog')!
const playButton=el<HTMLButtonElement>('play')
const toggle=(id:string)=>el<HTMLInputElement>(id)
let state:Snapshot,focusId='',courtIndex=0,toastId=0
const triangle=document.createElement('span')
triangle.className='triangle'
playButton.prepend(triangle)
function showNotice(message:string){
  if(!message)return
  const toast=el('toast')
  toast.textContent=message
  toast.showPopover()
  clearTimeout(toastId)
  toastId=window.setTimeout(()=>toast.hidePopover(),5200)
}
let audio:AudioContext|undefined
function beep(){
  if(!state?.prefs.sounds)return
  audio??=new AudioContext()
  const oscillator=audio.createOscillator(),gain=audio.createGain(),t=audio.currentTime
  oscillator.type='square';oscillator.frequency.setValueAtTime(520,t);oscillator.frequency.setValueAtTime(780,t+.04)
  gain.gain.setValueAtTime(.035,t);gain.gain.exponentialRampToValueAtTime(.0001,t+.12)
  oscillator.connect(gain).connect(audio.destination);oscillator.start();oscillator.stop(t+.13)
}
document.addEventListener('click',e=>{if((e.target as HTMLElement).closest('button'))beep()},true)

const date=(s:string)=>new Date(s+'T00:00:00').toLocaleDateString('en-US',{day:'numeric',month:'short',year:'numeric'})
function latest(){
  const options=visible().filter(g=>g.installed&&g.channel!=='experimental')
  const rank=['stable','beta','alpha']
  return options.sort((a,b)=>b.id.split('-')[0].localeCompare(a.id.split('-')[0],'en',{numeric:true})||
    rank.indexOf(a.channel)-rank.indexOf(b.channel)||b.id.localeCompare(a.id,'en',{numeric:true}))[0]||state.versions[0]
}
function visible(){return state.versions.filter(g=>state.prefs.dev||g.channel==='stable')}
function showCourt(){
  const ids=Object.keys(window.courts),id=ids[courtIndex%ids.length],court=window.courts[id]
  el<HTMLImageElement>('photo').src='art/'+id+'.png'
  const badge=el<HTMLImageElement>('badge')
  badge.hidden=!court.club
  if(court.club)badge.src='art/'+id+'-badge.png'
  el('caption').textContent=court.name
}
el('court').onclick=()=>{courtIndex++;showCourt()}
function render(){
  const {versions,prefs}=state
  const poster=el<HTMLImageElement>('cover')
  if(poster.dataset.cover!==state.cover){
    poster.dataset.cover=state.cover
    poster.hidden=!state.cover
    poster.onerror=()=>{poster.hidden=true}
    if(state.cover)poster.src='dooramp://cover/'+state.cover
    else poster.removeAttribute('src')
  }
  const current=versions.find(v=>v.id===prefs.selected)
  const installed=visible().filter(v=>v.installed)
  const groupOf=(g:GameInfo)=>g.preview?'untagged builds':g.channel
  installed.sort((a,b)=>Number(!!b.preview)-Number(!!a.preview))
  picker.replaceChildren()
  for(const channel of new Set(installed.map(groupOf))){
    const group=document.createElement('optgroup')
    group.label=channel.toUpperCase()
    for(const g of installed.filter(g=>groupOf(g)===channel)){
      const short=g.preview?g.id.replace('-build.', ' • ').slice(0,-4):g.id
      group.append(new Option(short,g.id))
    }
    picker.append(group)
  }
  picker.value=prefs.selected;picker.title=prefs.selected
  picker.classList.toggle('long',prefs.selected.length>9)
  if(!current)picker.add(new Option('No games',''))
  el('channel').textContent=current&&current.id.length<=9?current.channel:''
  playButton.disabled=!current;picker.disabled=!current
  el('ready').hidden=!current
  el('count').textContent=versions.filter(g=>g.installed).length+' INSTALLED'
  const top=latest()
  el('latest').textContent=top.id
  el<HTMLButtonElement>('latest').disabled=!top.installed
  el('latest').onclick=()=>void send('select',top.id)
  document.querySelector('time')!.textContent=date(top.date).toUpperCase()
  el('headline').textContent=top.id==='v1.7.0-beta.1'?'Game day goes mobile':top.id==='v1.6.0'?'15 courts. Six new teams.':top.id+' is here'
  el('story').textContent=top.id==='v1.7.0-beta.1'?'New touch controls, a timed trampoline clock and rebalanced CPU opponents.':top.id==='v1.6.0'?'Pick your home court and hear the crowd react to every big play.':top.changelog
  el('fullnotes').textContent=top.changelog
  for(const key of ['dev','sounds','fullscreen'] as const)toggle(key).checked=prefs[key]
  widthPicker.replaceChildren()
  for(const w of [640,800,960,1280,1600,1920])widthPicker.add(new Option(w+' × '+w*.75,String(w)))
  widthPicker.value=String(prefs.width)
  if(!widthPicker.value||prefs.height!==prefs.width*.75){
    widthPicker.add(new Option('Custom • '+prefs.width+' × '+prefs.height,'custom'))
    widthPicker.value='custom'
  }
  el('launcherStatus').textContent=state.launcherStatus
  el('appVersion').textContent='Dooramp ’95 Launcher  '+state.version
  const status=Object.values(state.sources).filter(Boolean).join('  •  ')
  el('source').textContent=[status,prefs.folder].filter(Boolean).join('  /  ')||'Choose a private shared folder containing signed Dooramp releases.'
  el('schedule').textContent=state.sources.github
    ? 'Local builds refresh every 10 seconds. GitHub tags sync at launch and every 5 minutes while idle.'
    : 'New GitHub tags download at startup and every 5 minutes while idle, including alphas and betas. No folder required.'
  document.querySelector<HTMLButtonElement>('[data-action="check"]')!.disabled=!status&&!prefs.folder
  document.querySelector<HTMLButtonElement>('[data-action="disconnect"]')!.disabled=!prefs.folder

  if(modal.open&&!el('library').hidden)renderVersions()
}
function renderVersions(){
  const list=el('list'),data=visible()
  const selected=data.find(g=>g.id===focusId)||data.find(g=>g.id===state.prefs.selected)||data[0]
  const scroll=list.scrollTop
  focusId=selected.id
  list.replaceChildren()
  for(const channel of new Set(data.map(g=>g.channel))){
    const label=document.createElement('b')
    label.textContent=channel
    list.append(label)
    for(const g of data.filter(v=>v.channel===channel)){
      const button=document.createElement('button')
      button.textContent=g.id
      button.dataset.id=g.id
      const marker=document.createElement('span')
      marker.textContent=!g.installed?'＋':g.id===state.prefs.selected?'✓':''
      button.append(marker)
      button.onclick=()=>detail(g)
      list.append(button)
    }
  }
  list.scrollTop=scroll
  detail(selected)
}
function detail(g:GameInfo){
  focusId=g.id
  for(const b of document.querySelectorAll<HTMLButtonElement>('#list button')){
    b.setAttribute('aria-pressed',String(b.dataset.id===focusId))
    if(b.dataset.id===focusId)b.scrollIntoView({block:'nearest'})
  }
  el('current').textContent=g.id
  el('info').textContent=date(g.date)+'  •  '+(g.size/1048576).toFixed(2)+' MiB  •  '+(g.installed?'Installed':'Removed')
  el('changes').textContent=g.changelog;el('changes').scrollTop=0
  el('manage').textContent=g.installed?'Remove':'Install'
  el('manage').onclick=()=>void send(g.installed?'remove':'install',g.id)
  el<HTMLButtonElement>('choose').disabled=!g.installed
}
async function send(action:string,arg?:unknown){
  try{
    const result=await window.launcher.command(action,arg)
    if(result.error)throw Error(result.error)
    state=result.data
    if(action==='import')focusId=state.prefs.selected
    render()
    return true
  }catch(e){showNotice((e as Error).message);return false}
}
function openPanel(panel:string){
  for(const section of document.querySelectorAll('dialog section'))section.toggleAttribute('hidden',section.id!==panel)
  el('heading').textContent=panel==='library'?'Versions':panel==='options'?'Settings':'Release notes  /  '+latest().id
  if(!modal.open)modal.showModal()
  if(panel==='library'){focusId=state.prefs.selected;renderVersions()}
}
el('close').onclick=el('done').onclick=()=>modal.close()
el('versions').onclick=el('allversions').onclick=()=>openPanel('library')
el('settings').onclick=()=>openPanel('options')
el('notes').onclick=()=>openPanel('release')
el('choose').onclick=async()=>{if(await send('select',focusId))modal.close()}
for(const b of document.querySelectorAll<HTMLButtonElement>('button[data-action]')){
  b.onclick=()=>void send(b.dataset.action!,focusId)
}
for(const key of ['dev','sounds','fullscreen'])toggle(key).onchange=()=>void send('settings',{[key]:toggle(key).checked})
widthPicker.onchange=()=>void send('settings',{width:Number(widthPicker.value)})
picker.onchange=()=>void send('select',picker.value)
playButton.onclick=async()=>{
  playButton.disabled=true
  await send('play',picker.value)
  playButton.disabled=false
}
function navigate(d:number){
  const controls=[...document.querySelectorAll<HTMLElement>((modal.open?'dialog':'main')+' :is(button,select,input):enabled')].filter(c=>c.offsetWidth)
  const index=controls.indexOf(document.activeElement as HTMLElement)
  controls[(index<0?0:index+d+controls.length)%controls.length]?.focus()
}
document.addEventListener('keydown',e=>{
  if(e.altKey||e.ctrlKey||e.metaKey||!state||e.target instanceof HTMLSelectElement)return
  if(e.key==='ArrowUp'||e.key==='ArrowDown'){e.preventDefault();navigate(e.key==='ArrowUp'?-1:1)}
  if(!modal.open&&!e.repeat){
    if(e.code==='KeyV')el('versions').click()
    if(e.code==='KeyS')el('settings').click()
    if(e.code==='KeyR')el('notes').click()
    if(e.key==='Enter'&&e.target===document.body)playButton.click()
  }
})
let lastPad=0
function pad(){
  requestAnimationFrame(pad)
  if(!document.hasFocus()||!state)return
  const p=navigator.getGamepads().find(Boolean)
  if(!p)return
  const key=[12,13,14,15,0,1].findIndex(i=>p.buttons[i]?.pressed)+1
  if(key&&key!==lastPad){
    if(key<3)navigate(key===1?-1:1)
    const active=document.activeElement as HTMLElement
    if(active instanceof HTMLSelectElement&&key>=3&&key<=5){
      active.selectedIndex=(active.selectedIndex+(key===3?-1:1)+active.length)%active.length
      active.dispatchEvent(new Event('change'))
    }else if(key===5)(active===document.body?playButton:active).click()
    if(key===6)modal.close()
  }
  lastPad=key
}
showCourt()
window.launcher.onStatus(message=>{showNotice(message);void send('state')})
void send('state').then(()=>pad())
