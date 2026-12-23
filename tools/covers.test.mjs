import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { _electron as electron } from 'playwright-core'
import { extractCover } from '../out/covers.js'
import { createHash } from 'node:crypto'
const manifest=JSON.parse(readFileSync('games/manifest.json')).versions
const digest=bytes=>createHash('sha256').update(bytes).digest('hex')
test('each standalone game supplies its own image, including legacy scripts',()=>{
  for(const v of manifest){
    const html=readFileSync('games/'+v.file)
    const art=extractCover(html)
    assert.ok(art,v.id)
    assert.ok(html.includes(art.bytes.toString('base64')),v.id)
    assert.equal(art.mime,'image/png')
  }
  const png=readFileSync('Brand/Dooramp-95-Icon.png')
  const fake=Buffer.from('<img src="data:image/png;base64,'+png.toString('base64')+'" id="cover">')
  assert.deepEqual(extractCover(fake).bytes,png)
  for(const src of ['https://example.org/test','file:///image','data:image/svg+xml;base64,abc','data:image/png;base64,xxxx']){
    assert.equal(extractCover(Buffer.from('<img id="cover" src="'+src+'">')),undefined)
  }
})
test('Windows icon and transparent logo',()=>{
  const ico=readFileSync('Brand/Dooramp-95.ico')
  assert.deepEqual(ico,readFileSync('ui/icon.ico'))
  const sizes=[]
  for(let i=0;i<ico.readUInt16LE(4);i++){
    const start=6+16*i,offset=ico.readUInt32LE(start+12)
    const side=ico[start]||256
    assert.equal(ico.readUInt32BE(offset+16),side)
    assert.equal(ico.readUInt32BE(offset+20),side)
    sizes.push(side)
  }
  assert.deepEqual(sizes,[16,20,24,32,40,48,64,96,128,256])
  const logo=readFileSync('Brand/Dooramp-95-Logo.png')
  assert.equal(logo[25],6)
  assert.equal(logo.readUInt32BE(16),2208)
  assert.equal(logo.readUInt32BE(20),1040)
})
test('desktop selection, Versions dialog, reopening with the last choice',async()=>{
  mkdirSync('.cache',{recursive:true})
  const profile=mkdtempSync(resolve('.cache/art-test-'))
  const packed=process.env.CHECK_PACKAGED==='1'
  for(let i=0;i<2;i++){
    const app=await electron.launch({...(packed?{executablePath:resolve("dist/win-unpacked/Dooramp '95 Launcher.exe"),args:['--user-data-dir='+profile]}:{args:['.']}),env:{...process.env,DOORAMP_TEST_PROFILE:profile},timeout:25000})
    try{
      const page=await app.firstWindow()
      page.setDefaultTimeout(9000)
      async function check(id,html=readFileSync('games/'+id+'.html')){
        const digestId=digest(html)
        await page.waitForFunction(({id,digestId})=>{
          const image=document.querySelector('#cover')
          return document.querySelector('#version').value===id&&image.src==='dooramp://cover/'+digestId&&
            image.complete&&!image.hidden&&image.naturalWidth>0
        },{id,digestId})
        const art=extractCover(html)
        assert.equal(await page.locator('#cover').evaluate(image=>image.naturalWidth),art.bytes.readUInt32BE(16))
      }
      if(i===0){
        await check('v1.7.1')
        for(const id of ['v1.7.0-alpha.5','v1.7.0-alpha.4','v1.8.0-beta.1','v1.0.0']){
          await page.selectOption('#version',id)
          await check(id)
        }
        await page.screenshot({path:'.cache/classic-home.png',animations:'disabled'})
        await page.click('#versions')
        await page.click('[data-id="v1.7.0-alpha.5"]')
        await page.click('#choose')
      }
      await check('v1.7.0-alpha.5')
      if(i===1){
        await page.waitForTimeout(450)
        await page.screenshot({path:'.cache/david-home.png',animations:'disabled'})
        if(process.env.CHECK_GAME_FILE){
          const file=resolve(process.env.CHECK_GAME_FILE)
          await app.evaluate(({dialog},file)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[file]})},file)
          await page.click('#versions')
          await page.click('[data-action="import"]')
          await page.waitForFunction(()=>document.querySelector('#version').value.startsWith('local-'))
          await page.click('#close')
          await check(await page.locator('#version').inputValue(),readFileSync(file))
          await page.screenshot({path:'.cache/imported-cover.png',animations:'disabled'})
        }
      }
    }finally{await app.close()}
  }
})
