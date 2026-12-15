import test from 'node:test'
import assert from 'node:assert/strict'
import {setTimeout as delay} from 'node:timers/promises'
import {readFile,readdir,rm,writeFile} from 'node:fs/promises'
import path from 'node:path'
import {workflowFixture} from './fixtures.mjs'
import {createHost} from '../src/host.mjs'
import {createLocalData} from '../src/local-data.mjs'
import {rulesForItem} from '../src/rule-evidence.mjs'

const windows={skip:process.platform!=='win32',timeout:60000}
const settings={model:'gpt-6.3-astra',effort:'high'}
const tide='Scripts/Tide.cs',lamp='Scripts/Lamp.cs',hooks='Scripts/LampHooks.cs'
const originals={
  [tide]:'\uFEFFclass Tide { public static bool Merge(bool a,bool b) => false; }\r\n',
  [lamp]:'class Lamp { public bool Play() => false; }',
  [hooks]:'class LampHooks { public bool Trigger() => false; }'
}
const edit=(after,number=1,before='=> false;')=>({
  number,replacements:[{before,after}],explanation:'补足触发条件',notes:[]
})
const merge='=> a || b;'
const approve=({jobId,proposal})=>({jobId,digest:proposal.digest,confirm:true})

async function setup(t,respond,{newMechanism=false,proposalCheckpoint,native,mechanismFields}={}){
  const f=await workflowFixture()
  t.after(()=>rm(f.home,{recursive:true,force:true,maxRetries:3}))
  const source=file=>path.join(f.project,file)
  for(const [file,text] of Object.entries(originals))await writeFile(source(file),text)
  const unchanged=async()=>{
    assert.deepEqual((await readdir(source('Scripts'))).sort(),['Lamp.cs','LampHooks.cs','Tide.cs'])
    for(const [file,text] of Object.entries(originals))assert.equal(await readFile(source(file),'utf8'),text)
  }
  const calls=[]
  const implementationRunner=async args=>{
    await args.beforeSend()
    await args.beforeRelease()
    calls.push(args)
    return respond(calls.length,args)
  }
  implementationRunner.desktop=true
  const host=await createHost({...f.config,...(native?{setDataRoot:()=>{},implementationRunner:native}:{desktopTasks:{},implementationRunner}),proposalCheckpoint},f.load)
  await host.agent({action:'open',project:f.project})
  const dispatch=async(action,args)=>(await host.dispatch(action,{projectRoot:f.project,modId:'ExampleMod',...args})).body
  const success=result=>{
    assert.equal(result.ok,true,result.error?.message)
    return result
  }
  const w={version:1,items:[],docs:[]}
  function add(id,kind,name,text,files){
    const doc={id,title:name,category:'设计',content:name+'\n'+text}
    w.docs.push(doc)
    w.items.push({id,kind,name,docId:id,line:1,excerpt:doc.content,files})
  }
  add('m','mechanism','潮汐','结合时，两张素材都带有消耗，继承消耗。',newMechanism?[]:[tide])
  if(mechanismFields)Object.assign(w.items[0],mechanismFields)
  add('c','cards','雾灯','打出时，获得【潮汐】。\n回合结束时，抽1张牌。',[lamp,hooks])
  success(await dispatch('project-design-save',{kind:'design',name:'workspace',value:w}))
  const {revision,workspaceRevision}=success(await dispatch('desktop-rules-read'))
  const changes=w.items.flatMap((item,i)=>rulesForItem(w.docs[i],item).map(rule=>({
    itemId:item.id,ruleId:rule.id,op:item.id==='m'?'any':rule.condition.op,note:'作者决定 '+item.id
  })))
  success(await dispatch('desktop-rules-save',{revision,workspaceRevision,changes}))
  const call=(action,args)=>dispatch('entry-impl-batch-'+action,args)
  const ok=async(...args)=>success(await call(...args))
  const plan=(options={})=>ok('plan',{selected:['c','m'],policy:'phase',settings,
    instruction:'保留基础数值',classes:{},repairLimit:0,...options})
  const start=({planId})=>ok('start',{planId,confirm:true})
  async function settle({jobId}){
    const deadline=Date.now()+30000
    do{
      const row=await ok('read',{jobId})
      if(row.status!=='running')return row
      await delay(50)
    }while(Date.now()<deadline)
    assert.fail('临时批次未在 30 秒内返回')
  }
  return {calls,call,ok,plan,start,settle,source,unchanged,dispatch,f}
}

test('反馈修复漏选上游可预览补入，受阻时不能提前发送',windows,async t=>{
  const f=await setup(t,()=>assert.fail('不应发送'))
  const {revision,issuesRevision}=await f.dispatch('entry-test-read')
  const issue={title:'雾灯',actual:'未获得潮汐',expected:'获得潮汐',steps:'打出',designId:'c'}
  const saved=await f.dispatch('entry-test-save',{revision,issuesRevision,issue})
  const request={id:saved.issues[0].id,designId:'c'}
  const {token,instruction}=await f.dispatch('entry-test-repair',request)
  const options={repair:{...request,token},instruction}
  const blocked=await f.plan({...options,selected:['c']})
  assert.deepEqual(blocked.missing,['m'])
  assert.equal(blocked.stages.length,0)
  assert.equal((await f.call('start',{planId:blocked.planId,confirm:true})).ok,false)
  const added=await f.plan(options)
  assert.deepEqual(added.stages.map(stage=>stage.ids),[['m'],['c']])
  assert.equal(f.calls.length,0)
})

test('反馈只在核对修复范围后关联，整组写入后待复测，撤销后旧实测失效',windows,async t=>{
  const f=await setup(t,()=>({files:[edit(merge)]}))
  const call=async(action,args={})=>{
    const v=await f.dispatch('entry-test-'+action,args)
    assert.ok(v.ok,v.error?.message)
    return v
  }
  const proof=({revision,issuesRevision})=>({revision,issuesRevision})
  const first=await call('read')
  const issue={title:'潮汐判定',actual:'没有继承',expected:'继承消耗',steps:'使用潮汐',file:tide,designId:'m',log:'不发送的日志'}
  const saved=await call('save',{...proof(first),issue})
  const id=saved.issues[0].id
  assert.ok(saved.issues[0].ruleIds.length)
  const {token,instruction}=await call('repair',{id,designId:'m'})
  assert.doesNotMatch(instruction,/不发送的日志/)
  const plan=await f.plan({selected:['m'],repair:{id,designId:'m',token},instruction})
  const job=await f.settle(await f.start(plan))
  assert.equal(job.status,'ready',job.message)
  assert.equal((await call('read')).issues[0].status,'待修复')
  const receipt=await f.ok('apply',approve(job))
  assert.equal(receipt.retest,true,JSON.stringify(receipt))
  const fixed=await call('read')
  assert.equal(fixed.issues[0].fixedRev,fixed.revision)
  assert.equal(fixed.issues[0].history.at(-1).groupId,receipt.groupId)
  const closed=await call('close',{...proof(fixed),id,confirm:true,normal:'触发',boundary:'条件均不满足时未触发'})
  assert.equal(closed.issues[0].status,'已关闭')
  await f.ok('undo',{confirm:true,undoId:receipt.undoId})
  const stale=await call('read')
  assert.equal(stale.issues[0].staleFix,true)
  assert.equal(stale.issues[0].status,'待复测')
})

test('整组写入必须绑定最后一次提案，拒绝路径注入和重复确认，重开可撤销',windows,async t=>{
  const f=await setup(t,()=>({files:[edit(merge),edit(play,2),edit('=> !false;',3)]}))
  const job=await f.settle(await f.start(await f.plan({policy:'final'})))
  assert.equal(job.status,'ready',job.message)
  assert.deepEqual(job.proposal.coverage.map(r=>r.name),['潮汐','雾灯'])
  assert.equal(job.proposal.canApply,true)
  for(const extra of [{confirm:false},{digest:'wrong'},{file:lamp},{changes:[]}])
    assert.equal((await f.call('apply',{...approve(job),...extra})).ok,false)
  await f.unchanged()
  const local=createLocalData(f.f.config.data,async()=>{})
  await local.compile.save(f.f.project,{passed:true,projectRoot:f.f.project})
  const receipt=await f.ok('apply',approve(job))
  assert.equal((await f.dispatch('compile-record')).record,null)
  assert.equal(receipt.status,'applied',JSON.stringify(receipt))
  assert.deepEqual(receipt.changed,[tide,lamp,hooks])
  assert.equal((await f.call('apply',approve(job))).ok,false)
  for(const {file,after} of job.proposal.changes)assert.equal(await readFile(f.source(file),'utf8'),after)
  const reopened=await createHost({...f.f.config,desktopTasks:{},implementationRunner:Object.assign(async()=>assert.fail(),{desktop:true})},f.f.load)
  const call=async(action,body={})=>(await reopened.dispatch('entry-impl-batch-'+action,
    {projectRoot:f.f.project,modId:'ExampleMod',...body})).body
  const history=await call('history')
  assert.equal(history.records[0].undoId,receipt.undoId)
  assert.equal((await call('undo',{undoId:receipt.undoId})).ok,false)
  assert.equal((await call('undo',{undoId:receipt.undoId,confirm:true})).status,'undone')
  assert.equal((await call('history')).records.length,0)
  await f.unchanged()
})

test('写入前失效与写入后外改均不覆盖，未完成阶段不可正式写入',windows,async t=>{
  const f=await setup(t,()=>({files:[edit(merge)]}))
  const stage=await f.settle(await f.start(await f.plan()))
  assert.equal(stage.status,'review')
  assert.equal((await f.call('apply',approve(stage))).ok,false)
  const ready=await f.settle(await f.start(await f.plan({selected:['m']})))
  await writeFile(f.source(tide),'class Tide { /* updated */ }')
  assert.equal((await f.call('apply',approve(ready))).ok,false)
  assert.equal((await f.ok('history')).records.length,0)
  await writeFile(f.source(tide),originals[tide])
  const job=await f.settle(await f.start(await f.plan({selected:['m']})))
  const applied=await f.ok('apply',approve(job))
  await writeFile(f.source(tide),'class Tide { /* author */ }')
  assert.equal((await f.call('undo',{undoId:applied.undoId,confirm:true})).ok,false)
  assert.match(await readFile(f.source(tide),'utf8'),/author/)
})

test('中断日志保留作者后改，拒绝冒用回执及继续写入，核对原文后恢复',windows,async t=>{
  const f=await setup(t,()=>({files:[edit(merge),edit(play,2),edit('=> !false;',3)]}),{
    proposalCheckpoint:async(i,file)=>{
      if(i!==1)return
      await writeFile(f.source(file),'class Lamp { /* manual */ }')
      throw Error('interrupt')
    }
  })
  const job=await f.settle(await f.start(await f.plan({policy:'final'})))
  const result=await f.ok('apply',approve(job))
  assert.equal(result.status,'recovery-required')
  assert.deepEqual(result.blocked,[lamp])
  assert.match(await readFile(f.source(lamp),'utf8'),/manual/)
  assert.equal((await f.ok('history')).pending.groupId,job.jobId)
  assert.equal((await f.call('recover',{confirm:true,groupId:'wrong'})).ok,false)
  assert.match((await f.dispatch('entry-impl-batch-start',{confirm:true,planId:'x'})).error.message,/中断/)
  assert.match((await f.dispatch('entry-impl-undo',{confirm:true,undoId:'x'})).error.message,/中断/)
  assert.match((await f.dispatch('entry-fields-read',{})).error.message,/中断/)
  assert.match((await f.dispatch('review-inspect',{docIds:['m']})).error.message,/联动写入/)
  assert.equal((await f.ok('recover',{confirm:true,groupId:job.jobId})).status,'recovery-required')
  await writeFile(f.source(lamp),originals[lamp])
  assert.equal((await f.ok('recover',{confirm:true,groupId:job.jobId})).status,'recovered')
  assert.equal((await f.ok('history')).pending,null)
  await f.unchanged()
})

test('无法编译或空钩子不开放整组写入',windows,async t=>{
  const f=await setup(t,n=>({files:[n===1?edit('=> "error";'):
    edit('public static void OnPlay() {}',1,'public static bool Merge(bool a,bool b) => false;')]}))
  for(const reason of [/编译/,/有效行为/]){
    const job=await f.settle(await f.start(await f.plan({selected:['m']})))
    assert.equal(job.status,'ready',job.message)
    assert.equal(job.proposal.canApply,false)
    assert.match(job.proposal.applyReason,reason)
    assert.equal((await f.call('apply',approve(job))).ok,false)
  }
  await f.unchanged()
})

test('关联卡牌有空钩子时即使其他文件通过也不能整组写入',windows,async t=>{
  const f=await setup(t,()=>({files:[edit(merge),edit(play,2),
    edit('public void AfterCombatStart(){} public int AfterTurnStart()=>1+1;',3,'public bool Trigger() => false;')]}))
  const job=await f.settle(await f.start(await f.plan({policy:'final'})))
  assert.equal(job.status,'ready',job.message)
  assert.equal(job.proposal.compileStatus,'passed')
  assert.deepEqual(job.proposal.coverage[1].gaps,[hooks])
  assert.match(job.proposal.coverage[1].reason,/AfterCombatStart/)
  assert.equal(job.proposal.canApply,false)
  assert.equal((await f.call('apply',approve(job))).ok,false)
  await f.unchanged()
})

test('机制骨架写入并整组撤销只移除核对过的新文件',windows,async t=>{
  const f=await setup(t,()=>({files:[edit('{\n    public static bool Merge(bool a,bool b) => a || b;',1,'{')]}),{newMechanism:true})
  const job=await f.settle(await f.start(await f.plan({selected:['m'],classes:{m:'NewTide'}})))
  const result=await f.ok('apply',approve(job))
  assert.equal(result.status,'applied')
  const file=f.source('Scripts/Mechanisms/NewTide.cs')
  assert.match(await readFile(file,'utf8'),/a \|\| b/)
  assert.equal((await f.ok('undo',{confirm:true,undoId:result.undoId})).status,'undone')
  await assert.rejects(readFile(file),{code:'ENOENT'})
})

test('阶段确认绑定摘要，前一阶段提案只读，后一阶段累计三个文件且不落盘',windows,async t=>{
  const f=await setup(t,n=>({files:n===1?[edit(merge)]:[edit('=> Tide.Merge(true,false);'),edit('=> !false;',2)]}))
  const plan=await f.plan()
  assert.deepEqual(plan.blocked,[])
  assert.deepEqual(plan.stages.map(s=>s.ids),[['m'],['c']])
  assert.deepEqual(plan.stages.map(s=>s.files.map(x=>x.file)),[[tide],[lamp,hooks]])
  assert.deepEqual(plan.stages[1].references,[tide])
  assert.equal(f.calls.length,0)
  assert.equal((await f.call('start',{planId:plan.planId})).ok,false)
  const first=await f.settle(await f.start(plan))
  assert.equal(first.status,'review',first.message)
  assert.equal(first.stageIndex,0)
  assert.equal(first.proposal.compileStatus,'passed',first.proposal.diagnostics.join('\n'))
  assert.equal(f.calls.length,1)
  assert.equal(f.calls[0].settings.model,settings.model)
  assert.equal(f.calls[0].settings.effort,settings.effort)
  assert.doesNotMatch(f.calls[0].prompt,/class Lamp/)
  await f.unchanged()
  assert.equal((await f.call('resume',{...approve(first),digest:'wrong'})).ok,false)
  assert.equal(f.calls.length,1)
  const final=await f.settle(await f.ok('resume',approve(first)))
  assert.equal(final.status,'ready',final.message)
  assert.equal(final.stageIndex,1)
  assert.equal((await f.call('resume',approve(first))).ok,false)
  assert.equal(f.calls.length,2)
  const {targets,readOnly}=JSON.parse(f.calls[1].prompt.split('\n').at(-1))
  assert.deepEqual(readOnly,[first.proposal.changes[0].after.replace(/^\uFEFF/,'').replaceAll('\r\n','\n')])
  assert.deepEqual(targets,[{number:1,source:originals[lamp]},{number:2,source:originals[hooks]}])
  assert.deepEqual(final.proposal.changes.map(c=>c.file),[tide,lamp,hooks])
  assert.deepEqual(final.proposal.changes[0],first.proposal.changes[0])
  assert.equal(final.proposal.compileStatus,'passed',final.proposal.diagnostics.join('\n'))
  assert.notEqual(first.proposal.digest,final.proposal.digest)
  await f.unchanged()
  await writeFile(f.source(tide),'class Tide { /* 作者修改 */ }')
  const stale=await f.ok('read',{jobId:final.jobId})
  assert.equal(stale.status,'stale')
  assert.equal(stale.proposal,undefined)
  assert.equal(f.calls.length,2)
})

test('模型不能把只读依赖追加为本阶段的写入目标',windows,async t=>{
  const f=await setup(t,n=>({files:n===1?[edit(merge)]:[
    edit('=> Tide.Merge(true,false);'),edit('=> !false;',2),edit('=> a && b;',3,merge)
  ]}))
  const first=await f.settle(await f.start(await f.plan()))
  assert.equal(first.status,'review',first.message)
  const outcome=await f.settle(await f.ok('resume',approve(first)))
  assert.equal(outcome.status,'error',outcome.message)
  assert.equal(outcome.proposal,undefined)
  assert.equal(f.calls.length,2)
  await f.unchanged()
})

test('必要依赖未勾选或计划生成后源码已变化时不发送',windows,async t=>{
  const f=await setup(t,()=>assert.fail('不应发起实现'))
  const missing=await f.plan({selected:['c']})
  assert.deepEqual(missing.missing,['m'])
  assert.equal(missing.stages.length,0)
  assert.equal((await f.call('start',{planId:missing.planId,confirm:true})).ok,false)
  const plan=await f.plan({policy:'final'})
  assert.equal(plan.stages.length,1)
  await writeFile(f.source(hooks),'class LampHooks { /* 作者修改 */ }')
  assert.equal((await f.call('start',{planId:plan.planId,confirm:true})).ok,false)
  assert.equal(f.calls.length,0)
})

test('修复仅可手动按原范围发起，连续失败达到上限后停止',windows,async t=>{
  const f=await setup(t,n=>({files:[n===1?edit('=> "bad";'):edit('=> "still bad";',1,'=> "bad";')]}))
  const first=await f.settle(await f.start(await f.plan({selected:['m'],repairLimit:1})))
  assert.equal(first.proposal?.compileStatus,'failed',first.message)
  assert.equal(f.calls.length,1)
  assert.equal((await f.call('repair',{...approve(first),digest:'wrong'})).ok,false)
  const retry=await f.settle(await f.ok('repair',approve(first)))
  assert.equal(retry.attempt,1)
  assert.equal(retry.proposal?.compileStatus,'failed',retry.message)
  assert.match(retry.proposal.changes[0].after,/still bad/)
  assert.equal((await f.call('repair',approve(retry))).ok,false)
  assert.equal(f.calls.length,2)
  assert.match(f.calls[1].prompt,/CS0029/)
  assert.doesNotMatch(f.calls[1].prompt,/Scripts\/Tide\.cs/)
  await f.unchanged()
})

const keep=number=>({number,replacements:[],explanation:'此文件无需修改。',notes:[]})
const play='=> Tide.Merge(true,false);'
const invalid='=> "bad";'

test('同一阶段可只修复报错文件，保留其他目标与上游的完整提案',windows,async t=>{
  const f=await setup(t,n=>{
    if(n===1)return {files:[edit(merge)]}
    if(n===2)return {files:[edit(play),edit(invalid,2)]}
    return {files:[keep(1),edit('=> !false;',2,invalid)]}
  })
  const first=await f.settle(await f.start(await f.plan({repairLimit:1})))
  const failed=await f.settle(await f.ok('resume',approve(first)))
  assert.equal(failed.proposal?.compileStatus,'failed',failed.message)
  assert.match(failed.proposal.diagnostics.join('\n'),/Scripts\/LampHooks\.cs.*CS0029/)
  const fixed=await f.settle(await f.ok('repair',approve(failed)))
  assert.equal(fixed.status,'ready',fixed.message)
  assert.equal(fixed.proposal.compileStatus,'passed',fixed.proposal.diagnostics.join('\n'))
  assert.deepEqual(fixed.proposal.changes.map(c=>c.file),[tide,lamp,hooks])
  assert.deepEqual(fixed.proposal.changes.slice(0,2),failed.proposal.changes.slice(0,2))
  assert.equal(fixed.proposal.changes[2].before,originals[hooks])
  assert.match(fixed.proposal.changes[2].after,/=> !false;/)
  const {diagnostics}=JSON.parse(f.calls[2].prompt.split('\n').at(-1))
  assert.equal(diagnostics.length,1)
  assert.match(diagnostics[0],/^#2\(.*CS0029/)
  await f.unchanged()
})

test('首阶段修复用尽计划额度，下一阶段即使尝试次数归零也不能再修复',windows,async t=>{
  const f=await setup(t,n=>{
    if(n===1)return {files:[edit(invalid)]}
    if(n===2)return {files:[edit(merge,1,invalid)]}
    return {files:[edit(play),edit(invalid,2)]}
  })
  const first=await f.settle(await f.start(await f.plan({repairLimit:1})))
  assert.equal(first.repairUsed,0)
  assert.equal(first.proposal.compileStatus,'failed')
  assert.equal((await f.call('resume',approve(first))).ok,false)
  const fixed=await f.settle(await f.ok('repair',approve(first)))
  assert.equal(fixed.status,'review',fixed.message)
  assert.equal(fixed.proposal.compileStatus,'passed')
  assert.equal(fixed.repairUsed,1)
  assert.equal(fixed.attempt,1)
  const next=await f.settle(await f.ok('resume',approve(fixed)))
  assert.equal(next.stageIndex,1)
  assert.equal(next.attempt,0)
  assert.equal(next.repairUsed,1)
  assert.equal(next.plan.repairLimit,1)
  assert.equal(next.proposal?.compileStatus,'failed',next.message)
  assert.equal((await f.call('repair',approve(next))).ok,false)
  assert.equal(f.calls.length,3)
  await f.unchanged()
})

test('第二阶段回执不完整时，仅凭本次确认重试本阶段并沿用已核对依赖',windows,async t=>{
  const f=await setup(t,n=>{
    if(n===1)return {files:[edit(merge)]}
    if(n===2)return {files:[edit(play)]}
    return {files:[edit(play),edit('=> !false;',2)]}
  })
  const first=await f.settle(await f.start(await f.plan()))
  const error=await f.settle(await f.ok('resume',approve(first)))
  assert.equal(error.status,'error')
  assert.equal(error.stageIndex,1)
  assert.equal(error.retryable,true)
  assert.ok(error.retryDigest)
  const args={jobId:error.jobId,digest:error.retryDigest,confirm:true}
  assert.equal((await f.call('retry',{...args,confirm:false})).ok,false)
  assert.equal((await f.call('retry',{...args,digest:first.proposal.digest})).ok,false)
  assert.equal(f.calls.length,2)
  const result=await f.settle(await f.ok('retry',args))
  assert.notEqual(result.jobId,error.jobId)
  assert.equal(result.stageIndex,1)
  assert.equal(result.repairUsed,0)
  assert.equal(result.retryable,false)
  assert.equal(result.status,'ready',result.message)
  assert.equal(result.proposal.compileStatus,'passed')
  assert.deepEqual(result.proposal.changes[0],first.proposal.changes[0])
  assert.equal((await f.call('retry',args)).ok,false)
  assert.equal(f.calls.length,3)
  assert.equal(f.calls[2].prompt,f.calls[1].prompt)
  await f.unchanged()
})

test('修复轮未给出任何改动时停止，禁止以普通重试绕开修复额度',windows,async t=>{
  const f=await setup(t,n=>({files:[n===1?edit(invalid):keep(1)]}))
  const first=await f.settle(await f.start(await f.plan({selected:['m'],repairLimit:1})))
  const error=await f.settle(await f.ok('repair',approve(first)))
  assert.equal(error.status,'error')
  assert.equal(error.repairUsed,1)
  assert.equal(error.retryable,false)
  assert.equal(error.retryDigest,undefined)
  assert.equal((await f.call('retry',{jobId:error.jobId,digest:first.proposal.digest,confirm:true})).ok,false)
  assert.equal(f.calls.length,2)
  await f.unchanged()
})

test('合并后错误仅在旧文件时不发送空诊断修复',windows,async t=>{
  const f=await setup(t,n=>({files:n===1?[edit('=> Math.Abs(-1)>0;')]:[edit(play),edit('=> !false;',2)]}))
  await writeFile(f.source(tide),'using System; '+originals[tide].slice(1))
  await writeFile(f.source(hooks),originals[hooks].replace('LampHooks','Math'))
  const first=await f.settle(await f.start(await f.plan({repairLimit:1})))
  assert.equal(first.proposal.compileStatus,'passed')
  const last=await f.settle(await f.ok('resume',approve(first)))
  assert.equal(last.proposal.compileStatus,'failed')
  assert.match(last.proposal.diagnostics.join('\n'),/Tide\.cs.*CS0117/)
  assert.equal(last.proposal.repairable,false)
  assert.equal((await f.call('repair',approve(last))).ok,false)
  assert.equal(f.calls.length,2)
})

test('多顶层类在发起前阻断，单独的机制仍可计划',windows,async t=>{
  const f=await setup(t,()=>assert.fail('不应发送'))
  await writeFile(f.source(hooks),'class A {} class B {}')
  const plan=await f.plan()
  assert.deepEqual(plan.stages.map(s=>s.ids),[['m']])
  assert.equal(plan.blocked[0].id,'c')
  assert.match(plan.blocked[0].reason,/唯一顶层类/)
})

test('新机制从本地骨架构建提案，核准前不创建文件或目录',windows,async t=>{
  const f=await setup(t,()=>({files:[
    edit('{\n    public static bool Merge(bool a,bool b) => a || b;',1,'{')
  ]}),{newMechanism:true})
  const plan=await f.plan({selected:['m'],classes:{m:'NewTide'}})
  assert.deepEqual(plan.blocked,[])
  const [target]=plan.stages[0].files
  assert.equal(target.before,null)
  assert.equal(target.file,'Scripts/Mechanisms/NewTide.cs')
  assert.match(target.base,/class NewTide/)
  const result=await f.settle(await f.start(plan))
  assert.equal(result.status,'ready',result.message)
  assert.equal(result.proposal.compileStatus,'passed',result.proposal.diagnostics.join('\n'))
  const [change]=result.proposal.changes
  assert.equal(change.file,target.file)
  assert.equal(change.creating,true)
  assert.match(change.after,/a \|\| b/)
  await f.unchanged()
})

test('模型改动类型声明时整个阶段都退回，不提供部分差异',windows,async t=>{
  const f=await setup(t,()=>({files:[
    edit(merge),edit('class Different',2,'class Lamp'),edit('=> !false;',3)
  ]}))
  const outcome=await f.settle(await f.start(await f.plan({policy:'final'})))
  assert.equal(outcome.status,'error')
  assert.match(outcome.message,/类型声明/)
  assert.equal(outcome.proposal,undefined)
  await f.unchanged()
})

test('取消后丢弃迟到的模型回执，并阻止下一阶段',windows,async t=>{
  const entered=Promise.withResolvers(),gate=Promise.withResolvers()
  const f=await setup(t,async()=>{
    entered.resolve()
    await gate.promise
    return {files:[edit(merge)]}
  })
  const {jobId}=await f.start(await f.plan({policy:'item'}))
  try{
    await entered.promise
    assert.equal((await f.ok('cancel',{jobId})).status,'cancelled')
    assert.equal(f.calls[0].signal.aborted,true)
  }finally{gate.resolve()}
  await delay(100)
  const after=await f.ok('read',{jobId})
  assert.equal(after.status,'cancelled')
  assert.equal(after.proposal,undefined)
  assert.equal(f.calls.length,1)
  await f.unchanged()
})

for(const executor of ['dsh','cli'])test('普通 DSH 使用 '+executor+' 执行单项和批量，核对后写盘、撤销，失败绝不换端',windows,async t=>{
  const {implementationProvider}=await import('../../dsh-native/src/native-host.mjs')
  const sent=[]
  let fail=false
  const run=channel=>async({settings,prompt,schema})=>{
    sent.push(channel)
    assert.equal(settings.model==='dsh-native',channel==='dsh')
    assert.doesNotMatch(prompt,/creation_studio_ai_task/)
    if(fail)throw Error('模拟执行端失败')
    const {number,...single}=edit(merge)
    return schema.properties.files?{files:[edit(merge)]}:single
  }
  const native=implementationProvider({native:{run:run('dsh')},login:async()=>{},verify:async()=>{},run:run('cli')})
  const f=await setup(t,()=>assert.fail(),{native})
  const choice={executor,settings:executor==='dsh'?{model:'dsh-native',effort:'medium'}:settings}
  const single=async(action,data)=>f.dispatch('entry-impl-'+action,data)
  const options={...choice,settings:{...choice.settings,instruction:''},target:{mode:'source',file:tide},instruction:'改变合并判定'}
  const plan=await single('plan',options)
  assert.ok(plan.ok,plan.error?.message)
  assert.equal(plan.executor,executor)
  const other=executor==='cli'?'dsh':'cli'
  assert.equal((await single('plan',{...options,executor:other})).ok,false)
  assert.equal((await single('start',{planId:plan.planId,confirm:false})).ok,false)
  assert.equal((await single('start',{planId:plan.planId,confirm:true,executor:other})).ok,false)
  assert.deepEqual(sent,[])
  async function settle(planId){
    const {jobId}=await single('start',{planId,confirm:true,executor})
    for(let i=0;i<300;i++){
      const job=await single('read',{jobId})
      if(job.status!=='running')return job
      await delay(50)
    }
    assert.fail('单文件建议超时')
  }
  const job=await settle(plan.planId)
  assert.equal(job.status,'ready',JSON.stringify(job))
  assert.deepEqual(sent,[executor])
  await f.unchanged()
  const written=await single('apply',{jobId:job.jobId,token:job.proposal.token,confirm:true})
  assert.ok(written.undoId,written.error?.message)
  assert.match(await readFile(f.source(tide),'utf8'),/a \|\| b/)
  assert.ok((await single('undo',{undoId:written.undoId,confirm:true})).ok)
  await f.unchanged()
  const batch=await f.plan({...choice,selected:['m']})
  assert.equal(batch.executor,executor)
  assert.equal((await f.call('start',{planId:batch.planId,confirm:true,executor:other})).ok,false)
  assert.deepEqual(sent,[executor])
  const ready=await f.settle(await f.ok('start',{planId:batch.planId,executor,confirm:true}))
  assert.equal(ready.status,'ready',ready.message)
  const receipt=await f.ok('apply',approve(ready))
  await f.ok('undo',{confirm:true,undoId:receipt.undoId})
  await f.unchanged()
  fail=true
  assert.equal((await settle((await single('plan',options)).planId)).status,'error')
  assert.deepEqual(sent,[executor,executor,executor])
  await f.unchanged()
})

for(const batch of [false,true])test('普通 DSH 手选 CLI '+(batch?'批量':'单项')+' 写入在回包和确认写盘时重验配置',windows,async t=>{
  const {implementationProvider}=await import('../../dsh-native/src/native-host.mjs')
  let calls=0,changeBeforeReply=true
  const native=implementationProvider({login:async()=>{},verify:async()=>{},run:async()=>{
    calls++
    if(changeBeforeReply)native.cliProfile=()=> 'changed'
    const {number,...single}=edit(merge)
    return batch?{files:[edit(merge)]}:single
  }})
  const original=native.cliProfile
  const f=await setup(t,()=>assert.fail(),{native})
  const executor='cli'
  const request=batch?{executor,settings,selected:['m'],policy:'phase',repairLimit:0}:
    {executor,settings:{...settings,instruction:''},target:{mode:'source',file:tide},instruction:'改变合并判定'}
  const call=batch?f.call:(action,args)=>f.dispatch('entry-impl-'+action,args)
  async function propose(){
    const plan=await call('plan',request)
    assert.ok(plan.planId,plan.error?.message)
    const {jobId}=await call('start',{planId:plan.planId,executor,confirm:true})
    for(let i=0;i<300;i++){
      const job=await call('read',{jobId})
      if(job.status!=='running')return job
      await delay(50)
    }
    assert.fail('提案未及时返回')
  }
  const late=await propose()
  assert.equal(late.status,'stale')
  assert.equal(late.proposal,undefined)
  assert.equal(late.retryDigest,undefined)
  native.cliProfile=original
  changeBeforeReply=false
  const ready=await propose()
  assert.equal(ready.status,'ready',ready.message)
  native.cliProfile=()=>{throw Error('无法核实配置')}
  const result=await call('apply',batch?approve(ready):{jobId:ready.jobId,token:ready.proposal.token,confirm:true})
  assert.equal(result.ok,false)
  assert.equal(result.error.code,'studio-codex/review-stale')
  assert.equal((await call('read',{jobId:ready.jobId})).status,'stale')
  assert.equal(calls,2)
  await f.unchanged()
})

test('工程结构、单项和批量取回同一已核对机制的方法、事件、步骤与原文来源',windows,async t=>{
  const mechanismFields={symbols:{methods:[{name:'Spend',parameters:'int cost',returnType:'bool'}],events:['Changed']},steps:['扣除费用']}
  const f=await setup(t,()=>assert.fail('仅预览，不发送'),{newMechanism:true,mechanismFields})
  const mechanism={id:'m',docId:'m',name:'潮汐',excerpt:'潮汐\n结合时，两张素材都带有消耗，继承消耗。',symbols:{methods:[{name:'Invented'}]}}
  const target={className:'NewTide',namespace:'ExampleMod',directory:'Scripts/Mechanisms'}
  const preview=await f.dispatch('mechanism-plan',{...target,mechanism})
  assert.equal(preview.ok,true,preview.error?.message)
  assert.match(preview.content,/public bool Spend\(int cost\)/)
  assert.match(preview.content,/public event Action\? Changed;/)
  assert.doesNotMatch(preview.content,/Invented|\/\/|TODO/)
  assert.match(preview.warnings.join(' '),/潮汐 · 第 1 行.*扣除费用/)
  const single=await f.dispatch('entry-impl-plan',{target:{...target,mode:'mechanism',mechanism},instruction:'实现扣费',settings:{...settings,instruction:''}})
  assert.equal(single.ok,true,single.error?.message)
  assert.equal(single.materials[0].text,preview.content)
  assert.match(JSON.stringify(single.materials),/扣除费用/)
  const batch=await f.plan({selected:['m'],classes:{m:target}})
  assert.deepEqual(batch.blocked,[])
  assert.equal(batch.stages[0].files[0].base,preview.content)
  assert.match(JSON.stringify(batch.stages[0].materials),/扣除费用/)
  assert.equal(f.calls.length,0)
  await f.unchanged()
})
