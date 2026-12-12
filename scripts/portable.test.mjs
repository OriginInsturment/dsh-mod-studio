import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync as read, writeFileSync as write, mkdtempSync, rmSync, cpSync, mkdirSync, utimesSync} from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {verifyDependencies,verifyPin,sha,core,root,pinPath,fingerprint,lockPath,json} from '../shared/checks.mjs'
import {inputs,verifySource} from './snapshot.mjs'
import {zip,verifyArchive} from './archive.mjs'
import {planUpdate} from './impact.mjs'

function fixture(t) {
  const dir=mkdtempSync(path.join(os.tmpdir(),'studio-snapshot-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true,maxRetries:3}))
  return dir
}
function seal(dir) {
  const files=inputs(dir)
  const lock={format:1,commit:json(path.join(root,pinPath)).commit,id:fingerprint(files),files}
  write(path.join(dir,lockPath),JSON.stringify(lock))
  return lock
}

test('offline verification requires the checkout-verified pin and all six files', t=>{
  const dir=fixture(t)
  for(const name of [...core,pinPath,'package.json']) cpSync(path.join(root,name),path.join(dir,name))
  assert.throws(()=>verifyPin(dir),/source-lock/)
  seal(dir)
  verifyPin(dir)
  write(path.join(dir,'index.js'),'changed')
  assert.throws(()=>verifyPin(dir),/source changed/)
  const pin=json(path.join(dir,pinPath))
  pin.files['index.js']=sha('changed')
  write(path.join(dir,pinPath),JSON.stringify(pin))
  assert.throws(()=>verifyPin(dir),/pin modified/)
})

test('inventory includes new entry points; next release may retire a file or add a new path', t=>{
  const dir=fixture(t)
  const file=path.join(dir,'new-feature.mjs')
  write(path.join(dir,'old.mjs'),'old')
  const base=seal(dir)
  write(file,'export default 1')
  assert.throws(()=>verifySource(dir),/new-feature/)
  assert.equal(planUpdate(base.files,inputs(dir)).level,'L4')
  rmSync(path.join(dir,'old.mjs'))
  seal(dir)
  const incoming=verifySource(dir)
  const plan=planUpdate(base.files,base.files,{incoming:incoming.files})
  assert.equal(plan.level,'L4')
  assert.deepEqual(plan.incoming,['new-feature.mjs','old.mjs'])
  mkdirSync(path.join(dir,'adapters/dsh-native'),{recursive:true})
  write(path.join(dir,'adapters/dsh-native/new.mjs'),'new')
  assert.throws(()=>verifySource(dir),/new.mjs/)
})

test('dependency check rejects a missing install, old receipt and actual on-disk version mismatch',t=>{
  const dir=fixture(t), folder=path.join(dir,'node_modules/example')
  const pkg={dependencies:{example:'1.0.0'}}
  const dep={version:'1.0.0',integrity:'sha512-abc'}
  const lock={packages:{'':pkg,'node_modules/example':dep}}
  write(path.join(dir,'package.json'),JSON.stringify(pkg))
  write(path.join(dir,'package-lock.json'),JSON.stringify(lock))
  assert.throws(()=>verifyDependencies(dir),/setup/)
  mkdirSync(folder,{recursive:true})
  const receipt=path.join(dir,'node_modules/.package-lock.json')
  const file=path.join(folder,'package.json')
  write(receipt,JSON.stringify({packages:{'node_modules/example':dep}}))
  write(file,JSON.stringify({version:dep.version}))
  assert.equal(verifyDependencies(dir).count,1)
  write(file,JSON.stringify({version:'0.0.9'}))
  assert.throws(()=>verifyDependencies(dir),/Dependency mismatch/)
  write(file,JSON.stringify({version:dep.version}))
  write(receipt,JSON.stringify({packages:{'node_modules/example':{...dep,integrity:'other'}}}))
  assert.throws(()=>verifyDependencies(dir),/Dependency mismatch/)
})

test('ZIP is stable across changes to timestamps and roundtrips UTF-8 and hidden paths',async t=>{
  const dir=fixture(t), folder=path.join(dir,'input')
  mkdirSync(path.join(folder,'.agents'),{recursive:true})
  const file=path.join(folder,'.agents/中文文件.txt')
  write(file,'同一个快照\n')
  const first=path.join(dir,'first.zip')
  const second=path.join(dir,'second.zip')
  zip(folder,first)
  utimesSync(file,1000000000,1000000000)
  zip(folder,second)
  assert.deepEqual(read(first),read(second))
  const report=await verifyArchive(first,folder,()=>true)
  assert.equal(report.files,1)
  assert.equal(report.sha256,sha(read(first)))
})
