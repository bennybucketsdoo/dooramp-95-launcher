// Publish only game HTML and a signed catalog to an owner-selected folder.
// Run after bundling the reviewed tags. .cache/publisher.pem must stay private.
import { createHash, createPublicKey, randomUUID, sign, verify } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

const base = fileURLToPath(new URL('../', import.meta.url))
const source = join(base, 'games')
assert(process.argv.length === 3, 'Usage: node tools/publish.mjs <private-update-folder>')
const target = resolve(process.argv[2])
const pub = createPublicKey({
  key: Buffer.from('MCowBQYDK2VwAyEAnH640IoHbv4ViAR4S7GcJC+4376SBkkjbix3wR4+yJI=', 'base64'),
  format: 'der', type: 'spki'
})
const privateKey = readFileSync(join(base, '.cache', 'publisher.pem'))
const data = readFileSync(join(source, 'manifest.json'))
const signature = sign(null, data, privateKey)
assert(verify(null, data, pub, signature), 'Wrong publisher key.')
const { versions } = JSON.parse(data)
assert(versions.length && data.length <= 4 * 1024 * 1024, 'Invalid catalog size.')
mkdirSync(target, { recursive: true })
const catalogPath = join(target, 'manifest.json')
const sigPath = join(target, 'manifest.sig')
if (existsSync(catalogPath) || existsSync(sigPath)) {
  // Do not replace an unrelated catalog, or silently remove historical releases.
  const previous = readFileSync(catalogPath)
  assert(verify(null, previous, pub, readFileSync(sigPath)), 'Choose an empty folder or this launcher’s existing update folder.')
  for (const old of JSON.parse(previous).versions) {
    assert(versions.some(v => v.id === old.id && v.sha256 === old.sha256), 'Missing or changed release ' + old.id)
  }
}

function write(path, value) {
  const temp = path + '.' + randomUUID() + '.tmp'
  writeFileSync(temp, value, { flag: 'wx', flush: true })
  renameSync(temp, path)
}

const ids = new Set()
for (const v of versions) {
  assert(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,95}$/.test(v.id) && !ids.has(v.id.toLowerCase()) &&
    v.file === v.id + '.html' && v.size > 0 && v.size <= 64 * 1024 * 1024, 'Invalid release entry.')
  ids.add(v.id.toLowerCase())
  const file = join(source, v.file)
  const destination = join(target, v.file)
  assert(lstatSync(file).isFile(), 'Expected a regular file.')
  const bytes = readFileSync(file)
  assert(bytes.length === v.size && createHash('sha256').update(bytes).digest('hex') === v.sha256, 'Invalid game: ' + v.id)
  if (existsSync(destination)) {
    assert(lstatSync(destination).isFile() && bytes.equals(readFileSync(destination)), 'Refusing to overwrite ' + v.id)
  } else write(destination, bytes)
}
// The client verifies the detached signature and payloads before installation.
// If a sync service delivers files out of order, retry once syncing is complete.
write(sigPath, signature)
write(catalogPath, data)
console.log('Published ' + versions.length + ' signed releases to ' + target)
