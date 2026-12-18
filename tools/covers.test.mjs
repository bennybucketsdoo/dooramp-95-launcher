import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { _electron as electron } from 'playwright-core'
import { versionCover, coverFor } from '../out/covers.js'

test('cover cutoff, numbered prereleases, local revisions and imports',()=>{
  for(const id of ['playtest-1','v1.6.0','v1.7.0-alpha.2-jerseys','v1.7.0-alpha.4','v1.7.0-alpha.4.9','v1.7.0-alpha.4-build.acb'])
    assert.equal(versionCover(id),'classic',id)
  for(const id of ['v1.7.0-alpha.5','v1.7.0-alpha.5-build.abc','v1.7.0-alpha.10','v1.7.0-beta.1','v1.7.0-beta.2-build.123','v1.7.0','v1.7.1-alpha.1','v1.10.0','v2.0.0'])
    assert.equal(versionCover(id),'david',id)
  for(const v of JSON.parse(readFileSync('games/manifest.json')).versions){
    const html=readFileSync('games/'+v.file)
    const raw=html.toString().match(/<img[^>]+id="cover"[^>]+src="data:image\/png;base64,([^"]+)"/)
    if(!raw)continue
    const expected=Buffer.from(raw[1],'base64').equals(readFileSync('ui/art/cover-1.7.png'))?'david':'classic'
    assert.equal(versionCover(v.id),expected,v.id)
    assert.equal(coverFor('local-'+v.sha256,()=>html),expected,v.id+' import')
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
      const check=async (id,cover)=>{
        await page.waitForFunction(({id,cover})=>document.querySelector('#version').value===id&&document.querySelector('.poster').dataset.cover===cover,{id,cover})
        const bg=await page.locator('.poster').evaluate(el=>getComputedStyle(el).backgroundImage)
        assert.ok(bg.endsWith((cover==='classic'?'cover.png':'cover-1.7.png')+'")'),bg)
      }
      if(i===0){
        await check('v1.6.0','classic')
        for(const [id,cover] of [['v1.7.0-alpha.5','david'],['v1.7.0-alpha.4','classic'],['v1.7.0-beta.1','david'],['v1.0.0','classic']]){
          await page.selectOption('#version',id)
          await check(id,cover)
        }
        await page.screenshot({path:'.cache/classic-home.png',animations:'disabled'})
        await page.click('#versions')
        await page.click('[data-id="v1.7.0-alpha.5"]')
        await page.click('#choose')
      }
      await check('v1.7.0-alpha.5','david')
      if(i===1){
        await page.waitForTimeout(450)
        await page.screenshot({path:'.cache/david-home.png',animations:'disabled'})
      }
    }finally{await app.close()}
  }
})
