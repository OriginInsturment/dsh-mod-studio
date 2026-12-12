import test from 'node:test'
import assert from 'node:assert/strict'
import {link,mkdir,mkdtemp,readFile,readdir,realpath,rename,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {projectReads} from '../src/project-reads.mjs'
import {writeCardFiles} from '../src/card-transaction.mjs'

async function fixture(t){
  const home=await realpath(await mkdtemp(path.join(tmpdir(),'studio-card-')))
  t.after(()=>rm(home,{recursive:true,force:true}))
  const root=path.join(home,'project'),dataRoot=path.join(home,'data')
  const dir=path.join(dataRoot,'card-backups')
  const files=[
    {file:'Scripts/Demo.cs',before:Buffer.from('\uFEFFint n=1;\r\n'),after:Buffer.from('\uFEFFint n=2;\r\n')},
    {file:'Demo/localization/zhs/cards.json',before:Buffer.from('{"title":"甲"}'),after:Buffer.from('{"title":"乙"}')},
  ]
  const paths=files.map(x=>path.join(root,x.file))
  for(const [i,file] of paths.entries()){
    await mkdir(path.dirname(file),{recursive:true})
    await writeFile(file,files[i].before)
  }
  const reads=projectReads(root,file=>realpath(file))
  const save=opts=>writeCardFiles({dataRoot,guardData:async file=>file,reads,className:'Demo',files,check:async()=>{},...opts})
  async function verify(expected){
    for(const [i,file] of paths.entries()){
      assert.deepEqual(await readFile(file),expected[i])
      await assert.rejects(readFile(file+'.modstudio.tmp'),{code:'ENOENT'})
    }
  }
  return {files,paths,dir,reads,save,verify}
}

test('save and reverse the pair: check sees both staged files and both backups before replacement',async t=>{
  const {files,paths,dir,save,verify}=await fixture(t)
  let checked=0
  const {backups}=await save({check:async()=>{
    checked++
    const names=await readdir(dir)
    assert.equal(names.length,2)
    for(const [i,{before,after,file}] of files.entries()){
      assert.deepEqual(await readFile(paths[i]),before)
      assert.deepEqual(await readFile(paths[i]+'.modstudio.tmp'),after)
      const name=names.find(x=>x.endsWith(path.extname(file)+'.bak'))
      assert.deepEqual(await readFile(path.join(dir,name)),before)
    }
  }})
  assert.equal(checked,1)
  await verify(files.map(x=>x.after))
  const undo=await save({files:files.map(({file,before,after})=>({file,before:after,after:before}))})
  await verify(files.map(x=>x.before))
  assert.equal(new Set([...backups,...undo.backups]).size,4)
  for(const [i,file] of files.entries()){
    assert.equal(path.dirname(backups[i]),dir)
    assert.deepEqual(await readFile(backups[i]),file.before)
    assert.deepEqual(await readFile(undo.backups[i]),file.after)
  }
})

for(const i of [0,1])test(`save just ${i?'localization':'source'} without changing its sibling`,async t=>{
  const {save,verify,files}=await fixture(t)
  const {backups}=await save({files:[files[i]]})
  assert.equal(backups.length,1)
  assert.deepEqual(await readFile(backups[0]),files[i].before)
  await verify(files.map((x,j)=>i===j?x.after:x.before))
})

test('a competing second lock is untouched and the first stage is released',async t=>{
  const {save,files,paths}=await fixture(t)
  const lock=paths[1]+'.modstudio.tmp'
  await writeFile(lock,'other')
  await assert.rejects(save(),{status:409})
  assert.equal(await readFile(lock,'utf8'),'other')
  await assert.rejects(readFile(paths[0]+'.modstudio.tmp'),{code:'ENOENT'})
  for(const [i,file] of paths.entries())assert.deepEqual(await readFile(file),files[i].before)
})

test('second backup failure prevents check and all replacements',async t=>{
  const {save,files,dir,verify}=await fixture(t)
  let checked=false
  await assert.rejects(save({guardData:async file=>{
    if(file.endsWith('.json.bak'))throw Error('backup denied')
    return file
  },check:async()=>{checked=true}}),/backup denied/)
  assert.equal(checked,false)
  assert.equal((await readdir(dir)).length,1)
  await verify(files.map(x=>x.before))
})

test('failed approval keeps both backups but no stages or changes',async t=>{
  const {save,verify,dir,files}=await fixture(t)
  await assert.rejects(save({check:async()=>{throw Error('project changed')}}),/project changed/)
  assert.equal((await readdir(dir)).length,2)
  await verify(files.map(x=>x.before))
})

for(const suffix of ['', '.modstudio.tmp'])test(`check cannot silently change ${suffix?'staged':'original'} bytes`,async t=>{
  const {save,verify,paths,files}=await fixture(t)
  const external=Buffer.from('changed')
  await assert.rejects(save({check:()=>writeFile(paths[1]+suffix,external)}),{status:409})
  await verify([files[0].before,suffix?files[1].before:external])
})

for(const conflict of [false,true])test(`late failure ${conflict?'preserves a newer edit and reports rollback conflict':'rolls back only the completed replacement'}`,async t=>{
  const {save,verify,dir,paths,files,reads}=await fixture(t)
  const external=Buffer.from('external edit')
  let interrupted=false
  const bytes=async(file,max)=>{
    if(!interrupted&&file===files[1].file&&(await readFile(paths[0])).equals(files[0].after)){
      interrupted=true
      if(conflict)await writeFile(paths[0],external)
      await writeFile(paths[1],external)
    }
    return reads.bytes(file,max)
  }
  await assert.rejects(save({reads:{...reads,bytes}}),conflict?{status:409,message:/回滚.*冲突|冲突.*回滚/}:{status:409})
  assert.equal(interrupted,true)
  assert.equal((await readdir(dir)).length,2)
  await verify([conflict?external:files[0].before,external])
})

test('reject linked destinations and stages, without modifying other names',async t=>{
  const {save,verify,paths,files}=await fixture(t)
  const other=paths[1]+'.linked'
  await assert.rejects(save({check:()=>link(paths[1]+'.modstudio.tmp',other)}))
  await verify(files.map(x=>x.before))
  assert.deepEqual(await readFile(other),files[1].after)
  await link(paths[0],paths[0]+'.linked')
  await assert.rejects(save())
  await verify(files.map(x=>x.before))
})

for(const late of [false,true])test(`reject another writer's lock swapped ${late?'during final source read':'during check'}`,async t=>{
  const {save,paths,files,reads}=await fixture(t)
  const lock=paths[0]+'.modstudio.tmp'
  let approved=false
  async function swap(){
    await rename(lock,lock+'.moved')
    await writeFile(lock,files[0].after)
  }
  const bytes=async(file,max)=>{
    if(approved&&late&&file===files[0].file)await swap()
    return reads.bytes(file,max)
  }
  const check=async()=>{approved=true;if(!late)await swap()}
  await assert.rejects(save({check,reads:{...reads,bytes}}),{status:409})
  assert.deepEqual(await readFile(lock),files[0].after)
  assert.deepEqual(await readFile(paths[0]),files[0].before)
  await assert.rejects(readFile(paths[1]+'.modstudio.tmp'),{code:'ENOENT'})
})

for(const staged of [true,false])test(`reject in-place ${staged?'stage':'source'} edits after reading the original bytes`,async t=>{
  const {save,paths,files,reads,verify}=await fixture(t)
  const external=Buffer.alloc(files[0].before.length,0x78)
  let approved=false,changed=false
  const bytes=async(file,max)=>{
    const data=await reads.bytes(file,max)
    if(approved&&!changed&&file===files[0].file){
      changed=true
      await writeFile(paths[0]+(staged?'.modstudio.tmp':''),external)
    }
    return data
  }
  await assert.rejects(save({check:async()=>{approved=true},reads:{...reads,bytes}}),{status:409})
  assert.equal(changed,true)
  await verify([staged?files[0].before:external,files[1].before])
})

test('reject invalid sets, paths and over-limit buffers before writes',async t=>{
  const {save,files,verify}=await fixture(t)
  for(const items of [[],[...files,files[0]],[files[0],files[0]],
    [{...files[0],file:'../Demo.cs'}],[{...files[1],after:Buffer.alloc(4*1024*1024+1)}]]){
    await assert.rejects(save({files:items}))
    await verify(files.map(x=>x.before))
  }
})
