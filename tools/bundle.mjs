// Run from the launcher checkout: node tools/bundle.mjs <path-to-local-game-repository>
// No credentials, network lookup of tags, checkouts or edits to the game tree.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const source = process.argv[2] || process.env.DOORAMP_REPO
if (!source) throw Error('Provide the local game repository path or set DOORAMP_REPO')
const repo = resolve(source)
const out = resolve(import.meta.dirname, '../games')
const cache = resolve(import.meta.dirname, '../.cache/history')
const digest = data => createHash('sha256').update(data).digest('hex')
const git = (...args) => execFileSync('git', ['--no-optional-locks', ...args], {
  cwd: repo, windowsHide: true, maxBuffer: 64 * 1024 * 1024,
})
const text = (...args) => git(...args).toString('utf8').trim()
const gamePath = 'Play/Dooramp 95.html'
const notesPath = 'docs/Update log.txt'
// Only run source code for the three reviewed commits. New releases must contain a playable file.
const historical = new Map([
  ['aaa12330c49c3a7de1b98d9f2150cadaca93a5ed', '88a4a63de60ea2a5244300c08cce71871aaaf87925e9372bd0f3c7543ab94d71'],
  ['b390da10d5e446923c52fdbd87a865cce3c614c3', '800b2613d7bb37058644b98e426f0f2391f3df6bc817d7c6556f14e41f218f0c'],
  ['9a41ec027588f66bbec598168c5e669a5f7144ff', 'e4ef6ee80e390ce99dfa19fe7c93b7e1a73444323b8e3be274e0ff784b904040'],
])

function legacy(commit, file) {
  const expected = historical.get(commit)
  if (!expected) throw Error('Missing ' + gamePath + ' at ' + commit)
  const output = 'Release/Dooramp 95.html'
  if (!process.argv.includes('--rebuild')) {
    for (const path of [file, join(cache, commit, output)]) {
      if (existsSync(path)) {
        const data = readFileSync(path)
        if (digest(data) === expected) return data
      }
    }
  }
  const cwd = mkdtempSync(join(cache, commit.slice(0, 8) + '-'))
  const run = (cmd, args) => execFileSync(cmd, args, { cwd, windowsHide: true, stdio: 'inherit' })
  const archive = join(cwd, 'source.tar')
  git('archive', '--format=tar', '--output=' + archive, commit)
  run('tar', ['-xf', archive])
  const npm = (...args) => {
    const cli = process.env.npm_execpath || process.env.NPM_CLI_JS
    if (cli) return run(process.execPath, [cli, ...args])
    if (process.platform === 'win32') return run('cmd.exe', ['/d', '/c', 'npm.cmd', ...args])
    return run('npm', args)
  }
  npm('ci', '--no-fund', '--no-audit', '--prefer-offline')
  npm('run', 'build')
  const data = readFileSync(join(cwd, output))
  if (digest(data) !== expected) throw Error('Unexpected rebuilt bytes for ' + commit)
  return data
}

function channel(id) {
  if (/^v\d+\.\d+\.\d+$/.test(id)) return 'stable'
  if (id.includes('-beta')) return 'beta'
  if (id.includes('-alpha')) return 'alpha'
  return 'experimental'
}

mkdirSync(cache, { recursive: true })
mkdirSync(out, { recursive: true })
const tags = text('tag', '--list', '--sort=-version:refname').split(/\r?\n/).filter(Boolean)
if (!tags.length) throw Error('No local tags. Use a full clone of the game repository.')
const sources = tags.map(id => [id, 'refs/tags/' + id])
// This later Alpha 3 snapshot shipped as a play ZIP before Alpha 4.1.
sources.push(['v1.6.0-alpha.3-summit', 'eb395acdfa44870a7be5c0e3d6dd57a48e1c631e'])
// A later Alpha 2 shipped with revised jerseys under the same version number.
sources.push(['v1.7.0-alpha.2-jerseys', 'c2899600db54e677338c8ad69de4a3171a0bef78'])
const versions = []
const ids = new Set()
const staged = mkdtempSync(join(cache, 'pack-'))
for (const [id, ref] of sources) {
  if (!/^(?:v\d+\.\d+\.\d+(?:-[A-Za-z0-9][A-Za-z0-9.-]*)?|playtest-\d+)$/.test(id)) {
    console.warn('Unrecognized tag, inspect manually:', id)
    continue
  }
  if (ids.has(id.toLowerCase())) throw Error('Duplicate id ' + id)
  ids.add(id.toLowerCase())
  const commit = text('rev-parse', '--verify', ref + '^{commit}')
  const paths = text('ls-tree', '--name-only', '-r', commit, '--', gamePath, notesPath).split(/\r?\n/)
  const file = id + '.html'
  const path = join(out, file)
  const data = paths.includes(gamePath) ? git('cat-file', 'blob', commit + ':' + gamePath) : legacy(commit, path)
  const html = data.toString('utf8')
  if (!/<canvas\b/i.test(html) || !/<script\b/i.test(html) ||
      /<(script|link|img)\b[^>]*(?:src|href)\s*=\s*["'](?!data:)/i.test(html)) {
    throw Error('Not a standalone game file: ' + id)
  }
  const date = text('log', '-1', '--format=%cs', commit)
  const changelog = paths.includes(notesPath)
    ? text('cat-file', 'blob', commit + ':' + notesPath)
    : text('log', '-1', '--format=%s', commit)
  const sha256 = digest(data)
  if (existsSync(path)) {
    if (sha256 !== digest(readFileSync(path))) throw Error('Refusing to overwrite changed game ' + file)
  } else {
    writeFileSync(join(staged, file), data, { flag: 'wx' })
  }
  versions.push({ id, channel: channel(id), date, size: data.length, sha256, file, changelog, commit })
}
const order = ['stable', 'beta', 'alpha', 'experimental']
versions.sort((a,b) => order.indexOf(a.channel) - order.indexOf(b.channel) ||
  b.id.localeCompare(a.id, 'en', { numeric: true }))
if (!versions.some(v => v.channel === 'stable')) throw Error('Missing stable builds')
const manifest = join(out, 'manifest.json')
if (existsSync(manifest)) {
  const old = JSON.parse(readFileSync(manifest, 'utf8')).versions
  for (const entry of old) {
    const current = versions.find(v => v.id === entry.id)
    if (!current || current.sha256 !== entry.sha256) throw Error('Missing or changed release ' + entry.id)
  }
}
for (const v of versions) {
  const pending = join(staged, v.file)
  if (existsSync(pending)) renameSync(pending, join(out, v.file))
  if (digest(readFileSync(join(out, v.file))) !== v.sha256) throw Error('Failed validation ' + v.id)
}
writeFileSync(join(staged, 'manifest.json'), JSON.stringify({ versions }, null, 2) + '\n')
renameSync(join(staged, 'manifest.json'), manifest)
console.log('Verified', versions.length, 'offline builds, latest stable:', versions[0].id)

