import {lstatSync, readFileSync, readdirSync, existsSync} from 'node:fs'
import {mkdir, writeFile} from 'node:fs/promises'
import path from 'node:path'
import {fingerprint, lockPath, readLock, root, sha, verifyPin, verifyVersions} from '../shared/checks.mjs'
import {planUpdate} from './impact.mjs'

// Packaging is opt-in. Never traverse an entire developer directory, Git
// history, native build trees, local plugin configuration or test artifacts.
const dirs = new Map([
  ['scripts',/\.mjs$/], ['shared',/\.(mjs|json|md)$/],
  ['assets',/\.(png|svg)$/], ['knowledge',/\.md$/], ['bin',/\.mjs$/],
  ['locale',/\.json$/], ['.fixtures/mod-project',/\.(cs|csproj|godot|json)$/],
  ['adapters/codex/assets',/\.(png|svg)$/],
  ['adapters/codex/src',/\.(mjs|css)$/], ['adapters/codex/test',/\.mjs$/],
  ['adapters/codex/knowledge',/\.md$/],
  ['adapters/dsh-native/src',/\.(mjs|js)$/], ['adapters/dsh-native/docs',/\.md$/],
])
const files = [
  '.gitignore','.gitattributes','AI-START.md','AI-RULES.md','CHANGELOG-DUAL.md','version.json','compatibility.json',
  'index.js','design.js','client.js','semantic.js','scaffold.js','docx.js','package.json',
  'LICENSE','NOTICE.md','icon.svg','icon.png','cordis.patch.yml',
  'tools/mod-studio.character-delete.test.mjs','tools/mod-studio.logic-network.test.mjs','tools/mod-studio.logic-parser.test.mjs',
  ...['.gitignore','AI-Codex.md','README.md','build.mjs','marketplace.json','package-lock.json',
    'package.json','plugin.json','upstream.json','update-upstream.mjs','verify-ui.mjs','verify-portable.mjs',
    'release/configure.mjs','release/README-zh.md','release/THIRD-PARTY-NOTICES.txt'].map(f=>'adapters/codex/'+f),
  ...['.gitignore','README.md','AI-DSH.md','build-native.mjs','verify.mjs'].map(f=>'adapters/dsh-native/'+f)
]

function safePath(dir, name) {
  let file = dir
  for (const segment of name.split('/')) {
    file = path.join(file,segment)
    const stat = lstatSync(file,{throwIfNoEntry:false})
    if (!stat) return null
    if (stat.isSymbolicLink() || (stat.isFile() && stat.nlink !== 1)) throw Error('Linked input: '+name)
  }
  return file
}

// Inventory and export have different jobs. Account for new paths on disk,
// even if this revision does not yet know how to package them. Never import
// the code of an incoming snapshot to compare its manifest.
function inventory(dir) {
  const skip = new Set([lockPath,'.git','studio-out','node_modules','adapters/codex/node_modules',
    'adapters/codex/.build','adapters/codex/dist','adapters/codex/.test-artifacts',
    'adapters/dsh-native/out','adapters/dsh-native/.work'])
  const checkout=existsSync(path.join(dir,'.git'))
  if(checkout) for(const name of ['.superpowers','README.md','CHANGELOG.md','docs','adapters/codex/docs',
    'adapters/codex/extract-prototype.mjs','adapters/codex/sync-knowledge.mjs','adapters/codex/local-config.json'])
    skip.add(name)
  const result={}
  function walk(folder) {
    for(const entry of readdirSync(path.join(dir,folder),{withFileTypes:true})) {
      const name=folder?folder+'/'+entry.name:entry.name
      if(skip.has(name)) continue
      if(checkout && folder==='tools' && !files.includes(name)) continue
      if(entry.isSymbolicLink()) throw Error('Linked input: '+name)
      if(entry.isDirectory()) walk(name)
      else if(entry.isFile()) result[name]=sha(readFileSync(safePath(dir,name)))
      else throw Error('Unexpected input: '+name)
    }
  }
  walk('')
  return result
}

export function inputs(dir = root, {strict=false}={}) {
  const disk=inventory(dir)
  if(!strict) return disk
  const contents = {}
  function add(name) {
    const file = safePath(dir,name)
    if (!file || !lstatSync(file).isFile()) throw Error('Missing source input: '+name)
    const bytes = readFileSync(file)
    if (!name.endsWith('.png') && /(?:-----BEGIN (?:RSA |OPENSSH )?PRIVATE KEY-----|(?:gh[pousr]_|github_pat_)[a-zA-Z0-9_]{25,}|[A-Z]:[\\/]+Users[\\/]+(?!you[\\/])[^\\/\r\n'"]+[\\/])/i.test(bytes.toString('utf8')))
      throw Error('Check for personal paths or credentials before packing: '+name)
    contents[name]=sha(bytes)
  }
  function visit(folder, allowed) {
    const full = safePath(dir,folder)
    if (!full || !lstatSync(full).isDirectory()) throw Error('Missing source directory: '+folder)
    for (const entry of readdirSync(full,{withFileTypes:true})) {
      const name=folder+'/'+entry.name
      if (entry.name.startsWith('.') || entry.name==='node_modules' || entry.isSymbolicLink()) throw Error('Unexpected input: '+name)
      if (entry.isDirectory()) visit(name,allowed)
      else if (entry.isFile() && allowed.test(name)) add(name)
      else throw Error('Unclassified source input: '+name)
    }
  }
  for(const file of files) add(file)
  for(const [folder,allowed] of dirs) visit(folder,allowed)
  const unclassified=Object.keys(disk).filter(name=>!Object.hasOwn(contents,name))
  if(unclassified.length) throw Error('Review new source paths before packaging: '+unclassified.join(', '))
  return Object.fromEntries(Object.entries(contents).sort(([a],[b])=>a<b?-1:a>b?1:0))
}

export function verifySource(dir=root) {
  const lock = readLock(dir)
  const actual = inventory(dir)
  if(fingerprint(actual)!==lock.id) throw Error('Source snapshot changed: '+planUpdate(lock.files,actual).changed.join(', '))
  if(dir===root) {
    verifyPin(dir)
    verifyVersions()
  }
  return lock
}

// Copy the bytes that were measured, and recheck the staged tree before zipping.
export async function exportSource(dest) {
  const pin = verifyPin()
  verifyVersions()
  const entries=inputs(root,{strict:true})
  const lock={format:1,commit:pin.commit,id:fingerprint(entries),files:entries}
  await mkdir(dest)
  for(const [name,hash] of Object.entries(entries)){
    const file=path.join(dest,name)
    const bytes=readFileSync(safePath(root,name))
    if(sha(bytes)!==hash) throw Error('Source changed while staging: '+name)
    await mkdir(path.dirname(file),{recursive:true})
    await writeFile(file,bytes,{flag:'wx'})
  }
  await writeFile(path.join(dest,lockPath),JSON.stringify(lock,null,2)+'\n',{flag:'wx'})
  verifyPin(dest)
  return verifySource(dest)
}

export function updatePlan(incoming) {
  if(!existsSync(path.join(root,lockPath)))throw Error('No applied source-lock.json. Use the last verified source snapshot, not HEAD.')
  const base=readLock(root)
  const target=incoming && verifySource(path.resolve(incoming))
  const current=inputs()
  return {base:base.id, current:fingerprint(current), target:target?.id, ...planUpdate(base.files,current,{incoming:target?.files})}
}
