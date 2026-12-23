import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {readFileSync,writeFileSync,mkdirSync,mkdtempSync,existsSync,cpSync,readdirSync,linkSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {createPackage} from '@electron/asar'
import {_electron as electron} from 'playwright-core'
import updates from '../out/launcher-updates.js'

const feed=readFileSync('updates/latest.json')
const meta=updates.authenticate(feed)
const name='launcher-'+meta.version+'.asar'
const archive=readFileSync('updates/'+name)
const folder=resolve('.cache')
mkdirSync(folder,{recursive:true})
const temp=()=>mkdtempSync(join(folder,'launcher-update-'))
const previous='1.0.0-alpha.4'
test('signed releases, version ordering and recovery',async()=>{
  assert.ok(updates.compare('1.0.0-alpha.10','1.0.0-alpha.9')>0)
  assert.ok(updates.compare('1.0.0','1.0.0-rc.9')>0)
  assert.ok(updates.compare(meta.version,previous)>0)
  const bad=JSON.parse(feed)
  bad.body=Buffer.from(JSON.stringify({...meta,version:'9.9.9'})).toString('base64')
  assert.throws(()=>updates.authenticate(Buffer.from(JSON.stringify(bad))),/signature/)
  const original=updates.running
  try{
    const client=new updates.LauncherUpdates(temp(),meta.electron)
    updates.running=meta.version
    assert.equal(await client.check(async file=>{assert.equal(file,'latest.json');return feed}),'Launcher up to date')
    updates.running=previous
    const incompatible=new updates.LauncherUpdates(temp(),'0.0.1')
    assert.match(await incompatible.check(async()=>feed),/new Windows starter/)
    const damaged=Buffer.from(archive)
    damaged[12]^=1
    await assert.rejects(client.check(async file=>file===name?damaged:feed),/verification/)
    assert.equal(client.pick(),undefined)
    assert.match(await client.check(async file=>file===name?archive:feed),/reopen/)
    const path=client.pick()
    assert.deepEqual(readFileSync(path),archive)
    assert.equal(client.pick(),undefined,'failed startup should fall back')
    const second=new updates.LauncherUpdates(temp(),meta.electron)
    await second.check(async file=>file===name?archive:feed)
    writeFileSync(join(second.folder,meta.sha256+'.asar'),damaged)
    assert.equal(second.pick(),undefined,'modified cache should never run')
  }finally{updates.running=original}
})

test('a previous base loads the verified UI after restart and marks it healthy',
  {skip:process.env.CHECK_UPGRADE!=='1'},async()=>{
    const workspace=temp(),profile=join(workspace,'user')
    const base=join(workspace,'baseline')
    const runtime=join(workspace,'runtime')
    mkdirSync(join(runtime,'resources'),{recursive:true})
    // Read-only hard links keep the isolated test small. The app archive
    // is generated in this test folder, never written through a hard link.
    function copyLinks(from,to){
      mkdirSync(to,{recursive:true})
      for(const f of readdirSync(from,{withFileTypes:true})){
        if(f.name==='resources')continue
        const a=join(from,f.name),b=join(to,f.name==='electron.exe'?'TestLauncher.exe':f.name)
        if(f.isDirectory())copyLinks(a,b)
        else if(f.isFile())linkSync(a,b)
      }
    }
    copyLinks('node_modules/electron/dist',runtime)
    copyLinks('games',join(runtime,'resources','games'))
    cpSync('out',join(base,'out'),{recursive:true})
    cpSync('ui',join(base,'ui'),{recursive:true})
    const pkg=JSON.parse(readFileSync('package.json'))
    writeFileSync(join(base,'package.json'),JSON.stringify({...pkg,version:previous}))
    await createPackage(base,join(runtime,'resources','app.asar'))
    const client=new updates.LauncherUpdates(profile,meta.electron)
    const original=updates.running
    updates.running=previous
    try{
      const get=process.env.CHECK_LIVE==='1'?undefined:async file=>file===name?archive:feed
      assert.match(await client.check(get),/reopen/)
    }finally{updates.running=original}
    for(let i=0;i<2;i++){
      const app=await electron.launch({executablePath:join(runtime,'TestLauncher.exe'),args:['--user-data-dir='+profile],timeout:30000})
      try{
        const page=await app.firstWindow()
        await page.waitForFunction(v=>document.querySelector('#appVersion')?.textContent.includes(v),meta.version,{timeout:20000})
        assert.ok(page.url().includes(meta.sha256+'.asar/ui/index.html'))
        assert.ok(existsSync(join(client.folder,meta.sha256+'.ready')))
        if(process.env.CHECK_LIVE==='1')await page.waitForFunction(()=>document.querySelector('#launcherStatus')?.textContent==='Launcher up to date')
      }finally{await app.close()}
    }
  })
