import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {existsSync, readFileSync, realpathSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import path from 'node:path'
import assert from 'node:assert/strict'

export const root = fileURLToPath(new URL('../', import.meta.url))
export const adapter = path.join(root, 'adapters/codex')
export const sha = bytes => createHash('sha256').update(bytes).digest('hex')
export const json = file => JSON.parse(readFileSync(file,'utf8').replace(/^\uFEFF/, ''))
export const versions = json(path.join(root,'version.json'))
export const pinPath = 'adapters/codex/upstream.json'
export const core = ['index.js','client.js','semantic.js','design.js','scaffold.js','docx.js']
const canonical = text => text.replaceAll('\r\n','\n')
export const lockPath = 'source-lock.json'
export const fingerprint = files => sha(JSON.stringify(Object.entries(files).sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0)))

export function readLock(dir) {
  const lock = json(path.join(dir,lockPath))
  if (lock.format !== 1 || !lock.files || !Object.keys(lock.files).length || fingerprint(lock.files) !== lock.id)
    throw Error('Invalid source-lock.json: verify the source ZIP checksum and extract again.')
  return lock
}

// A checkout always checks actual Git objects. Portable sources must instead
// match the export created after that check. The external ZIP digest is the
// trust anchor for a recipient; a self-contained lock is not a signature.
export function verifyPin(dir = root) {
  const pin = json(path.join(dir,pinPath))
  assert.match(pin.commit,/^[a-f0-9]{40}$/)
  assert.deepEqual(Object.keys(pin.files).sort(),[...core].sort(),'Incomplete upstream pin')
  const checkout = existsSync(path.join(dir,'.git'))
  const git = file => execFileSync('git',['--no-replace-objects','-C',dir,'show',pin.commit+':'+file],
    {encoding:'utf8',maxBuffer:8*1024*1024,timeout:30000,windowsHide:true})
  if (checkout) {
    assert.equal(JSON.parse(git('package.json')).version,pin.version,'Pinned core version mismatch')
  } else {
    const lock = readLock(dir)
    assert.equal(lock.commit,pin.commit,'Source provenance mismatch')
    assert.equal(lock.files[pinPath],sha(readFileSync(path.join(dir,pinPath))),'Portable source pin modified')
  }
  assert.equal(json(path.join(dir,'package.json')).version,pin.version,'Core version mismatch')
  for (const file of core) {
    const bytes = canonical(readFileSync(path.join(dir,file),'utf8'))
    assert.equal(sha(bytes),pin.files[file],'Upstream source changed: '+file)
    if (checkout) assert.equal(sha(canonical(git(file))),pin.files[file],'Upstream commit mismatch: '+file)
  }
  return pin
}

// The product release can be newer than the pinned six-file engine.
// Tag a local Codex build with its actual base, not an arbitrary release.
export function verifyCodexVersion({codex,dsh,sourceRelease,codexBase}) {
  const match=/^(\d+\.\d+\.\d+)(?:-codex-t([1-9]\d*))?$/.exec(codex)
  const bases=codexBase===undefined?[dsh,sourceRelease]:[codexBase]
  assert.ok(match&&(!match[2]||bases.includes(match[1])),'Invalid Codex version in version.json')
}

export function verifyVersions() {
  const {codex,dsh,sourceRelease} = versions
  assert.match(sourceRelease,/^\d+\.\d+\.\d+$/)
  for (const version of [codex,dsh]) assert.match(version,/^\d+\.\d+\.\d+(?:-[\w.-]+)?$/)
  verifyCodexVersion(versions)
  const pkg = f => json(path.join(adapter,f))
  const lock = pkg('package-lock.json')
  const branding = readFileSync(path.join(adapter,'src/branding.mjs'),'utf8').match(/^export const studioVersion = '([^']+)'/m)?.[1]
  for(const v of [pkg('package.json').version,pkg('plugin.json').version,lock.version,lock.packages[''].version,branding])
    assert.equal(v,codex,'Version drift: run npm run version:sync after editing version.json')
  return versions
}

// Refuse an npm lookup that would fall back to a parent checkout. The hidden
// npm lock records what was installed on this platform, including esbuild.
export function verifyDependencies(dir=adapter) {
  const lockFile=path.join(dir,'package-lock.json')
  const lock=json(lockFile).packages
  const receipt=path.join(dir,'node_modules','.package-lock.json')
  if(!existsSync(receipt)) throw Error('Run npm run setup in the source root before building.')
  const installed=json(receipt).packages
  assert.deepEqual(json(path.join(dir,'package.json')).dependencies,lock[''].dependencies,'npm lock mismatch: run npm run setup')
  const resolved={}
  for(const [name,entry] of Object.entries(lock)) {
    if(!name || entry.optional && !installed[name]) continue
    const folder=path.resolve(dir,name)
    const expected=path.resolve(realpathSync(dir),name)
    const message='Dependency mismatch: '+name+'; run npm run setup'
    assert.ok(name.startsWith('node_modules/') && !name.includes('..') && !name.includes('\\'),message)
    assert.equal(installed[name]?.integrity,entry.integrity,message)
    assert.equal(installed[name]?.version,entry.version,message)
    assert.equal(realpathSync(folder),expected,message)
    assert.equal(json(path.join(folder,'package.json')).version,entry.version,message)
    resolved[name]=entry.integrity
  }
  for(const name of Object.keys(installed)) assert.ok(Object.hasOwn(resolved,name),'Extra dependency: '+name+'; run npm run setup')
  return {lock:sha(readFileSync(lockFile)),resolved:fingerprint(resolved),count:Object.keys(resolved).length}
}
