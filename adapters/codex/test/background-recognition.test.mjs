import test from 'node:test'
import assert from 'node:assert/strict'
import {setTimeout as delay} from 'node:timers/promises'
import {workflowFixture} from './fixtures.mjs'
import {createHost} from '../src/host.mjs'
import {designDigest} from '../src/shell/design-model.mjs'

const doc=(id,content,category='设计')=>({id,category,title:'样稿'+id,content,status:'草稿'})
const card={kind:'cards',name:'墨羽',line:1,end:2,fields:[{key:'cost',value:'1',line:2}],parts:[]}
const reply={items:[card]}
async function fixture(aiRunner){
  const f=await workflowFixture()
  const open=async()=>await createHost({...f.config,aiRunner},f.load)
  const host=await open()
  const w={version:1,items:[],docs:[doc('a','墨羽\n1费 技能'),doc('b','不应发送的另一篇'),doc('ref','不可提取','参考')]}
  const call=async(action,payload={},h=host)=>(await h.dispatch(action,{...payload,projectRoot:f.project,modId:'ExampleMod'})).body
  const ok=async(...a)=>{
    const r=await call(...a)
    assert.ok(r.ok,r.error?.message)
    return r
  }
  const save=async()=>{
    const {revision}=await ok('project-record-read',{name:'workspace',kind:'design'})
    await ok('project-design-save',{name:'workspace',kind:'design',value:w,revision})
  }
  await save()
  const args=async(docIds=['a'])=>({docIds,designDigest:await designDigest(w,docIds),confirm:true})
  const start=async(ids)=>{
    const selection=await args(ids)
    const {planId}=await ok('review-ai-plan',selection)
    return ok('review-ai-start',{...selection,planId})
  }
  const settle=async({jobId})=>{
    for(let i=0;i<100;i++){
      const x=await ok('review-ai-read',{jobId})
      if(x.status!=='running')return x
      await delay(20)
    }
    assert.fail('识别超时')
  }
  return {ok,call,w,save,args,start,settle,host,open}
}
test('background recognition requires an explicit, matching selection; no original record or draft changes before review',async()=>{
  const calls=[]
  const {ok,call,args,start,settle,open,w}=await fixture(async input=>{calls.push(input);return reply})
  const state=await ok('state')
  for(const change of [{confirm:false},{designDigest:'old'},{docIds:['ref']},{docIds:['a','a']}])
    assert.equal((await call('review-ai-start',{...await args(),...change})).ok,false)
  assert.equal(calls.length,0)
  const job=await settle(await start())
  assert.equal(job.status,'ready',job.message)
  assert.equal(calls.length,1)
  assert.match(calls[0].prompt,/墨羽/)
  assert.doesNotMatch(calls[0].prompt,/不应发送|不可提取/)
  const reopened=await open()
  const {outlines,batches,pending}=await ok('review-state',{},reopened)
  assert.deepEqual(outlines[0].items.map(i=>i.name),['墨羽'])
  assert.equal(batches[0].id,job.batchId)
  assert.equal(batches[0].source,'model')
  assert.deepEqual(pending,[])
  const {token,rows}=await ok('review-inspect',{batchId:job.batchId},reopened)
  assert.equal(rows[0].status,'pending')
  const decisions=[{id:rows[0].id}]
  assert.equal((await call('review-apply',{token,decisions},reopened)).ok,false)
  assert.deepEqual((await ok('state')).drafts,state.drafts)
  assert.deepEqual((await ok('project-record-read',{name:'workspace',kind:'design'})).value,w)
  await ok('review-apply',{token,decisions,confirm:true},reopened)
  assert.equal((await ok('review-state')).pending[0].name,'墨羽')
})
test('cancel is non-blocking and a late completion cannot displace a newer result or send the remaining docs',async()=>{
  const gate=Promise.withResolvers(),seen=Promise.withResolvers()
  let calls=0
  const {ok,call,start,settle,args}=await fixture(async({signal})=>{
    if(++calls>1)return {items:[]}
    seen.resolve(signal)
    return gate.promise
  })
  const {jobId}=await start(['a','b'])
  const signal=await seen.promise
  assert.equal((await call('review-ai-start',await args())).ok,false)
  assert.equal((await ok('review-ai-cancel',{jobId})).status,'cancelled')
  assert.equal(signal.aborted,true)
  const next=await settle(await start())
  gate.resolve(reply)
  await delay(50)
  assert.equal(next.status,'error')
  assert.match(next.message,/未识别到条目/)
  assert.deepEqual(next.failedIds,['a'])
  assert.equal(calls,2)
  assert.deepEqual((await ok('review-state')).batches,[])
})
test('edits during recognition invalidate the batch, and stale results never reappear as an active outline',async()=>{
  const gate=Promise.withResolvers(),seen=Promise.withResolvers()
  let count=0
  const {ok,start,settle,w,save}=await fixture(async()=>{if(++count===1)return reply;seen.resolve();return gate.promise})
  const first=await settle(await start())
  assert.equal(first.status,'ready')
  const second=await start(['a','b'])
  await seen.promise
  w.docs[0].content='新文档'
  await save()
  gate.resolve(reply)
  assert.equal((await settle(second)).status,'error')
  const state=await ok('review-state')
  assert.equal(state.batches.length,1)
  assert.equal(count,2)
  assert.deepEqual(state.outlines,[])
})
test('runner errors cannot leak document content; fresh confirmation retries without a hidden fallback',async()=>{
  let count=0
  const {ok,start,settle}=await fixture(async()=>{if(++count===1)throw Error('private payload');return reply})
  const failure=await settle(await start())
  assert.equal(failure.status,'error')
  assert.doesNotMatch(failure.message,/private payload/)
  assert.deepEqual((await ok('review-state')).batches,[])
  assert.equal((await settle(await start())).status,'ready')
  assert.equal(count,2)
})
test('second host can read and cancel, never double submit; stale automatic preview is blocked',async()=>{
  const gate=Promise.withResolvers(),seen=Promise.withResolvers()
  let calls=0
  const {ok,call,w,args,open,start,settle}=await fixture(async({signal})=>{
    if(++calls===1)return reply
    seen.resolve(signal)
    return gate.promise
  })
  const first=await settle(await start())
  const other=await open()
  const next=await start(['a','b'])
  const signal=await seen.promise
  assert.equal((await ok('review-ai-read',{},other)).jobId,next.jobId)
  assert.equal((await call('review-ai-start',await args(),other)).ok,false)
  assert.equal((await call('review-inspect',{batchId:first.batchId,autoRequestId:first.jobId},other)).ok,false)
  assert.equal((await ok('review-inspect',{batchId:first.batchId},other)).batch.id,first.batchId)
  assert.equal((await ok('review-ai-cancel',{jobId:next.jobId},other)).status,'cancelled')
  assert.equal((await ok('review-ai-read',{jobId:next.jobId})).status,'cancelled')
  for(let i=0;i<50&&!signal.aborted;i++)await delay(50)
  assert.equal(signal.aborted,true)
  gate.resolve(reply)
  assert.equal(calls,2)
})
test('a long selected document prevents even the first send, never silently slices the batch',async()=>{
  let calls=0
  const {w,save,args,call}=await fixture(async()=>{calls++;return reply})
  w.docs[1].content='甲'.repeat(60001)
  await save()
  const result=await call('review-ai-start',await args(['a','b']))
  assert.equal(result.ok,false)
  assert.match(result.error.message,/未发送/)
  assert.equal(calls,0)
})
test('switching away releases the persisted job and aborts before another document is sent',async()=>{
  const gate=Promise.withResolvers(),seen=Promise.withResolvers()
  let calls=0
  const {host,start,ok,settle}=await fixture(async({signal})=>{
    if(++calls>1)return reply
    seen.resolve(signal)
    return gate.promise
  })
  const {root}=await ok('state')
  const old=await start(['a','b'])
  const signal=await seen.promise
  await ok('clear-project')
  assert.equal(signal.aborted,true)
  await host.agent({action:'open',project:root})
  assert.equal((await ok('review-ai-read',{jobId:old.jobId})).status,'cancelled')
  gate.resolve(reply)
  assert.equal((await settle(await start())).status,'ready')
  assert.equal(calls,2)
})
