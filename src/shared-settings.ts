import {existsSync,readFileSync,renameSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
type Options=Record<string,unknown>
const limit=128*1024
const record=(v:unknown):v is Options=>!!v&&typeof v==='object'&&!Array.isArray(v)

// Older builds serialize only options they recognize. Keep newer properties
// and roster tails without sharing the rest of a build's localStorage.
function merge(previous:unknown,next:unknown,depth=0):unknown {
  if(depth>12)throw Error('Invalid game preferences')
  if(Array.isArray(next)){
    if(next.length>512)throw Error('Too many game preferences')
    const out=Array.isArray(previous)?previous.slice():[]
    next.forEach((value,i)=>{out[i]=merge(out[i],value,depth+1)})
    return out
  }
  if(!record(next))return next
  const out:Options=record(previous)?{...previous}:{}
  for(const [key,value] of Object.entries(next)){
    if(['__proto__','constructor','prototype'].includes(key))continue
    out[key]=merge(out[key],value,depth+1)
  }
  return out
}

function parse(raw:unknown):Options|undefined{
  if(typeof raw!=='string'||raw.length>limit)return
  try{
    const data=JSON.parse(raw)
    if(!record(data))return
    const result=merge(undefined,data) as Options
    const config=result.config
    // The original four-team games used config.ben instead of benny.
    if(record(config)){
      if(typeof result.benny==='boolean')config.ben=result.benny?(config.ben===2?2:0):null
      else if('ben' in config)result.benny=config.ben===0||config.ben===2
    }
    return result
  }catch{return}
}

export class SharedSettings{
  readonly file:string
  private value:Options|null|undefined
  constructor(profile:string){
    this.file=join(profile,'game-settings.json')
    if(existsSync(this.file)){
      try{
        const raw=readFileSync(this.file,'utf8')
        this.value=raw.trim()==='null'?null:parse(raw)
      }catch{ /* Try a previous build or the next game launched. */ }
    }
  }
  get initialized(){return this.value!==undefined}
  get text(){return this.value?JSON.stringify(this.value):null}
  seed(raw:unknown){
    if(!this.initialized&&parse(raw))this.save(raw)
    return this.text
  }
  save(raw:unknown){
    const next=parse(raw)
    if(!next&&raw!==null)return false
    const value=next?merge(this.value,next) as Options:null
    if(next&&value&&this.value){
      // A game with fewer teams falls back to the first two at startup.
      // Don't let an unrelated option change erase the newer team choices.
      const count=Array.isArray(next.lineups)&&Array.isArray(next.lineups[0])?next.lineups[0].length:
        record(next.config)&&'bricks' in next.config?4:undefined
      if(count)for(const side of ['home','away']){
        const prior=this.value[side]
        if(typeof prior==='number'&&prior>=count&&next[side]===(side==='home'?0:1))value[side]=prior
      }
    }
    const data=JSON.stringify(value)
    if(data.length>limit)return false
    writeFileSync(this.file+'.tmp',data,{flush:true})
    renameSync(this.file+'.tmp',this.file)
    this.value=value
    return true
  }
}
