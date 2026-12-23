import { _electron as electron } from 'playwright-core'
import { resolve,join } from 'node:path'
import { mkdirSync, mkdtempSync,readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const folder=resolve('.cache')
mkdirSync(folder,{recursive:true})
const testDir=mkdtempSync(join(folder,'run-'))
const starter=process.argv.includes('--starter')
const packed=starter||process.argv.includes('--packaged')
let exe=resolve("dist/win-unpacked/Dooramp '95 Launcher.exe")
if(starter){
 const {createHash}=await import('node:crypto')
 const version=JSON.parse(readFileSync('package.json')).version
 const key=createHash('sha256').update(readFileSync('dist/win-unpacked/resources/app.asar')).digest('hex').slice(0,12)
 exe=join(process.env.LOCALAPPDATA,'Dooramp95','Launcher',version+'-'+key,"Dooramp '95 Launcher.exe")
}
const app=await electron.launch({...(packed?{executablePath:exe,args:['--user-data-dir='+testDir,...(starter?['--proxy-server=http://127.0.0.1:1']:[])]}:{args:['.']}),env:{...process.env,DOORAMP_TEST_PROFILE:testDir},timeout:15000})
try{
 const home=await app.firstWindow({timeout:8000})
 home.setDefaultTimeout(4200)
 home.on('pageerror',e=>console.error('Home error',e.message))
 home.on('console',msg=>{if(msg.type()==='error')console.log(msg.text().slice(0,220))})
 await home.waitForTimeout(650)
 const snap=async name=>home.screenshot({animations:'disabled',path:join(folder,name+'.png')})
 await snap('home')
 const all=JSON.parse(readFileSync('games/manifest.json')).versions
 assert.equal(await home.locator('#version option').count(),all.length)
 assert.equal(await home.locator('#version').inputValue(),'v1.7.1')
 await home.locator('#versions').click()
 await snap('library')
 await home.locator('#dev').uncheck()
 await home.waitForFunction(()=>document.querySelectorAll('#list button').length===Array.from(document.querySelectorAll('#version option')).length&&document.querySelectorAll('#list button').length>0&&document.querySelectorAll('#list b').length===1)
 await home.locator('#dev').check()
 await home.waitForFunction(n=>document.querySelectorAll('#list button').length===n,all.length)
 await home.locator('#close').click()
 await home.locator('#settings').click()
 await snap('settings')
 await home.locator('#done').click()
 const ids=process.argv.includes('--all')?all.map(g=>g.id):['v1.6.0','v1.6.0-beta.2','playtest-1']
 for(const id of [...ids,ids[0]]){
  await home.selectOption('#version',id)
  await home.waitForFunction(async id=>(await window.launcher.command('state')).data.prefs.selected===id,id)
  const open=app.waitForEvent('window',{timeout:7000})
  await home.locator('#play').click()
  const win=await open
  win.setDefaultTimeout(5200)
  const errors=[]
  win.on('pageerror',e=>errors.push(e.message))
  win.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,160))})
  await win.waitForSelector('canvas')
  await win.waitForTimeout(id==='v1.6.0'?620:240)
  const data=await win.evaluate(()=>{
    const c=document.querySelector('canvas'),ctx=c.getContext('2d')
    const pixels=ctx.getImageData(0,0,c.width,c.height).data
    return [typeof require,typeof window.launcher,c.width,c.height,window.innerWidth,window.innerHeight,new Set(new Uint32Array(pixels.buffer)).size,localStorage.getItem('test'),navigator.getGamepads().length,location.protocol]
  })
  console.log(id,data.join(' '),errors)
  assert.deepEqual(data.slice(4,6),[960,720])
  assert.deepEqual(data.slice(0,4),['undefined','undefined',640,480])
  assert.ok(data[6]>32)
  assert.equal(data[9],'dooramp:')
  assert.equal(errors.length,0)
  if(id===ids[0]&&data[7]===null){
    await win.evaluate(()=>localStorage.setItem('test','saved'))
    await win.screenshot({path:join(folder,'game.png')})
    await win.keyboard.press('Enter')
    await win.waitForTimeout(300)
    await win.screenshot({path:join(folder,'match.png')})
    await win.keyboard.press('f')
    await win.waitForFunction(()=>!!document.fullscreenElement)
    await win.keyboard.press('f')
    await win.waitForFunction(()=>!document.fullscreenElement)
  }else if(id===ids[0])assert.equal(data[7],'saved')
  else assert.equal(data[7],null)
  await win.close()
  await home.waitForFunction(()=>document.visibilityState==='visible')
 }
 console.log('Game switching, storage isolation, fullscreen and return passed.')
}finally{await app.close()}
