import test from 'node:test'
import assert from 'node:assert/strict'
import {allowsSignal, gamePolicy, supportsRooms} from '../out/room-access.js'

const html=Buffer.from('dooramp95-room- 0.peerjs.com')
const preview={id:'local-build.0123456789',preview:true,channel:'experimental'}
const imported={id:'local-0123456789abcdef',channel:'experimental'}
const signal='wss://0.peerjs.com/peerjs?key=peerjs&id=dooramp95-room-ABC234&token='+'Z'.repeat(32)+'&version=1.5.5'

test('room permissions stay scoped to recognized games with the online transport',()=>{
  assert.equal(supportsRooms(preview,html),true)
  assert.equal(supportsRooms({id:'v2.0.0-alpha.3',channel:'alpha'},html),true)
  assert.equal(supportsRooms({id:'v2.0.0',channel:'stable'},html),true)
  assert.equal(supportsRooms(imported,html),false)
  assert.equal(supportsRooms({id:'v1.9.0',channel:'stable'},html),false)
  assert.equal(supportsRooms(preview,Buffer.from('Dooramp 95')),false)
  assert.equal(supportsRooms({id:'v2.0.0',channel:'stable'},Buffer.from('Dooramp 95')),false)
  assert.doesNotMatch(gamePolicy(false),/worker-src|connect-src/)
  assert.ok(gamePolicy(true).startsWith(gamePolicy(false)+';'))
  assert.match(gamePolicy(true),/connect-src wss:\/\/0\.peerjs\.com\/peerjs; worker-src blob:$/)
})

test('only Dooramp room registration and guest signaling can use the secure socket',()=>{
  const allow=url=>allowsSignal(true,'webSocket',url)
  assert.ok(allow(signal))
  assert.ok(allow(signal.replace('room-ABC234','guest-'+'P'.repeat(24))))
  assert.equal(allowsSignal(false,'webSocket',signal),false)
  assert.equal(allowsSignal(true,'xhr',signal),false)
  for(const url of [
    signal.replace('wss:','ws:'),signal.replace('0.peerjs.com','0.peerjs.com.example.org'),
    signal.replace('0.peerjs.com','0.peerjs.com:3000'),signal.replace('/peerjs?','/different?'),
    signal.replace('room-ABC234','room-A'),signal.replace('dooramp95','other'),
    signal.replace('key=peerjs','key=other'),signal+'&other=true',signal+'#fragment'
  ])assert.equal(allow(url),false)
})
