import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm,readdir,writeFile,link} from 'node:fs/promises'
import path from 'node:path'
import {tmpdir} from 'node:os'
import {createEditBufferStore} from '../src/edit-buffer-store.mjs'
const record=(kind,rev=1)=>({id:JSON.stringify([kind,'same']),kind,title:'示例',rev,value:{uid:'same'}})
test('同名隔离与旧清除',async t=>{
  const root=await mkdtemp(path.join(tmpdir(),'studio-edit-'))
  t.after(()=>rm(root,{force:true,recursive:true}))
  const make=()=>createEditBufferStore(root,async()=>{})
  const store=make(),a=path.join(root,'A'),b=path.join(root,'B'),c=record('cards'),r=record('relics')
  await Promise.all([store.put(a,c),store.put(a,r),store.put(b,c)])
  await store.put(a,record('cards',2))
  assert.equal(await store.remove(a,c.id,1),false)
  assert.equal(await store.remove(b,r.id,1),true)
  assert.equal((await make().read(a)).find(x=>x.id===c.id).rev,2)
  assert.deepEqual(await store.read(b),[c])
  await assert.rejects(store.put(a,c))
  await assert.rejects(store.put(a,record('other')))
  await assert.rejects(store.put(a,{...r,id:c.id}))
  await assert.rejects(store.put(a,{...r,title:'不同内容'}))
  await store.put(a,r)
  assert.equal(await store.remove(a,r.id,1),true)
  assert.equal(await store.remove(a,r.id,1),true)
  await assert.rejects(store.put(a,r))
  const dir=path.join(root,'codex/edit-buffers')
  for(const file of await readdir(dir))await writeFile(path.join(dir,file),'!')
  await assert.rejects(store.put(b,c))
  for(const file of await readdir(dir)){
    await writeFile(path.join(dir,file),'[]')
    await link(path.join(dir,file),path.join(root,file))
  }
  await assert.rejects(store.put(b,c))
})
