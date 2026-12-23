// Owner tool. Commit only the signed UI archive and latest.json to updates/.
// No Windows binaries, runtime, game files or publisher credentials.
import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs'
import {createHash,sign} from 'node:crypto'
import {listPackage,extractFile} from '@electron/asar'
import assert from 'node:assert/strict'
import updates from '../out/launcher-updates.js'

const source='dist/win-unpacked/resources/app.asar'
const files=listPackage(source).map(path=>path.replaceAll('\\','/'))
for(const file of files)assert(/^\/(out|ui)(\/|$)|^\/package\.json$/.test(file)&&!/\.(exe|dll|pem|key|pfx|env|map)$/i.test(file),file)
const app=JSON.parse(extractFile(source,'package.json'))
assert.equal(app.version,updates.running)
assert.equal(app.main,'out/bootstrap.js')
assert.ok(extractFile(source,'out/main.js').equals(readFileSync('out/main.js')))
const data=readFileSync(source)
const sha256=createHash('sha256').update(data).digest('hex')
const electron=readFileSync('node_modules/electron/dist/version','utf8').trim().replace(/^v/,'')
const body=Buffer.from(JSON.stringify({format:'dooramp95-win-x64-app-v1',version:app.version,sha256,size:data.length,electron}))
const signature=sign(null,body,readFileSync('.cache/launcher-signing.pem'))
const packet=Buffer.from(JSON.stringify({body:body.toString('base64'),signature:signature.toString('base64')})+'\n')
updates.authenticate(packet)
mkdirSync('updates',{recursive:true})
const target='updates/launcher-'+app.version+'.asar'
if(existsSync(target))assert.ok(readFileSync(target).equals(data),'Bump the version before changing a published archive.')
else writeFileSync(target,data,{flag:'wx'})
writeFileSync('updates/latest.json',packet)
console.log('Signed',app.version,data.length,'bytes',sha256)
