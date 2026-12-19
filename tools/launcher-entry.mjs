// Keep one stable, double-clickable entry beside the Files checkout.
import { basename, dirname, join } from 'node:path'
import { copyFileSync, mkdirSync, readFileSync, renameSync } from 'node:fs'
import { randomUUID } from 'node:crypto'

const files = dirname(import.meta.dirname)
const root = dirname(files)
if (basename(files) === 'Files' && basename(root) === 'Dooramp 95 Launcher') {
  const { version } = JSON.parse(readFileSync(join(files, 'package.json'), 'utf8'))
  const source = join(files, 'dist', 'Dooramp95-Portable-' + version + '.exe')
  const target = join(root, "Dooramp '95 Launcher.exe")
  // Stage inside Files so a failed copy cannot leave a partial EXE at the top.
  mkdirSync(join(files, '.cache'), { recursive: true })
  const temp = join(files, '.cache', randomUUID() + '.tmp')
  copyFileSync(source, temp)
  renameSync(temp, target)
  console.log('Ready to open:', target)
}
