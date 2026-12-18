// Owner-only tool. Fetch into a dedicated bare repository, never the game checkout.
import {execFileSync} from 'node:child_process'
import {existsSync, mkdirSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const repo = join(root,'.cache','release-tags.git')
const dest = resolve(process.argv[2] || join(root,'Private Updates'))
if (!existsSync(join(root,'.cache','publisher.pem'))) throw Error('Restore your original signing key before refreshing releases.')
const git = (...args) => execFileSync('git',['-c','credential.username=bennybucketsdoo',...args],{cwd:root,stdio:'inherit',windowsHide:true})
const node = (...args) => execFileSync(process.execPath,args,{cwd:root,stdio:'inherit',windowsHide:true})
mkdirSync(join(root,'.cache'),{recursive:true})
if(!existsSync(join(repo,'HEAD'))) git('init','--bare',repo)
git('-C',repo,'fetch','--no-tags','https://bennybucketsdoo@github.com/bennybucketsdoo/dooramp-95.git','refs/tags/*:refs/tags/*','+refs/heads/*:refs/remotes/dooramp/*')
node('tools/bundle.mjs', repo)
node('tools/publish.mjs',dest)
console.log('The signed folder is ready. Existing installers did not change.')
