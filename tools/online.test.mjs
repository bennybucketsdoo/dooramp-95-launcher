import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync,writeFileSync,mkdtempSync,mkdirSync,existsSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { Library } from '../out/library.js'
import { syncOnline } from '../out/online.js'



const all=JSON.parse(readFileSync('games/manifest.json')).versions
const ids=['v1.7.0-beta.2','v1.7.0']
const releases=all.filter(v=>ids.includes(v.id))
function fresh(){
  mkdirSync('.cache',{recursive:true})
  const bundle=mkdtempSync(join('.cache','feed-'))
  const profile=join(bundle,'user')
  writeFileSync(join(bundle,'manifest.json'),JSON.stringify({versions:all.filter(v=>!ids.includes(v.id))}))
  const open=()=>new Library(bundle,profile)
  return {lib:open(),open}
}
const bytes=v=>readFileSync(join('games',v.file))

test('git object integrity, pinned host, pagination, offline replay, removal and same-game new tags',async()=>{
  const {lib,open}=fresh()
  const v=releases[0],data=bytes(v)
  const tree='c'.repeat(40)
  const sha=createHash('sha1').update('blob '+data.length+'\0').update(data).digest('hex')
  const json=obj=>Buffer.from(JSON.stringify(obj))
  let corrupt=true
  const get=async url=>{
    assert.match(url,/^https:\/\/(api\.github\.com\/repos|raw\.githubusercontent\.com)\/bennybucketsdoo\/dooramp-95\//)
    if(url.endsWith('&page=1'))return json(Array(100).fill({name:'../../bad'}))
    if(url.endsWith('&page=2'))return json([v.id,'v9.9.9-alpha.1'].map(name=>({name,commit:{sha:v.commit}})))
    if(url.includes('/git/trees/'))return json({sha:tree,tree:[{type:'blob',mode:'100644',sha,path:'Play/Dooramp 95.html',size:data.length}]})
    if(url.includes('/git/commits/'))return json({sha:v.commit,tree:{sha:tree},committer:{date:v.date}})
    assert.ok(url.endsWith('/'+v.commit+'/Play/Dooramp%2095.html'))
    return corrupt?Buffer.alloc(data.length):data
  }
  assert.equal((await syncOnline(lib,get)).failed.length,2)
  assert.equal(open().list().length,all.length-2)
  corrupt=false
  assert.deepEqual((await syncOnline(lib,get)).added,[v.id,'v9.9.9-alpha.1'])
  assert.ok(open().read(v.id).equals(data))
  lib.remove(v.id)
  assert.deepEqual(await syncOnline(lib,get),{added:[],failed:[]})
  assert.throws(()=>open().read(v.id),/Restore/)
  await assert.rejects(syncOnline(lib,async()=>{throw Error('offline')}),/offline/)
  assert.ok(open().read('v9.9.9-alpha.1').equals(data))
})
test('live anonymous download from the Alpha 3 baseline, verify every byte and reopen offline',
  {skip:process.env.CHECK_LIVE!=='1'},async()=>{
    const {lib,open}=fresh()
    const {added,failed}=await syncOnline(lib)
    assert.deepEqual(failed,[])
    for(const v of releases){
      assert.ok(added.includes(v.id),'Expected '+v.id)
      assert.ok(open().read(v.id).equals(bytes(v)))
    }
    assert.deepEqual(await syncOnline(open()),{added:[],failed:[]})
  })
