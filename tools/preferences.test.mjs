import assert from 'node:assert/strict'
import { _electron as electron } from 'playwright-core'
import { mkdtempSync,mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

mkdirSync('.cache',{recursive:true})
const profile=mkdtempSync(resolve('.cache/restart-'))
async function run(fn){
  const app = await electron.launch({args:['.'],env:{...process.env,DOORAMP_TEST_PROFILE:profile}})
  try{
    const home=await app.firstWindow()
    home.setDefaultTimeout(5000)
    await home.waitForSelector('#play:enabled')
    const send=async(action,value)=>{
      const res=await home.evaluate(([a,b])=>window.launcher.command(a,b),[action,value])
      assert.equal(res.error,undefined)
      return res.data
    }
    async function play(){
      const next=app.waitForEvent('window',{timeout:6000})
      await home.locator('#play').click()
      const game=await next
      game.setDefaultTimeout(5000)
      await game.waitForSelector('canvas')
      return game
    }
    await fn(app,home,send,play)
  }finally{await app.close()}
}
const id='v1.6.0-alpha.4.1.1'
await run(async(app,home,send,play)=>{
  await home.selectOption('#version',id)
  await send('settings',{width:800,sounds:true,fullscreen:true})
  const game=await play()
  await game.waitForTimeout(600)
  assert.equal(await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().some(w=>w.isFullScreen())),true)


  await game.keyboard.press('f')
  await game.waitForTimeout(550)

  await game.waitForFunction(()=>innerWidth===800&&innerHeight===600)
  await game.evaluate(()=>localStorage.setItem('reset-marker','saved'))
  await game.close()
  await home.waitForFunction(()=>document.visibilityState==='visible')
  assert.equal((await send('state')).prefs.fullscreen,false)
})
await run(async(app,home,send,play)=>{
  const {prefs}=await send('state')
  assert.equal(prefs.selected,id)
  assert.equal(prefs.width,800)
  assert.ok(prefs.sounds)
  const game=await play()
  assert.equal(await game.evaluate(()=>localStorage.getItem('reset-marker')),'saved')
  await game.close()
  await home.waitForFunction(()=>document.visibilityState==='visible')
  await app.evaluate(({dialog})=>{dialog.showMessageBox=async()=>({response:1,checkboxChecked:false})})
  await send('reset',id)
  const fresh=await play()
  assert.equal(await fresh.evaluate(()=>localStorage.getItem('reset-marker')),'saved')
  await fresh.close()
  await home.waitForFunction(()=>document.visibilityState==='visible')
  const removed=await send('remove',id)
  assert.equal(removed.versions.find(v=>v.id===id).installed,false)
  assert.ok((await send('install',id)).versions.find(v=>v.id===id).installed)
  console.log('Fullscreen startup, F, restart, profile reset, restore and remembered selection passed')
})
