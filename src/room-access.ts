import type { Release } from './library'

// The current standalone Alpha 3 can also arrive via Import HTML/ZIP before
// its first tag. Imports have no release provenance, so match its exact bytes.
const alpha3='5e80f352e26c874a3d6f9277565b0c5b559aefd8ae884f10ad5f00d8300a74fb'
const signal='wss://0.peerjs.com/peerjs'
const offline="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"

export function supportsRooms(build:Release,html:Buffer){
  // Preview entries come only from the owner's project discovery. Manual
  // imports cannot enable networking by including a version or marker in HTML.
  const known=build.sha256===alpha3 || build.preview===true ||
    /^v(?:[2-9]|\d{2,})\./.test(build.id) && build.channel!=='experimental'
  return known && html.includes('dooramp95-room-') && html.includes('0.peerjs.com')
}

export function gamePolicy(rooms:boolean){
  return rooms?offline+'; connect-src '+signal+'; worker-src blob:':offline
}

export function allowsSignal(rooms:boolean,resourceType:string,url:string){
  if(!rooms || resourceType!=='webSocket' || !url.startsWith(signal+'?'))return false
  const {searchParams:params,hash}=new URL(url)
  if(hash || params.size!==4 || params.get('key')!=='peerjs')return false
  const id=params.get('id')||''
  return /^dooramp95-(room-[A-HJ-NP-Z2-9]{6}|guest-[A-HJ-NP-Z2-9]{24})$/.test(id) &&
    /^[A-HJ-NP-Z2-9]{32}$/.test(params.get('token')||'') &&
    /^\d+\.\d+\.\d+$/.test(params.get('version')||'')
}
