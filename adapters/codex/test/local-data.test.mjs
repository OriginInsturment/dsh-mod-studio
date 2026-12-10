import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { createLocalData } from '../src/local-data.mjs'
async function setup(){
  const root=await mkdtemp(path.join(os.tmpdir(),'local-data-')), calls=[]
  return {root,calls,...createLocalData(root, async file=>{calls.push(file);return file})}
}
test('recent keeps five newest, deduplicated',async()=>{
  const {recent}=await setup()
  for(const key of 'ABCDEFB')await recent.add(key,key)
  assert.deepEqual((await recent.list()).map(x=>x.root),[...'BFEDC'])
  if(process.platform==='win32')assert.equal((await recent.add('b','new'))[1].root,'F')
})
test('forget removes one entry',async()=>{
  const {recent}=await setup()
  await recent.add('A','A');await recent.add('B','B')
  assert.deepEqual((await recent.forget('A')).map(x=>x.root),['B'])
})
test('compile records are stored per project',async()=>{
  const {compile}=await setup()
  assert.equal(await compile.get('C'),null)
  for(const key of 'AB')await compile.save(key,{projectRoot:key})
  for(const key of 'AB')assert.equal((await compile.get(key)).projectRoot,key)
})
test('every access goes through guardData',async()=>{
  const {calls,recent,compile}=await setup()
  await recent.add('A','A');await compile.save('A',{});await compile.get('A')
  for(const re of [/recent\.json$/,/[a-f0-9]{16}\.json$/])assert.ok(calls.filter(x=>re.test(x)).length>=2)
})
test('a corrupt recent file is not silently erased',async()=>{
  const {recent,root}=await setup()
  await recent.add('A','A')
  const file=path.join(root,'codex/recent.json')
  await writeFile(file,'{bad')
  await assert.rejects(recent.list())
  assert.equal(await readFile(file,'utf8'),'{bad')
})
