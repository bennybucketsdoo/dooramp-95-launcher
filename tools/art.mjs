// Export the game's original drawing routines as local UI artwork.
import { chromium } from 'playwright-core'
import { createRequire } from 'node:module'
import { resolve, join } from 'node:path'
import { mkdirSync,writeFileSync,copyFileSync } from 'node:fs'
const game=resolve(process.argv[2]||'../Dooramp live 95')
const {buildSync}=createRequire(join(game,'package.json'))('esbuild')
const script=buildSync({stdin:{contents:`
import {wordmark} from './ui/brand.ts'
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
draw('icon',256,256,c=>{
 c.fillStyle=P.night;c.fillRect(0,0,256,256)
 stripe(c,-30,180,315,14,P.red);stripe(c,-30,204,315,6,P.red)
 const mark=document.createElement('canvas');mark.width=276;mark.height=130
 wordmark(mark.getContext('2d'),0,0,276)
 c.drawImage(mark,119,61,157,69,3,70,255,112)
})
window.assets={art,courts}
`,loader:'ts',resolveDir:join(game,'src')},bundle:true,write:false}).outputFiles[0].text
const browser=await chromium.launch({channel:'chrome'})
try{
 const p=await browser.newPage()
 p.on('pageerror',console.error)
 await p.addScriptTag({content:script})
 const {art,courts}=await p.evaluate(()=>window.assets)
 mkdirSync('ui/art',{recursive:true})
 for(const [name,data] of Object.entries(art))writeFileSync('ui/art/'+name+'.png',Buffer.from(data,'base64'))
 const png=Buffer.from(art.icon,'base64'), head=Buffer.alloc(22)
 head[2]=1;head[4]=1;head[10]=1;head[12]=32;head.writeUInt32LE(png.length,14);head[18]=22
 writeFileSync('ui/icon.ico',Buffer.concat([head,png]))
 copyFileSync(join(game,'src/assets/cover.png'),'ui/art/cover.png')
 for(const id of Object.keys(courts))copyFileSync(join(game,'docs/evidence/tour-'+id+'.png'),'ui/art/'+id+'.png')
 writeFileSync('ui/courts.js','window.courts='+JSON.stringify(courts,null,2))
 console.log('Exported',Object.keys(art).length,'graphics and',Object.keys(courts).length,'court previews')
}finally{await browser.close()}
