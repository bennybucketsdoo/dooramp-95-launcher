// Windows x64. Bundle the private interface and historical game code only.
// Game payloads and unmodified Electron are fetched from their original sources.
import { readFileSync, writeFileSync, mkdirSync, renameSync, copyFileSync, readdirSync, statSync } from 'node:fs'
import { createHash, randomUUID } from 'node:crypto'
import { join, resolve, basename, dirname } from 'node:path'
import { execFileSync } from 'node:child_process'
import { zipSync, unzipSync } from 'fflate'
import assert from 'node:assert/strict'

const root=resolve(import.meta.dirname,'..')
process.chdir(root)
const scratch=resolve('.cache/starter')
mkdirSync(scratch,{recursive:true})
const sha=b=>createHash('sha256').update(b).digest('hex')
const read=p=>readFileSync(p)
const runtime=read('node_modules/electron/dist/version').toString().trim().replace(/^v/,'')
const filename='electron-v'+runtime+'-win32-x64.zip'
const digest=JSON.parse(read('node_modules/electron/checksums.json'))[filename]
assert.match(digest,/^[0-9a-f]{64}$/)
const version=JSON.parse(read('package.json')).version
const app=read('dist/win-unpacked/resources/app.asar')
const catalog=read('games/manifest.json')
const {versions}=JSON.parse(catalog)
const files={'manifest.json':catalog}
const rows=[]
const classic=read('ui/art/cover.png'),modern=read('ui/art/cover-1.7.png')
const first=app.indexOf(modern),second=app.indexOf(classic)
assert(first>=0&&second>=first+modern.length)
files['app.0']=app.subarray(0,first)
files['app.1']=app.subarray(first+modern.length,second)
files['app.2']=app.subarray(second+classic.length)
const legacy=new Set(['playtest-1','v1.0.0','v1.1.0'])
for(const v of versions){
  assert.match(v.id,/^[a-zA-Z0-9][a-zA-Z0-9.-]*$/)
  assert.equal(v.file,v.id+'.html')
  assert.match(v.commit,/^[0-9a-f]{40}$/)
  const data=read('games/'+v.file)
  assert.equal(v.sha256,sha(data))
  assert.equal(v.size,data.length)
  const local=legacy.has(v.id)
  if(local){
    const text=classic.toString('base64')
    const pos=data.indexOf(text)
    assert(pos>0)
    files[v.id+'.0']=data.subarray(0,pos)
    files[v.id+'.1']=data.subarray(pos+text.length)
  }
  rows.push([v.id,local?'embedded':v.commit,v.size,v.sha256].join('|'))
}
function cover(id,art){
  const game=read('games/'+id+'.html')
  const text=art.toString('base64')
  const offset=game.indexOf(text)
  assert(offset>0)
  return [id,offset,text.length].join('|')
}
const runtimeFiles=[]
function collect(folder){
  for(const name of readdirSync('node_modules/electron/dist/'+folder)){
    const path=folder+name
    const full='node_modules/electron/dist/'+path
    if(statSync(full).isDirectory()){collect(path+'/');continue}
    if(path==='resources/default_app.asar')continue
    const b=read(full)
    runtimeFiles.push([path,b.length,sha(b)].join('|'))
  }
}
collect('')
files['runtime.txt']=Buffer.from(runtimeFiles.join('\n'))
files['games.txt']=Buffer.from(rows.join('\n'))
files['config.txt']=Buffer.from([version,filename,digest,sha(app),sha(catalog),cover('v1.6.0',classic),cover('v1.7.0',modern),runtime].join('\n'))
const payload=zipSync(files,{level:9})
writeFileSync(join(scratch,'bundle.zip'),payload)
const csc=join(process.env.WINDIR,'Microsoft.NET/Framework64/v4.0.30319/csc.exe')
const name="Dooramp '95 Launcher.exe"
const output=join(scratch,name)
execFileSync(csc,['/nologo','/target:winexe','/platform:x64','/optimize+','/codepage:65001',
  '/win32icon:'+resolve('ui/icon.ico'),'/resource:'+join(scratch,'bundle.zip')+',bundle',
  '/resource:'+resolve('Brand/Dooramp-95-Logo-native.png')+',logo',
  ...['System.Windows.Forms','System.Net.Http','System.Drawing','System.IO.Compression','System.IO.Compression.FileSystem'].map(a=>'/reference:'+a+'.dll'),
  '/out:'+output,resolve('tools/Starter.cs')],{stdio:'inherit',windowsHide:true})
const exe=read(output)
const archive=zipSync({[name]:exe},{level:6})
assert(exe.length<10000000&&archive.length<10000000)
assert.equal(sha(unzipSync(archive)[name]),sha(exe))
const zipPath='dist/Dooramp-95-Launcher-Discord.zip'
writeFileSync(zipPath,archive)
writeFileSync('dist/Dooramp95-Starter-'+version+'.exe',exe)
if(!process.argv.includes('--stage')&&basename(root)==='Files'&&basename(dirname(root))==='Dooramp 95 Launcher'){
  const staged=join(scratch,randomUUID()+'.tmp')
  copyFileSync(output,staged)
  renameSync(staged,join(dirname(root),name))
}
console.log({version,runtime,exe:exe.length,zip:archive.length,sha256:sha(exe),games:versions.length,assets:runtimeFiles.length})
