// Export the game's original drawing routines as local UI artwork.
import { chromium } from 'playwright-core'
import { createRequire } from 'node:module'
import { resolve, join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { readFileSync,mkdirSync,writeFileSync,copyFileSync } from 'node:fs'
const game=resolve(process.argv[2]||process.env.DOORAMP_REPO||'../../Dooramp live 95')
const {build}=createRequire(join(game,'package.json'))('esbuild')
const script=(await build({plugins:[{name:'export-gold-type',setup(builder){
  builder.onLoad({filter:/[\\/]brand\.ts$/},args=>({loader:'ts',contents:readFileSync(args.path,'utf8')+'\nexport {logoPart}'}))
}}],stdin:{contents:`
import {wordmark,logoPart} from './ui/brand.ts'
import {print, stripe,P} from './ui/pixel.ts'
import {badge} from './ui/badges.ts'
import {teams} from './fixture.ts'
import {courtIds,courts} from './courts.ts'
const art={}
function draw(name,w,h,fn){
 const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h
 const c=canvas.getContext('2d');c.imageSmoothingEnabled=false;fn(c)
 art[name]=canvas.toDataURL().split(',')[1]
}
draw('mast',640,448,c=>{
 stripe(c,34,30,52,18,P.red)
 print(c,'NDL',43,33,1.85,P.white,'left',36,true,true)
 print(c,'NATIONAL DOORAMP LEAGUE',97,35,1.4,P.ice,'left',185,false,true)
 wordmark(c,19,55)
})
draw('brand',276,130,c=>wordmark(c,0,0,276))
for(const [id,label] of Object.entries({play:'PLAY',versions:'VERSIONS',settings:'SETTINGS',news:"WHAT'S NEW",notes:'RELEASE NOTES'})){
 const s=id==='play'?8:4
 draw(id,label.length*6*s+2*s,7*s,c=>print(c,label,0,0,s,id==='play'?P.night:P.white,'left',640,true,true))
}
for(const id of courtIds){
 const team=teams.find(t=>t.logo===courts[id].club)
 if(team)draw(id+'-badge',48,40,c=>badge(c,team,24,20,1))
}
// Draw the two gold digits and apostrophe with the original glyph renderer.
// Small taskbar sizes lose the apostrophe, so give both digits the full width.
const sizes=[16,20,24,32,40,48,64,96,128,256]
for(const size of sizes) draw('icon-'+size,size,size,c=>{
 const small=size<=32
 const tile=document.createElement('canvas');tile.width=tile.height=256
 const ctx=tile.getContext('2d')
 ctx.fillStyle=P.night;ctx.fillRect(0,0,256,256)
 stripe(ctx,-40,190,268,15,P.red)
 stripe(ctx,-40,213,213,7,'#af253c')
 if(small)logoPart(ctx,"95",7,49,12,12,true)
 else logoPart(ctx,"'95",18,54,9,11,true)
 c.drawImage(tile,0,0,size,size)
})
draw('brand-large',2208,1040,c=>wordmark(c,0,0,2208))
window.assets={art,courts,sizes}
`,loader:'ts',resolveDir:join(game,'src')},bundle:true,write:false})).outputFiles[0].text
const browser=await chromium.launch({channel:'chrome'})
try{
 const p=await browser.newPage()
 p.on('pageerror',console.error)
 await p.addScriptTag({content:script})
 const {art,courts,sizes}=await p.evaluate(()=>window.assets)
 mkdirSync('ui/art',{recursive:true})
 mkdirSync('Brand',{recursive:true})
 const decode=name=>Buffer.from(art[name],'base64')
 const images=sizes.map(n=>decode('icon-'+n))
 const head=Buffer.alloc(6+16*sizes.length)
 head.writeUInt16LE(1,2);head.writeUInt16LE(sizes.length,4)
 let offset=head.length
 images.forEach((bytes,i)=>{
   const start=6+16*i
   head[start]=head[start+1]=sizes[i]%256
   head.writeUInt16LE(1,start+4);head.writeUInt16LE(32,start+6)
   head.writeUInt32LE(bytes.length,start+8);head.writeUInt32LE(offset,start+12)
   offset+=bytes.length
 })
 writeFileSync('ui/icon.ico',Buffer.concat([head,...images]))
 writeFileSync('ui/art/icon.png',decode('icon-256'))
 writeFileSync('Brand/Dooramp-95-Logo.png',decode('brand-large'))
 writeFileSync('Brand/Dooramp-95-Logo-native.png',decode('brand'))
 copyFileSync('ui/icon.ico','Brand/Dooramp-95.ico')
 copyFileSync('ui/art/icon.png','Brand/Dooramp-95-Icon.png')
 // Pin both covers to their releases. The current working game's art can change.
 for(const [tag,name] of [['v1.7.0-alpha.4','cover'],['v1.7.0-alpha.5','cover-1.7']]){
   const data=execFileSync('git',['-C',game,'cat-file','blob',tag+':src/assets/cover.png'],{windowsHide:true,maxBuffer:8*1024**2})
   writeFileSync('ui/art/'+name+'.png',data)
 }
 if(process.argv.includes('--brand-only'))console.log('Exported covers, icon and wordmark')
 else{
 for(const [name,data] of Object.entries(art)){
   if(!name.startsWith('icon-')&&name!=='brand-large')writeFileSync('ui/art/'+name+'.png',Buffer.from(data,'base64'))
 }
 for(const id of Object.keys(courts))copyFileSync(join(game,'docs/evidence/tour-'+id+'.png'),'ui/art/'+id+'.png')
 writeFileSync('ui/courts.js','window.courts='+JSON.stringify(courts,null,2))
 console.log('Exported',Object.keys(art).length,'graphics and',Object.keys(courts).length,'court previews')
 }
}finally{await browser.close()}
