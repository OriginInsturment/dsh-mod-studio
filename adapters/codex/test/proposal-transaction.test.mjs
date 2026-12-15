import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {link,mkdir,mkdtemp,realpath,rm,writeFile,rename} from 'node:fs/promises'
import {currentCode,implementationFiles} from '../src/implementation-files.mjs'
import {proposalDigest} from '../src/proposal-workspace.mjs'
import {fingerprint} from '../src/entry-transaction.mjs'
import {createLocalData} from '../src/local-data.mjs'
import {withWorkspaceLock} from '../src/review-store.mjs'
import {applyGroup,undoGroup,recoverGroup,groupState} from '../src/proposal-transaction.mjs'

async function groupFixture(t,{failAt,externalCreateAt,presetChangedAfterApproval}={}){
  const root=await realpath(await mkdtemp(path.join(tmpdir(),'studio-group-')))
  t.after(()=>rm(root,{recursive:true,force:true,maxRetries:3}))
  const identity={root,modId:'Demo'}
  const files=['Scripts/A.cs','Scripts/B.cs']
  const [a,b]=files.map(file=>path.join(root,file))
  await mkdir(path.dirname(a))
  await writeFile(a,'原文')
  const scope={...identity,approvedFiles:files,revision:'r',groupId:'g',presetRevisions:{a:'v1'}}
  const changes=files.map((file,i)=>({file,before:i?null:'原文',after:'建议'+i,ruleIds:['R1']}))
  const proposal={scope,groupId:'g',presetRevisions:scope.presetRevisions,changes,compileStatus:'skipped',diagnostics:[]}
  proposal.digest=proposalDigest(proposal)
  const approval={groupId:'g',confirm:true,digest:proposal.digest}
  let data
  const io={
    store:{get:async()=>structuredClone(data),save:async(root,value)=>{data=JSON.parse(JSON.stringify(value))}},
    verify:async full=>{if(full&&presetChangedAfterApproval)throw Error('预设已变化')},
    writeCount:0,consumed:false,
    consume(){assert.equal(this.consumed,false);this.consumed=true},
    async checkpoint(i){
      this.writeCount++
      if(externalCreateAt===i+2)await writeFile(b,'外部新建')
      if(failAt===i+2)throw Error('中断')
    }
  }
  return {identity,files,a,b,proposal,approval,io,contents:()=>Promise.all(files.map(file=>currentCode(root,file))),
    run:()=>applyGroup(proposal,approval,io),state:()=>groupState(identity,io)}
}
test('第二个文件失败，前一个恢复且不删除外部新建文件',async t=>{
  const f=await groupFixture(t,{failAt:2,externalCreateAt:2})
  assert.equal((await f.run()).status,'rolled-back')
  assert.deepEqual(await f.contents(),['原文','外部新建'])
  assert.equal((await f.state()).pending,null)
})
test('只改预设也阻止接受确认，任何目标变化或摘要不符均拒绝',async t=>{
  const f=await groupFixture(t,{presetChangedAfterApproval:true})
  await assert.rejects(f.run(),/预设已变化/)
  assert.equal(f.io.writeCount,0)
  assert.equal(f.io.consumed,false)
  const g=await groupFixture(t)
  await writeFile(g.b,'建议1')
  await assert.rejects(g.run())
  assert.equal(g.io.consumed,false)
  await rm(g.b)
  g.proposal.changes[0].after='其他'
  await assert.rejects(g.run())
  assert.equal(g.io.consumed,false)
})
test('整组撤销核对所有目标，同名同内容的作者新文件也不删除',async t=>{
  const f=await groupFixture(t)
  const result=await f.run()
  assert.equal(result.status,'applied')
  assert.deepEqual(await f.contents(),['建议0','建议1'])
  const [row]=(await f.state()).records
  assert.deepEqual(row.files,f.files)
  assert.equal(row.undoId,result.undoId)
  assert.equal(row.codeHashes[f.files[0]],fingerprint('建议0'))
  assert.ok(row.time>0)
  await rename(f.b,f.b+'.old')
  await writeFile(f.b,'建议1')
  await assert.rejects(undoGroup(f.identity,result.undoId,f.io),/文件已变化/)
  assert.deepEqual(await f.contents(),['建议0','建议1'])
  await rename(f.b+'.old',f.b)
  assert.equal((await undoGroup(f.identity,result.undoId,f.io)).status,'undone')
  assert.deepEqual(await f.contents(),['原文',null])
  assert.deepEqual((await f.state()).records,[])
})
test('撤销期间中断，恢复撤销前的组，可再次整组撤销',async t=>{
  const f=await groupFixture(t)
  const {undoId}=await f.run()
  f.io.checkpoint=()=>{throw Error('中断')}
  assert.equal((await undoGroup(f.identity,undoId,f.io)).status,'rolled-back')
  assert.deepEqual(await f.contents(),['建议0','建议1'])
  delete f.io.checkpoint
  assert.equal((await undoGroup(f.identity,undoId,f.io)).status,'undone')
  assert.deepEqual(await f.contents(),['原文',null])
})
test('中断时保留作者手改，其他目标先恢复，重开可再次核对',async t=>{
  const f=await groupFixture(t)
  f.io.checkpoint=async i=>{
    if(i===1){
      await writeFile(f.a,'手改')
      throw Error('中断')
    }
  }
  const result=await f.run()
  assert.equal(result.status,'recovery-required')
  assert.deepEqual(result.blocked,[f.files[0]])
  assert.deepEqual(await f.contents(),['手改',null])
  assert.deepEqual((await f.state()).pending.blocked,result.blocked)
  await assert.rejects(f.run(),/请先恢复/)
  assert.equal((await recoverGroup(f.identity,f.io)).status,'recovery-required')
  await writeFile(f.a,'建议0')
  assert.equal((await recoverGroup(f.identity,f.io)).status,'recovered')
  assert.deepEqual(await f.contents(),['原文',null])
  assert.equal((await f.state()).pending,null)
})
test('重放发布前的持久日志，仅删除同一身份的新增文件',async t=>{
  for(const variant of ['external','linked','published']){
    const external=variant==='external'
    const f=await groupFixture(t)
    const save=f.io.store.save
    let intent
    f.io.store.save=async (root,data)=>{
      const second=data.pending?.changes[1]
      if(second?.next&&!second.done)intent=structuredClone(data)
      await save(root,data)
    }
    await f.run()
    await save(f.identity.root,intent)
    if(external){
      await rename(f.b,f.b+'.old')
      await writeFile(f.b,'建议1')
    }
    if(variant==='linked')await link(f.b,f.b+'.'+intent.pending.changes[1].temp+'.tmp')
    const r=await recoverGroup(f.identity,f.io)
    assert.equal(r.status,external?'recovery-required':'recovered')
    assert.deepEqual(await f.contents(),['原文',external?'建议1':null])
  }
})
test('第二个目标被抢先创建相同内容，不因内容相同接管',async t=>{
  const f=await groupFixture(t)
  f.io.checkpoint=async()=>writeFile(f.b,'建议1')
  assert.equal((await f.run()).status,'rolled-back')
  assert.deepEqual(await f.contents(),['原文','建议1'])
})
test('首次发布前再验预设版本，变更后不写入',async t=>{
  const f=await groupFixture(t)
  f.io.verify=async full=>{if(full&&f.io.consumed)throw Error('预设已变化')}
  assert.equal((await f.run()).status,'rolled-back')
  assert.equal(f.io.writeCount,0)
  assert.deepEqual(await f.contents(),['原文',null])
})
test('撤销仅记录删除意图时，重开不擅自重建缺失的文件',async t=>{
  const f=await groupFixture(t)
  const {undoId}=await f.run()
  const save=f.io.store.save
  let intent
  f.io.store.save=async (root,data)=>{
    const first=data.pending?.changes[0]
    if(first?.next===null&&!first.done)intent=structuredClone(data)
    await save(root,data)
  }
  f.io.checkpoint=()=>{throw Error('中断')}
  assert.equal((await undoGroup(f.identity,undoId,f.io)).status,'rolled-back')
  await rm(f.b)
  await save(f.identity.root,intent)
  const r=await recoverGroup(f.identity,f.io)
  assert.equal(r.status,'recovery-required')
  assert.deepEqual(r.blocked,[f.files[1]])
  assert.deepEqual(await f.contents(),['建议0',null])
  assert.deepEqual((await f.state()).pending.blocked,r.blocked)
})
test('旧单文件备份与新实现组磁盘日志并存，重开后可分别撤销',async t=>{
  const f=await groupFixture(t)
  const {root,modId}=f.identity
  const openLocal=()=>createLocalData(path.join(root,'private'),async()=>{})
  const local=openLocal()
  const file='Scripts/Legacy.cs'
  const legacy=await implementationFiles(local.implementationBackups)
    .apply({...f.identity,file,before:null,after:'旧版单文件'},async()=>{})
  const original=await local.implementationBackups.get(root,modId)
  f.io.store=local.implementationGroups
  const group=await withWorkspaceLock(root,()=>f.run())
  const reopened=openLocal()
  assert.deepEqual(await reopened.implementationBackups.get(root,modId),original)
  f.io.store=reopened.implementationGroups
  await implementationFiles(reopened.implementationBackups).undo(f.identity,legacy.undoId,async()=>{})
  assert.equal(await currentCode(root,file),null)
  assert.equal((await f.state()).records[0].undoId,group.undoId)
  const result=await withWorkspaceLock(root,()=>undoGroup(f.identity,group.undoId,f.io))
  assert.equal(result.status,'undone')
  assert.deepEqual(await f.contents(),['原文',null])
  assert.deepEqual((await reopened.implementationBackups.get(root,modId)).records,[])
})
test('子进程在两次发布后带锁直接退出，立即重开从独立磁盘日志恢复',async t=>{
  const f=await groupFixture(t)
  const dir=path.join(f.identity.root,'private')
  const child=spawnSync(process.execPath,['--input-type=module','-e',`
    import {applyGroup} from ${JSON.stringify(new URL('../src/proposal-transaction.mjs',import.meta.url).href)}
    import {createLocalData} from ${JSON.stringify(new URL('../src/local-data.mjs',import.meta.url).href)}
    import {withWorkspaceLock} from ${JSON.stringify(new URL('../src/review-store.mjs',import.meta.url).href)}
    const store=createLocalData(${JSON.stringify(dir)},async()=>{}).implementationGroups
    await withWorkspaceLock(${JSON.stringify(f.identity.root)},()=>applyGroup(${JSON.stringify(f.proposal)},${JSON.stringify(f.approval)},{
      store,verify:async()=>{},consume(){},checkpoint(i){if(i===1)process.exit(42)}
    }))
  `],{windowsHide:true,timeout:10000})
  assert.equal(child.status,42,String(child.error??child.stderr))
  assert.deepEqual(await f.contents(),['建议0','建议1'])
  const store=createLocalData(dir,async()=>{}).implementationGroups
  const r=await withWorkspaceLock(f.identity.root,()=>recoverGroup(f.identity,{store,verify:async()=>{}}))
  assert.equal(r.status,'recovered')
  assert.deepEqual(await f.contents(),['原文',null])
})
