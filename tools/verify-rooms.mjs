// Live cross-play check. Use a fresh launcher profile and the actual game bytes.
// From Files: node tools/verify-rooms.mjs "path/to/Dooramp 95.html" [--packaged] [--import]
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium, _electron as electron } from 'playwright-core'

const html=resolve(process.argv[2]),packed=process.argv.includes('--packaged')
const require=createRequire(resolve('package.json'))
const {Library}=require('./out/library.js')
const dir=resolve(process.env.DOORAMP_TEST_ROOT||'.cache')
mkdirSync(dir,{recursive:true})
const profile=mkdtempSync(join(dir,'online-'))
const library=new Library(resolve('games'),profile)
const selected=process.argv.includes('--import')?library.importFile(html):
  library.discover(readFileSync(html),new Date().toISOString().slice(0,10),'Test preview')
assert.ok(selected)
writeFileSync(join(profile,'launcher.json'),JSON.stringify({selected,dev:true}))
const executablePath=process.env.DOORAMP_TEST_EXE||(packed?resolve("dist/win-unpacked/Dooramp '95 Launcher.exe"):require('electron'))
const app=await electron.launch({executablePath,args:packed?['--user-data-dir='+profile]:[resolve('.')],
  env:{...process.env,DOORAMP_TEST_PROFILE:profile},timeout:25000})
let browser
const errors=[],key=async(p,...keys)=>{for(const k of keys)await p.keyboard.press(k)}
const wait=async(p,fields,timeout=26000)=>{
  await p.waitForFunction(f=>{
    const state=document.querySelector('#game')?.dataset
    return state && (state.roomError && !f.roomError || Object.entries(f).every(([k,value])=>state[k]===String(value)))
  },fields,{timeout})
  const s=await p.locator('#game').evaluate(c=>({...c.dataset}))
  assert.equal(s.roomError,fields.roomError??'',s.roomError)
  return s
}
const down='ArrowDown',enter='Enter'
try{
  const home=await app.firstWindow({timeout:14000})
  await home.waitForFunction(id=>document.querySelector('#version')?.value===id,selected)
  console.log('Launcher version:',await home.locator('#appVersion').textContent())
  const win=app.waitForEvent('window',{timeout:10000})
  await home.locator('#play').click()
  const game=await win
  game.on('pageerror',e=>errors.push(e.message))
  game.on('console',m=>{
    if(m.text().includes('Content Security Policy'))console.log('Content policy:',m.text().replace(/\?[^' ]+/g,'?…').slice(0,170))
  })
  await wait(game,{screen:'home'})
  assert.deepEqual(await game.evaluate(()=>[location.protocol,typeof require,typeof window.launcher]),['dooramp:','undefined','undefined'])
  await key(game,down,enter,enter)
  const {room}=await wait(game,{screen:'room',seat:0,members:1})
  assert.match(room,/^[A-Z2-9]{6}$/)
  console.log('Created Internet room in the launcher')
  browser=await chromium.launch({channel:'chrome',headless:true})
  const web=await browser.newPage()
  web.on('pageerror',e=>errors.push(e.message))
  await web.goto(pathToFileURL(html).href)
  await wait(web,{screen:'home'})
  const joinRoom=async(p,code)=>{
    if(await p.locator('#game').getAttribute('data-screen')==='home')await key(p,down,enter)
    await key(p,down,enter)
    await wait(p,{screen:'join'})
    await p.locator('#room-entry').fill(code)
    await key(p,enter)
    await wait(p,{screen:'room',seat:1,room:code})
  }
  async function play(host,guest){
    await wait(host,{members:2})
    await key(guest,enter)
    await wait(host,{ready:1})
    await key(host,enter)
    await wait(host,{ready:2})
    await key(host,'ArrowUp',enter)
    await wait(host,{screen:'game',network:'playing',hosting:true})
    await wait(guest,{screen:'game',network:'playing',hosting:false})
    await host.keyboard.down('l')
    await host.waitForTimeout(520)
    await host.keyboard.up('l')
    for(const p of [host,guest]){
      await p.waitForFunction(()=>{
        const g=document.querySelector('#game').dataset
        return +g.tick>42 && g.phase!=='opening'
      },undefined,{timeout:11000})
    }
    assert.deepEqual(errors,[])
    await key(host,'Escape','ArrowUp',enter)
    await wait(host,{screen:'online',room:''})
    await wait(guest,{screen:'online',room:'',roomError:'The host closed the room.'})
  }
  await joinRoom(web,room)
  await play(game,web)
  console.log('Launcher hosted Chrome, countdown, shared live play and exit passed')
  // Leaving a match returns both profiles directly to Online with Host selected.
  await key(web,enter)
  const second=await wait(web,{screen:'room',seat:0,members:1})
  await joinRoom(game,second.room)
  await play(web,game)
  console.log('Chrome hosted the launcher, second room passed')
}finally{
  await browser?.close()
  await app.close()
}
