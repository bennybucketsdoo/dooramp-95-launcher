import { createHash } from 'node:crypto'
import { Library } from './library'

// Player path: read only the original public repository, without Git or a login.
const api='https://api.github.com/repos/bennybucketsdoo/dooramp-95'
const raw='https://raw.githubusercontent.com/bennybucketsdoo/dooramp-95/'
const tagPattern=/^(v\d+\.\d+\.\d+(?:-[a-z0-9][a-z0-9.-]*)?|playtest-\d+)$/i
const oid=/^[a-f0-9]{40}$/
type BlobEntry={type:string,path:string,mode:string,size:number,sha:string}
type Tag={name:string,commit:{sha:string}}
type Reader=(url:string,limit:number)=>Promise<Buffer>

async function download(url:string,limit:number):Promise<Buffer>{
  const response=await fetch(url,{redirect:'error',credentials:'omit',
    headers:{'User-Agent':'Dooramp95-Launcher'},signal:AbortSignal.timeout(url.startsWith(api)?15000:60000)})
  if(!response.ok||!response.body)throw Error('GitHub unavailable')
  const reader=response.body.getReader()
  let size=0
  const data:Uint8Array[]=[]
  try{
    for(;;){
      const next=await reader.read()
      if(next.done)break
      size+=next.value.length
      if(size>limit)throw Error('Download too large')
      data.push(next.value)
    }
  }finally{await reader.cancel()}
  return Buffer.concat(data)
}

async function blob(get:Reader,commit:string,file:BlobEntry,limit:number){
  if(file.type!=='blob'||!['100644','100755'].includes(file.mode)||!oid.test(file.sha)||
    !Number.isSafeInteger(file.size)||file.size<=0||file.size>limit)throw Error('Invalid game file')
  const data=await get(raw+commit+'/'+file.path.split('/').map(encodeURIComponent).join('/'),file.size)
  // Git's object ID covers the blob header and the exact bytes in the tag.
  const hash=createHash('sha1').update('blob '+data.length+'\0').update(data).digest('hex')
  if(data.length!==file.size||hash!==file.sha)throw Error('GitHub file verification failed')
  return data
}

async function release(library:Library,tag:Tag,get:Reader){
  const commit=tag.commit.sha
  const metadata=JSON.parse((await get(api+'/git/commits/'+commit,512*1024)).toString())
  if(metadata.sha!==commit||!oid.test(metadata.tree?.sha))throw Error('Invalid game revision')
  const tree=JSON.parse((await get(api+'/git/trees/'+metadata.tree.sha+'?recursive=1',8*1024*1024)).toString())
  if(tree.sha!==metadata.tree.sha||tree.truncated||!Array.isArray(tree.tree))throw Error('Incomplete game tree')
  const find=(path:string):BlobEntry|undefined=>tree.tree.find((v:BlobEntry)=>v.path===path)
  const file=find('Play/Dooramp 95.html')||find('Release/Dooramp 95.html')
  if(!file)throw Error('Tag has no standalone game')
  const date=metadata.committer.date.slice(0,10)
  const notes=find('docs/Update log.txt')
  const changelog=notes?(await blob(get,commit,notes,1024*1024)).toString():'New game release'
  const game=await blob(get,commit,file,64*1024*1024)
  const id=library.discover(game,date,changelog,tag.name,commit,true)
  if(!id&&!library.list().some(v=>v.id===tag.name))throw Error('Invalid standalone game')
  return id
}

export async function syncOnline(library:Library,get:Reader=download){
  const added:string[]=[],failed:string[]=[]
  const known=new Map(library.list().map(v=>[v.id.toLowerCase(),v]))
  for(let page=1;page<=20;page++){
    const tags:Tag[]=JSON.parse((await get(api+'/tags?per_page=100&page='+page,1024*1024)).toString())
    if(!Array.isArray(tags)||tags.length>100)throw Error('Invalid tag list')
    for(const tag of tags){
      if(typeof tag?.name!=='string'||tag.name.length>75||!tagPattern.test(tag.name))continue
      const key=tag.name.toLowerCase()
      const old=known.get(key)
      if(old){
        if(old.id!==tag.name||(old.commit&&old.commit!==tag.commit?.sha))failed.push(tag.name)
        continue
      }
      if(!oid.test(tag.commit?.sha)){failed.push(tag.name);continue}
      try{
        const id=await release(library,tag,get)
        if(id)added.push(id)
        const version=library.list().find(v=>v.id===tag.name)
        if(version)known.set(key,version)
      }catch{
        // A broken tag never replaces a working game or blocks other releases.
        failed.push(tag.name)

      }
    }
    if(tags.length<100)break
  }
  return {added,failed}
}
