import { createHash, createPublicKey, randomUUID, verify } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { lstat, readFile } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import { crc32, inflateRawSync } from 'node:zlib'

// Pin a public key, never a publisher credential, in the desktop app.
const key = createPublicKey({
  key: Buffer.from('MCowBQYDK2VwAyEAnH640IoHbv4ViAR4S7GcJC+4376SBkkjbix3wR4+yJI=', 'base64'),
  format: 'der', type: 'spki'
})
const maxGame = 64 * 1024 * 1024
const maxManifest = 4 * 1024 * 1024
const channels = ['stable', 'beta', 'alpha', 'experimental']

interface Entry {
  id: string
  channel: string
  date: string
  size: number
  sha256: string
  file: string
  changelog: string
  commit?: string
  preview?: boolean
  foundAt?: number
}
export interface Release extends Entry { installed: boolean }
interface State { versions: Entry[], removed: string[] }

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw Error(message)
}

function bounded(path: string, limit: number) {
  const info = lstatSync(path)
  check(info.isFile() && info.size <= limit, 'Invalid or oversized file: ' + basename(path))
  return readFileSync(path)
}

async function fromFolder(path: string, limit: number) {
  const info = await lstat(path)
  check(info.isFile() && info.size <= limit, 'Invalid or oversized update: ' + basename(path))
  return readFile(path)
}

function validate(entries: Entry[]) {
  check(Array.isArray(entries), 'Invalid version catalog.')
  const ids = new Set<string>()
  for (const v of entries) {
    check(v && typeof v.id === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,95}$/.test(v.id)
      && !/^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(v.id)
      && !ids.has(v.id.toLowerCase()) && v.file === v.id + '.html'
      && channels.includes(v.channel) && typeof v.changelog === 'string'
      && typeof v.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v.date)
      && typeof v.sha256 === 'string' && /^[a-f0-9]{64}$/.test(v.sha256)
      && Number.isSafeInteger(v.size) && v.size > 0 && v.size <= maxGame,
      'Invalid or duplicate game entry.')
    ids.add(v.id.toLowerCase())
  }
  return entries
}

function hash(data: Buffer) { return createHash('sha256').update(data).digest('hex') }

function verified(v: Entry, data: Buffer) {
  check(data.length === v.size && hash(data) === v.sha256, 'Integrity check failed for ' + v.id)
  return data
}

// Read only the two ZIP layouts shipped by the game. No extracted file paths,
// ZIP64, nested archives, encryption, or allocation based on untrusted sizes.
export function zipGame(buf: Buffer): Buffer {
  const invalid = 'Choose the official play or website ZIP, or a standalone HTML file.'
  try {
    const end = buf.lastIndexOf(Buffer.from([80, 75, 5, 6]))
    check(end >= 0 && end + 22 + buf.readUInt16LE(end + 20) === buf.length, invalid)
    const count = buf.readUInt16LE(end + 10)
    let i = buf.readUInt32LE(end + 16)
    const central = i
    check(count <= 32 && buf.readUInt32LE(end + 4) === 0 &&
      i + buf.readUInt32LE(end + 12) === end, invalid)
    let game: Buffer | undefined
    for (let n = 0; n < count; n++) {
      check(buf.readUInt32LE(i) === 0x02014b50, invalid)
      const method = buf.readUInt16LE(i + 10)
      const packed = buf.readUInt32LE(i + 20)
      const size = buf.readUInt32LE(i + 24)
      const length = buf.readUInt16LE(i + 28)
      const offset = buf.readUInt32LE(i + 42)
      const name = buf.toString('utf8', i + 46, i + 46 + length)
      check(!/[\/\\:\0]/.test(name) && name !== '..', invalid)
      if (/\.html?$/i.test(name)) {
        check(!game && ['Dooramp 95.html', 'dooramp-95.html'].includes(name)
          && !(buf.readUInt16LE(i + 8) & 1) && (method === 0 || method === 8)
          && size > 0 && size <= maxGame && buf.readUInt32LE(offset) === 0x04034b50
          && buf.readUInt16LE(offset + 8) === method && buf.readUInt16LE(offset + 26) === length
          && buf.toString('utf8', offset + 30, offset + 30 + length) === name, invalid)
        const start = offset + 30 + length + buf.readUInt16LE(offset + 28)
        check(start + packed <= central, invalid)
        const payload = buf.subarray(start, start + packed)
        game = method === 0 ? payload : inflateRawSync(payload, { maxOutputLength: size })
        check(game.length === size && crc32(game) === buf.readUInt32LE(i + 16), invalid)
      }
      i += 46 + length + buf.readUInt16LE(i + 30) + buf.readUInt16LE(i + 32)
    }
    check(i === end && game, invalid)
    return game
  } catch { throw Error(invalid) }
}

export class Library {
  private readonly bundled: Entry[]
  private readonly index: string
  private state: State

  constructor(private bundleDir: string, private userDir: string) {
    this.index = join(userDir, 'library.json')
    this.bundled = validate(JSON.parse(bounded(join(bundleDir, 'manifest.json'), maxManifest).toString()).versions)
    mkdirSync(join(userDir, 'games'), { recursive: true })
    this.state = existsSync(this.index)
      ? JSON.parse(bounded(this.index, maxManifest).toString())
      : { versions: [], removed: [] }
    validate(this.state.versions)
    check(Array.isArray(this.state.removed), 'Invalid local library data.')
    if(this.state.versions.some(v=>v.preview&&this.bundled.some(g=>g.sha256===v.sha256)))this.save(this.state)
  }

  private save(next: State) {
    const released=new Map([...this.bundled,...next.versions.filter(v=>!v.preview)].map(g=>[g.sha256,g.id]))
    const promoted=new Map(next.versions.filter(v=>v.preview&&released.has(v.sha256)).map(v=>[v.id,released.get(v.sha256)!]))
    if(promoted.size)next={versions:next.versions.filter(v=>!promoted.has(v.id)),removed:next.removed.map(id=>promoted.get(id)||id)}
    const bytes = Buffer.from(JSON.stringify(next))
    check(bytes.length <= maxManifest, 'Local catalog size limit reached.')
    const temp = this.index + '.' + randomUUID()
    writeFileSync(temp, bytes, { flag: 'wx', flush: true })
    renameSync(temp, this.index)
    this.state = next
  }

  list(): Release[] {
    const entries = new Map<string, Entry>()
    for (const v of [...this.state.versions, ...this.bundled]) {
      const previous = entries.get(v.id)
      check(!previous || previous.sha256 === v.sha256, 'Conflicting versions: ' + v.id)
      entries.set(v.id, v)
    }
    return Array.from(entries.values(), v => ({ ...v, installed: !this.state.removed.includes(v.id) }))
      .sort((a, b) => channels.indexOf(a.channel) - channels.indexOf(b.channel) ||
        (b.foundAt||0)-(a.foundAt||0)||b.id.localeCompare(a.id, 'en', { numeric: true }))
  }

  private entry(id: string) {
    const v = this.list().find(v => v.id === id)
    check(v, 'Unknown game version.')
    return v
  }

  private cached(v: Entry) { return join(this.userDir, 'games', v.sha256 + '.html') }

  pathFor(id: string) {
    const entry = this.entry(id)
    return this.bundled.some(v => v.id === id) ? join(this.bundleDir, entry.file) : this.cached(entry)
  }

  read(id: string) {
    const v = this.entry(id)
    check(v.installed, 'Restore this version first.')
    return verified(v, bounded(this.pathFor(id), maxGame))
  }

  // Bundled games are read-only. Removal retires a version from the playable
  // library but keeps its bytes and profile so Restore also works offline.
  remove(id: string) {
    if (this.entry(id).installed) this.save({ ...this.state, removed: [...this.state.removed, id] })
  }

  install(id: string) {
    const v = this.entry(id)
    verified(v, bounded(this.pathFor(id), maxGame))
    if (!v.installed) this.save({ ...this.state, removed: this.state.removed.filter(i => i !== id) })
  }

  private cache(v: Entry, bytes: Buffer) {
    verified(v, bytes)
    const path = this.cached(v)
    if (existsSync(path)) {
      verified(v, bounded(path, maxGame))
      return
    }
    const temp = path + '.' + randomUUID()
    writeFileSync(temp, bytes, { flag: 'wx', flush: true })
    renameSync(temp, path)
  }

  // A local work-in-progress can become a tag later. Preserve its partition
  // (keyed by digest), removal preference and all different builds.
  discover(bytes:Buffer,date:string,notes:string,tag='',commit?:string,keepTag=false):string|undefined {
    if(!bytes.length||bytes.length>maxGame)return
    const sha256=hash(bytes)
    const games=this.list()
    const same=games.find(v=>v.sha256===sha256)
    if(same&&(!same.preview||!tag)&&!keepTag)return
    const html=bytes.toString('utf8')
    if(!/<canvas\b/i.test(html)||!/<script\b/i.test(html)||!/dooramp/i.test(html)||
      !/<\/html>\s*$/i.test(html)||/<(?:script|link|img)\b[^>]*(src|href)\s*=\s*["'](?!data:)/i.test(html))return
    const collision=games.find(v=>v.id.toLowerCase()===tag.toLowerCase())
    const official=tag&&!collision
    if(!official&&(same||keepTag))return
    const embedded=html.match(/\bv(\d+\.\d+\.\d+(?:-(?:alpha|beta)\.[\d.]+)?)/i)?.[1]
    const base=tag||(embedded?'v'+embedded.slice(0,44):'local')
    const id=official?tag:base+'-build.'+sha256.slice(0,10)
    const channel=!official?'experimental':/beta/i.test(id)?'beta':/alpha/i.test(id)?'alpha':/^v\d+\.\d+\.\d+$/.test(id)?'stable':'experimental'
    const v={id,channel,date,size:bytes.length,sha256,file:id+'.html',changelog:notes.trim().slice(0,16384),commit,preview:!official,foundAt:official?undefined:Date.now()}
    validate([v])
    if(games.some(g=>g.id===id))throw Error('Build ID conflict')
    this.cache(v,bytes)
    this.save({
      versions:[...this.state.versions.filter(g=>!same?.preview||g.id!==same.id),v],
      removed:this.state.removed.map(old=>same?.preview&&old===same.id?id:old)
    })
    return id
  }

  importFile(path: string): string {
    const ext = extname(path).toLowerCase()
    check(['.html', '.htm', '.zip'].includes(ext), 'Choose a game HTML or ZIP.')
    const bytes = bounded(path, maxGame)
    const game = ext === '.zip' ? zipGame(bytes) : bytes
    const text = game.toString()
    check(/<canvas\b/i.test(text) && /<script\b/i.test(text) && /dooramp/i.test(text),
      'Expected a standalone Dooramp HTML game.')
    const sha256 = hash(game)
    const known = this.list().find(v => v.sha256 === sha256)
    if (known) {
      this.install(known.id)
      return known.id
    }
    const id = 'local-' + sha256.slice(0, 16)
    check(!this.list().some(v => v.id === id), 'Conflicting local version.')
    const v = { id, channel: 'experimental', date: new Date().toISOString().slice(0, 10),
      size: game.length, sha256, file: id + '.html', changelog: 'Local import: ' + basename(path) }
    this.cache(v, game)
    this.save({ ...this.state, versions: [...this.state.versions, v] })
    return id
  }

  async update(folder: string): Promise<string[]> {
    const content = await fromFolder(join(folder, 'manifest.json'), maxManifest)
    const signature = await fromFolder(join(folder, 'manifest.sig'), 64)
    check(verify(null, content, key, signature), 'Invalid game update signature.')
    const catalog = validate(JSON.parse(content.toString()).versions)
    const missing = () => {
      const current = new Map(this.list().map(v => [v.id.toLowerCase(), v]))
      return catalog.filter(v => {
        const old = current.get(v.id.toLowerCase())
        check(!old || (old.id === v.id && old.sha256 === v.sha256), 'Update conflicts with ' + v.id)
        return !old
      })
    }
    // Verify every new game before committing the set in a single index write.
    for (const v of missing()) this.cache(v, await fromFolder(join(folder, v.file), v.size))
    const added = missing()
    if (added.length) this.save({ ...this.state, versions: [...this.state.versions, ...added] })
    return added.map(v => v.id)
  }
}