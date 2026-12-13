import test from 'node:test'
import assert from 'node:assert/strict'
import {make} from './recognition-fixture.mjs'

const submit=(call,{token,rows},overrides={})=>call('review-apply',{
  token,confirm:true,decisions:rows.map(({id})=>({id})),...overrides
})

test('document review keeps the original owner, automatic jump and real batch list across switches and restart',async()=>{
  const {ok,run,open,call,inspect,apply,store,root}=await make(3)
  const group=await run(['d0','d1'])
  const single=await run(['d2'])
  const state=await ok('review-state',{},await open())
  const [a,b,c]=state.outlines
  assert.deepEqual(state.batches.map(s=>s.id),[single.batchId,group.batchId])
  assert.equal(c.reviewId,single.batchId)
  assert.equal(a.id,group.batchId)
  assert.notEqual(a.reviewId,b.reviewId)
  assert.deepEqual(state.pageBatches.map(s=>[s.id,s.docIds,s.remaining,s.count]),[
    [a.reviewId,['d0'],1,1],[b.reviewId,['d1'],1,1]
  ])
  assert.equal((await call('review-inspect',{batchId:a.reviewId,autoRequestId:group.jobId})).ok,false)
  assert.equal((await ok('review-inspect',{batchId:c.reviewId,autoRequestId:single.jobId})).batch.id,single.batchId)
  const all=await inspect(group)
  const page=await inspect({batchId:a.reviewId})
  assert.equal(page.batch.pageOnly,true)
  assert.equal(page.batch.id,a.reviewId)
  assert.deepEqual(page.batch.docIds,['d0'])
  assert.deepEqual(page.rows.map(r=>r.item.docId),['d0'])
  assert.equal((await submit(call,page,{confirm:false})).ok,false)
  assert.equal((await submit(call,page,{decisions:[{id:all.rows[1].id}]})).ok,false)
  assert.equal((await call('review-inspect',{batchId:a.reviewId,targets:{[all.rows[1].id]:'other'}})).ok,false)
  const {report}=await apply(page,page.rows[0])
  assert.equal(report.batchId,a.reviewId)
  assert.equal(report.results[0].origin.batchId,group.batchId)
  assert.deepEqual((await store.get(root)).processed.map(p=>p.batchId),[group.batchId])
  assert.equal((await submit(call,all)).ok,false)
  const refreshed=await inspect(group)
  assert.deepEqual(refreshed.rows.map(r=>r.status),['finished','design'])
  await apply(refreshed,refreshed.rows[1])
  const later=await ok('review-state',{},await open())
  assert.deepEqual(later.outlines.map(o=>o.remaining),[0,0,1])
  assert.deepEqual(later.pageBatches.map(p=>p.remaining),[0,0])
  assert.deepEqual(later.batches.map(p=>p.remaining),[1,0])
  assert.equal((await inspect({batchId:b.reviewId})).rows[0].status,'finished')
})

test('an edited sibling invalidates the full preview, not the verified document; replacing that document revokes its token',async()=>{
  const {ok,run,call,docs,save,inspect,apply}=await make(3)
  const group=await run()
  const [a,b,c]=(await ok('review-state')).outlines
  const whole=await inspect(group)
  const before=await inspect({batchId:a.reviewId})
  const obsolete=await inspect({batchId:b.reviewId})
  docs[1].content+='内容已变更'
  await save()
  assert.deepEqual((await ok('review-state')).outlines.map(o=>o.reviewId),[a.reviewId,c.reviewId])
  assert.equal((await call('review-inspect',{batchId:b.reviewId})).ok,false)
  assert.equal((await submit(call,obsolete)).ok,false)
  assert.equal((await submit(call,whole)).ok,false)
  const untouched=await inspect({batchId:c.reviewId})
  await run(['d2'],{force:true})
  assert.equal((await submit(call,untouched)).ok,false)
  assert.equal((await call('review-inspect',{batchId:c.reviewId})).ok,false)
  const {workspace}=await apply(before,before.rows[0])
  assert.deepEqual(workspace.items.map(i=>i.docId),['d0'])
})

test('a single-document preview still requires a source decision for a collision with a reused sibling',async()=>{
  const {ok,call,run,inspect,apply,docs,save}=await make(3)
  docs[0].content=docs[1].content
  await save()
  await run(['d0'])
  const group=await run()
  assert.deepEqual(group.reuseIds,['d0'])
  const [a,b,c]=(await ok('review-state')).outlines
  const page={batchId:b.reviewId}
  const blocked=await inspect(page)
  assert.deepEqual(blocked.rows.map(r=>r.status),['blocked'])
  assert.deepEqual(blocked.rows[0].sources.map(s=>s.id).sort(),[a.items[0].id,b.items[0].id])
  assert.equal((await submit(call,blocked)).ok,false)
  assert.equal((await inspect(page,[a.items[0].id])).rows[0].status,'blocked')
  assert.equal((await call('review-inspect',{...page,sources:['invalid']})).ok,false)
  docs[2].content+='改写'
  await save()
  assert.equal((await call('review-inspect',{batchId:c.reviewId})).ok,false)
  assert.equal((await inspect(page)).rows[0].status,'blocked')
  const chosen=await inspect(page,[b.items[0].id])
  assert.equal(chosen.rows[0].status,'design')
  const {workspace}=await apply(chosen,chosen.rows[0])
  assert.deepEqual(workspace.items.map(i=>i.docId),['d1'])
  assert.equal((await inspect({batchId:a.reviewId})).rows[0].status,'blocked')
})

for(const target of ['request','page'])test('a corrupted '+target+' signature cannot be bypassed through page review',async()=>{
  const {store,root,run,ok,call,inspect}=await make(2)
  await run()
  const [a]=(await ok('review-state')).outlines
  const page={batchId:a.reviewId}
  const preview=await inspect(page)
  const ledger=await store.get(root)
  const req=ledger.requests[0]
  if(target==='page')req.pages[0].signature='damaged'
  else req.signature='damaged'
  await store.save(root,ledger)
  assert.equal((await call('review-inspect',page)).ok,false)
  assert.equal((await submit(call,preview)).ok,false)
  const state=await ok('review-state')
  assert.ok(!state.pageBatches.some(b=>b.id===a.reviewId))
  assert.deepEqual((await store.get(root)).processed,[])
})
