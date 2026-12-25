import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync,writeFileSync,mkdtempSync,readFileSync,copyFileSync } from 'node:fs'
import { join,resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { Library } from '../out/library.js'
import { Discovery } from '../out/discovery.js'
import { _electron as electron } from 'playwright-core'

mkdirSync('.cache',{recursive:true})
const dir=mkdtempSync(resolve('.cache/owner-tests-'))
const repo=join(dir,'repo')
const git=(...args)=>execFileSync('git',args,{cwd:repo,windowsHide:true})
mkdirSync(join(repo,'Play'),{recursive:true})
mkdirSync(join(repo,'Release','v9.0-beta1'),{recursive:true})
const play=join(repo,'Play','Dooramp 95.html')
const release=join(repo,'Release','v9.0-beta1','Dooramp 95.html')
const bytes=readFileSync('games/v1.7.0-beta.1.html','utf8')
const draft=Buffer.from(bytes.replace('<body>', '<body><!-- local build -->').replaceAll('V1.7.0-beta.1','V9.0.0-beta.1'))
assert.notDeepEqual(draft,Buffer.from(bytes))
git('init','-q')
const commit=()=>{
  git('add','Play')
  git('-c','user.name=Test','-c','user.email=test@localhost','commit','-qm','Test game')
}
test('same bytes from local folders, branch and later tag count once, including after removal',async()=>{
  const profile=join(dir,'library')
  const lib=new Library('games',profile)
  const sync=new Discovery(lib,repo,join(dir,'unused'))
  writeFileSync(play,draft.subarray(0,10000))
  assert.deepEqual(await sync.files(),[])
  writeFileSync(play,draft)
  copyFileSync(play,release)
  const [first]=await sync.files()
  assert.ok(first.includes('-build.'))
  assert.deepEqual(lib.read(first),draft)
  const count=lib.list().length
  commit()
  assert.deepEqual(await sync.refs(),[])
  git('tag','v9.0.0-beta.1')
  assert.deepEqual(await sync.refs(),['v9.0.0-beta.1'])
  assert.equal(lib.list().length,count)
  assert.deepEqual(lib.read('v9.0.0-beta.1'),draft)
  lib.remove('v9.0.0-beta.1')
  const again=new Discovery(lib,repo,join(dir,'unused'))
  await again.files()
  await again.refs()
  assert.equal(lib.list().find(v=>v.id==='v9.0.0-beta.1').installed,false)
})
test('owner launcher automatically detects changes while running',async()=>{
  const profile=join(dir,'profile')
  mkdirSync(profile)
  writeFileSync(join(profile,'owner.json'),JSON.stringify({project:repo,github:false}))
  const app=await electron.launch({args:['.'],env:{...process.env,DOORAMP_TEST_PROFILE:profile}})
  try{
    const w=await app.firstWindow()
    w.setDefaultTimeout(18000)
    const errors=[]
    w.on('pageerror',e=>errors.push(e.message))
    await w.waitForFunction(()=>document.querySelector('#latest')?.textContent==='v9.0.0-beta.1')
    // The public tag feed can add real games during this test. Track the
    // local fixture through discovery and promotion independently.
    const localOptions='#version option[value^="v9.0.0-beta."]'
    const count=await w.locator(localOptions).count()
    writeFileSync(play,draft.toString().replace('local build','another build'))
    await w.waitForFunction(([selector,n])=>document.querySelectorAll(selector).length===n+1,[localOptions,count])
    const latest=await w.locator(localOptions+'[value*="-build."]').getAttribute('value')
    assert.ok(latest.includes('-build.'))
    await w.selectOption('#version',latest)
    commit()
    git('tag','v9.0.0-beta.2')
    await w.waitForFunction(()=>document.querySelector('#latest').textContent==='v9.0.0-beta.2')
    assert.equal(await w.locator('#version').inputValue(),'v9.0.0-beta.2')
    assert.equal(await w.locator(localOptions).count(),count+1)
    assert.deepEqual(errors,[])
  }finally{await app.close()}
})
