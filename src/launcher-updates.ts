import {createHash,createPublicKey,randomUUID,verify} from 'node:crypto'
import {join} from 'node:path'

// Electron treats .asar paths as virtual directories. Verify the file itself.
const disk:typeof import('node:fs')=require(process.versions.electron?'original-fs':'node:fs')
const root='https://raw.githubusercontent.com/bennybucketsdoo/dooramp-95-launcher/main/updates/'
const key=createPublicKey({key:Buffer.from('MCowBQYDK2VwAyEAjixWLb6zvnywci2ZgSvs/66EwSpg/mwzoF0a1ZIeHhQ=','base64'),format:'der',type:'spki'})
const maxSize=24*1024*1024
export const running:string=require('../package.json').version
interface Release{version:string,sha256:string,size:number,electron:string,format:string}
function parts(version:string){
  const m=/^(\d{1,6})\.(\d{1,6})\.(\d{1,6})(?:-(alpha|beta|rc)\.(\d{1,6}))?$/.exec(version)
  if(!m)throw Error('Invalid launcher version')
  return [+m[1],+m[2],+m[3],['alpha','beta','rc','stable'].indexOf(m[4]||'stable'),Number(m[5]||0)]
}
export function compare(a:string,b:string){
  const left=parts(a),right=parts(b)
  for(let i=0;i<left.length;i++)if(left[i]!==right[i])return left[i]-right[i]
  return 0
}
export function authenticate(packet:Buffer):Release{
  if(packet.length>4096)throw Error('Oversized launcher manifest')
  const envelope=JSON.parse(packet.toString())
  const body=Buffer.from(envelope.body,'base64')
  if(!verify(null,body,key,Buffer.from(envelope.signature,'base64')))throw Error('Invalid launcher signature')
  const m=JSON.parse(body.toString())
  if(m.format!=='dooramp95-win-x64-app-v1'||typeof m.version!=='string'||typeof m.electron!=='string'||
    !Number.isSafeInteger(m.size)||m.size<=0||m.size>maxSize||!/^[a-f0-9]{64}$/.test(m.sha256))throw Error('Invalid launcher manifest')
  parts(m.version)
  return m
}
const hash=(data:Buffer)=>createHash('sha256').update(data).digest('hex')
function valid(path:string,m:Release){
  try{
    const stat=disk.lstatSync(path)
    return !disk.existsSync(path+'.unpacked')&&stat.isFile()&&stat.size===m.size&&hash(disk.readFileSync(path))===m.sha256
  }catch{return false}
}
function atomic(path:string,data:Buffer){
  const tmp=path+'.'+randomUUID()
  disk.writeFileSync(tmp,data,{flag:'wx',flush:true})
  disk.renameSync(tmp,path)
}
async function get(file:string,limit:number){
  const res=await fetch(root+file,{redirect:'error',credentials:'omit',signal:AbortSignal.timeout(limit>4096?60000:12000)})
  if(!res.ok||!res.body)throw Error('Launcher update unavailable')
  const reader=res.body.getReader()
  let size=0
  const chunks:Uint8Array[]=[]
  try{
    for(;;){
      const part=await reader.read()
      if(part.done)break
      size+=part.value.length
      if(size>limit)throw Error('Oversized download')
      chunks.push(part.value)
    }
  }finally{await reader.cancel()}
  return Buffer.concat(chunks)
}

export class LauncherUpdates{
  readonly folder:string
  constructor(profile:string,private readonly runtime=process.versions.electron){
    this.folder=join(profile,'launcher-updates')
  }
  private file(m:Release){return join(this.folder,m.sha256)}
  // Never modify installed files or the portable starter's restored archive.
  async check(download=get){
    const packet=await download('latest.json',4096)
    const m=authenticate(packet)
    if(compare(m.version,running)<=0)return 'Launcher up to date'
    if(m.electron!==this.runtime)return 'Launcher '+m.version+' requires a new Windows starter'
    const base=this.file(m)
    if(disk.existsSync(base+'.pending'))return 'Launcher '+m.version+' failed to start • using previous version'
    disk.mkdirSync(this.folder,{recursive:true})
    if(!valid(base+'.asar',m)){
      const bytes=await download('launcher-'+m.version+'.asar',m.size)
      if(bytes.length!==m.size||hash(bytes)!==m.sha256)throw Error('Launcher download verification failed')
      atomic(base+'.asar',bytes)
    }
    if(!valid(base+'.asar',m))throw Error('Invalid archive')
    atomic(base+'.json',packet)
    return 'Launcher '+m.version+' ready • reopen to update'
  }
  // A failed first launch leaves a marker. Skip it and try a previous verified
  // version on the next start. No network access is needed here.
  pick(){
    if(!disk.existsSync(this.folder))return
    const choices:Release[]=[]
    for(const file of disk.readdirSync(this.folder)){
      if(!/^[0-9a-f]{64}\.json$/.test(file))continue
      try{
        const path=join(this.folder,file)
        if(disk.lstatSync(path).size>4096)continue
        const m=authenticate(disk.readFileSync(path))
        if(m.sha256+'.json'===file&&m.electron===this.runtime&&compare(m.version,running)>0)choices.push(m)
      }catch{ /* Discard corrupt or untrusted metadata. */ }
    }
    for(const m of choices.sort((a,b)=>compare(b.version,a.version))){
      const base=this.file(m)
      if(disk.existsSync(base+'.pending')||!valid(base+'.asar',m))continue
      if(!disk.existsSync(base+'.ready'))disk.writeFileSync(base+'.pending','',{flag:'wx'})
      return base+'.asar'
    }
  }
  healthy(){
    const name=__dirname.replace(/[\\/]out$/,'')
    if(!name.endsWith('.asar')||!name.startsWith(this.folder+require('node:path').sep))return
    const base=name.slice(0,-5)
    if(disk.existsSync(base+'.pending'))disk.renameSync(base+'.pending',base+'.ready')
  }
}
