// From the launcher project after npm run build: node --test tools/library.test.mjs
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {zipSync} from 'fflate'
import {Library} from '../out/library.js'

mkdirSync('.cache', {recursive:true})
const scratch = mkdtempSync(join('.cache', 'library-test-'))

test('offline library, game hashes, imports and removal', () => {
  const profile = join(scratch, 'user')
  const lib = new Library('games', profile)
  const versions = lib.list()
  for (const v of versions) assert.equal(lib.read(v.id).length, v.size)
  const v = versions[0]
  assert.equal(lib.importFile(lib.pathFor(v.id)), v.id)
  assert.throws(() => lib.read('../games/' + v.id))
  lib.remove(v.id)
  assert.throws(() => new Library('games', profile).read(v.id), /Restore/)
  lib.install(v.id)
  const bytes = lib.read(v.id)
  const zip = join(scratch, 'game.zip')
  for (const name of ['Dooramp 95.html', 'dooramp-95.html']) {
    writeFileSync(zip, zipSync({[name]: bytes, 'controls.txt':Buffer.from('controls')}))
    assert.equal(lib.importFile(zip), v.id)
  }
  writeFileSync(zip, zipSync({'Dooramp 95.html': bytes, '../bad':Buffer.from('bad')}))
  assert.throws(() => lib.importFile(zip))
  writeFileSync(zip, zipSync({'Play/Dooramp 95.html': bytes}))
  assert.throws(() => lib.importFile(zip))
  const local = join(scratch, 'local.html')
  writeFileSync(local, Buffer.concat([bytes, Buffer.from('<!-- extra -->')]))
  const id = lib.importFile(local)
  assert.match(id, /^local-/)
  assert.equal(lib.importFile(local), id)
  assert.equal(lib.list().length, versions.length + 1)
  assert.equal(new Library('games', profile).read(id).length, readFileSync(local).length)
  writeFileSync(lib.pathFor(id), 'changed')
  assert.throws(() => lib.read(id), /Integrity/)
})

test('private folder, signed releases, refusal of tampering and offline replay',
  {skip: !existsSync('.cache/publisher.pem') && 'Owner signing key required'}, async () => {
    const feed = join(scratch, 'feed')
    const bundle = join(scratch, 'bundle')
    const user = join(scratch, 'player')
    mkdirSync(bundle)
    execFileSync(process.execPath, ['tools/publish.mjs', feed])
    const all = JSON.parse(readFileSync('games/manifest.json')).versions
    const [next,...previous] = all
    writeFileSync(join(bundle, 'manifest.json'), JSON.stringify({versions:previous}))
    const lib = new Library(bundle, user)
    const manifest = join(feed, 'manifest.json')
    const bytes = readFileSync(manifest)
    writeFileSync(manifest, Buffer.concat([bytes, Buffer.from(' ')]))
    await assert.rejects(lib.update(feed), /signature/)
    writeFileSync(manifest, bytes)
    const payload = join(feed, next.file)
    const game = readFileSync(payload)
    const bad = Buffer.from(game)
    bad[0] ^= 1
    writeFileSync(payload, bad)
    await assert.rejects(lib.update(feed), /Integrity/)
    assert.equal(lib.list().length, previous.length)
    writeFileSync(payload, game)
    assert.deepEqual(await lib.update(feed), [next.id])
    lib.remove(next.id)
    assert.deepEqual(await lib.update(feed), [])
    assert.throws(() => lib.read(next.id), /Restore/)
    lib.install(next.id)
    assert.deepEqual(new Library(bundle,user).read(next.id), game)
  })
