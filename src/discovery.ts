import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { lstat, mkdir, readdir, readFile } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { promisify } from 'node:util'
import { Library, zipGame } from './library'

const run=promisify(execFile)
const gitExe=join(process.env.ProgramFiles || 'C:\\Program Files','Git','cmd','git.exe')
const remote='https://bennybucketsdoo@github.com/bennybucketsdoo/dooramp-95.git'
const version=/^(v\d+\.\d+\.\d+(?:-[a-z0-9][a-z0-9.-]*)?|playtest-\d+)$/i
const maxSize=64*1024*1024
async function git(root:string,...args:string[]){
  const {stdout}=await run(gitExe,['--no-optional-locks','-c','credential.username=bennybucketsdoo',...args],{
    cwd:root,windowsHide:true,encoding:'buffer',maxBuffer:maxSize,timeout:60_000,
    env:{...process.env,GIT_TERMINAL_PROMPT:'0',GCM_INTERACTIVE:'Never'}
  })
  return stdout
}

// Only an owner profile supplies a local project and opts into GitHub.
// No Git command runs in a regular player's profile.
export class Discovery {
  private readonly seen=new Set<string>()
  private readonly stamps=new Map<string,string>()
  constructor(private readonly library:Library,private readonly project:string,private readonly mirror:string){}

  async github(){
    await mkdir(this.mirror,{recursive:true})
    if(!existsSync(join(this.mirror,'HEAD')))await git(this.mirror,'init','--bare')
    await git(this.mirror,'fetch','--no-tags','--no-recurse-submodules',remote,
      'refs/tags/*:refs/tags/*','+refs/heads/*:refs/remotes/dooramp/*')
    return this.refs(this.mirror,'refs/remotes/dooramp')
  }

  async refs(root=this.project,heads='refs/heads'){
    const lines=(await git(root,'for-each-ref','--format=%(refname) %(objectname) %(*objectname)','refs/tags',heads))
      .toString().trim().split(/\r?\n/).filter(Boolean)
    const added:string[]=[]
    const known=this.library.list()
    const commits=new Set(known.map(v=>v.commit))
    // Give named tags priority over branch snapshots of the same game.
    for(const line of lines.sort((a,b)=>Number(b.startsWith('refs/tags/'))-Number(a.startsWith('refs/tags/')))){
      const [ref,hash,peeled]=line.split(' ')
      const commit=peeled||hash
      if(!/^[a-f0-9]{40}$/.test(commit))continue
      const tag=ref.startsWith('refs/tags/')?ref.slice(10):''
      if(tag&&(!version.test(tag)||tag.length>75))continue
      if(this.seen.has(line)||(!tag&&commits.has(commit))||known.some(v=>v.id===tag&&v.commit===commit))continue
      const files=(await git(root,'ls-tree','--name-only','-r',commit,'--','Play/Dooramp 95.html','Release/Dooramp 95.html','docs/Update log.txt')).toString().split(/\r?\n/)
      const file=files.find(p=>p.endsWith('Dooramp 95.html'))
      if(file){
        const data=await git(root,'cat-file','blob',commit+':'+file)
        const [date,summary]=(await git(root,'log','-1','--format=%cs%n%s',commit)).toString().trim().split(/\r?\n/)
        const notes=tag&&files.includes('docs/Update log.txt')?(await git(root,'cat-file','blob',commit+':docs/Update log.txt')).toString():summary
        const id=this.library.discover(data,date,notes,tag,commit)
        if(id)added.push(id)
        commits.add(commit)
      }
      this.seen.add(line)
    }
    return added
  }

  async files(){
    const added:string[]=[]
    const release=join(this.project,'Release')
    const folders=[join(this.project,'Play'),release]
    if(existsSync(release)){
      for(const e of await readdir(release,{withFileTypes:true})){
        if(e.isDirectory()&&!e.isSymbolicLink())folders.push(join(release,e.name))
      }
    }
    let available=false
    for(const dir of folders){
      if(!existsSync(dir)||(await lstat(dir)).isSymbolicLink())continue
      available=true
      const names=await readdir(dir)
      const pages=names.filter(f=>/\.html?$/i.test(f)&&(/dooramp/i.test(f)||/^(?:v?\d+\.|playtest-)/i.test(f)))
      if(!pages.length)pages.push(...names.filter(f=>/^dooramp95-(play|website)\.zip$/i.test(f)))
      for(const file of pages){
        const path=join(dir,file)
        const before=await lstat(path)
        if(!before.isFile()||before.size>maxSize||!before.size)continue
        const stamp=before.size+'-'+before.mtimeMs+'-'+before.ctimeMs
        if(this.stamps.get(path)===stamp)continue
        const bytes=await readFile(path)
        const after=await lstat(path)
        if(before.mtimeMs!==after.mtimeMs||before.size!==bytes.length)continue
        const data=/\.zip$/i.test(file)?zipGame(bytes):bytes
        const id=this.library.discover(data,before.mtime.toISOString().slice(0,10),'Local build • '+relative(this.project,path))
        if(id)added.push(id)
        this.stamps.set(path,stamp)
      }
    }
    if(!available)throw Error('No local build folders')
    return added
  }
}
