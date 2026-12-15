import test from 'node:test'
import assert from 'node:assert/strict'
import {designDigest} from '../src/shell/design-model.mjs'
import {hash} from '../src/review-store.mjs'
import {checkAnswers} from '../src/ai-document.mjs'
import {recognitionIndex,pageKey,selection,savePage,currentPageKey} from '../src/recognition-cache.mjs'
import {docs as publicDocs,answer as publicAnswer} from './public-rule-fixture.mjs'
import {make,sample,respond} from './recognition-fixture.mjs'

const badCard=(name,line)=>({kind:'cards',name,line,end:line,parts:[],
  fields:[{key:'cost',value:'9',line},{key:'damage',value:'8',line}]})

test('failed, running, cancelled and interrupted retries keep only the previous signed result for manual review',async()=>{
  const gate=Promise.withResolvers(),seen=Promise.withResolvers()
  const {docs,start,run,wait,ok,plan,open,root,store,w}=await make(2,async(d,n)=>{
    if(n===3)throw Error('网络中断')
    if(n===5){seen.resolve();await gate.promise}
    return respond(d)
  })
  const first=await run()
  const settings={model:'gpt-6.2-sol',effort:'high',instruction:'本次重试'}
  const failed=await wait(await ok('review-ai-start',{...await plan(['d0'],{settings}),settings}))
  assert.equal(failed.status,'error')
  const check=async statuses=>{
    const {outlines,recognitionStates}=await ok('review-state',{},await open())
    assert.deepEqual(outlines.map(o=>o.requestId),[first.jobId,first.jobId])
    assert.deepEqual(recognitionStates.map(r=>r.status),statuses)
    assert.equal(recognitionStates[0].previous,true)
    assert.equal((await plan()).sendIds.includes('d0'),true)
  }
  await check(['failed','ready'])
  const retry=await start(undefined,{force:true})
  try{
    await seen.promise
    await check(['running','running'])
    await ok('review-ai-cancel',{jobId:retry.jobId})
    await check(['failed','failed'])
    const ledger=await store.get(root)
    const index=recognitionIndex(ledger,'ExampleMod',w)
    assert.equal(index.valid.size,0)
    assert.equal(index.staged.size,0)
    assert.ok(index.pageView(ledger.requests[0],docs[0].id))
    assert.equal(index.pageView(ledger.requests.at(-1),docs[0].id),undefined)
  }finally{gate.resolve()}
})

test('single-page review verifies both page and batch signatures, cache owners and current provenance independently',async()=>{
  const {docs,run,w,root,store}=await make(2)
  await run(undefined,{combine:true})
  await run()
  const ledger=await store.get(root),[original,reused]=ledger.requests
  const index=()=>recognitionIndex(ledger,'ExampleMod',w)
  docs[0].content='本篇改写'
  for(const req of [original,reused]){
    assert.equal(index().view(req).historyOnly,true)
    assert.equal(index().pageView(req,'d0'),undefined)
    const valid=index().pageView(req,'d1')
    assert.deepEqual(valid.docIds,['d1'])
    assert.equal(valid.designDigest,await designDigest(w,['d1']))
    assert.deepEqual(Object.values(valid.origins),[{batchId:original.batchId,seq:original.seq,docId:'d1'}])
    assert.equal(valid.historyOnly,false)
  }
  const only=()=>index().pageView(original,'d1')
  const {signature}=original
  original.signature='stale'
  assert.equal(only(),undefined)
  assert.equal(index().pageView(reused,'d1'),undefined)
  original.signature=signature
  const p=original.pages[1]
  p.parsed.items[0].name='假条目'
  assert.equal(only(),undefined)
  p.signature=hash([original.requestId,original.seq,p.groupId,p.docId,p.key,p.parsed])
  original.view.refs[1].signature=p.signature
  original.signature=hash([original.batchId,original.view.refs,original.view.designDigest])
  assert.equal(only(),undefined)
})
test('complete failure retains signed issues across a different document and restart, never phantom names or items',async()=>{
  const {docs,ok,save,open,run,w,plan,root,store}=await make(2,(d,n)=>n===1?
    {items:[badCard('晨曦',1),badCard('模型虚构名称',2),badCard('虚构的越界项',88)]}:respond(d))
  docs[0].content='晨曦 1费\n月光'
  await save()
  assert.equal((await run(['d0'])).batchId,undefined)
  await run(['d1'])
  const state=await ok('review-state',{},await open())
  assert.deepEqual(state.outlines.map(o=>o.docIds),[['d1']])
  const [page]=state.recognitionStates
  assert.equal(page.status,'failed')
  assert.deepEqual(page.issues.map(i=>[i.name,i.line]),[['晨曦',1],['原文：月光',2],['原文位置未核实',null]])
  assert.equal(page.designDigest,await designDigest(w,['d0']))
  assert.deepEqual((await plan()).sendIds,['d0'])
  assert.deepEqual(state.pending,[])
  const ledger=await store.get(root)
  assert.doesNotMatch(JSON.stringify(ledger),/模型虚构名称|虚构的越界项/)
  assert.deepEqual(ledger.requests[0].pages[0].parsed.items,[])
  const index=()=>recognitionIndex(ledger,'ExampleMod',w)
  for(const update of [{title:'另一篇'},{content:'加一行\n晨曦 1费\n月光'},{category:'参考'},{referenceOnly:true}]){
    const original=docs[0]
    docs[0]={...original,...update}
    assert.deepEqual(index().recognitionStates[0],{docId:'d0',status:'changed'})
    docs[0]=original
  }
  ledger.requests[0].pages[0].parsed.issues[0].line=2
  assert.deepEqual(index().recognitionStates[0],{docId:'d0',status:'changed'})
})

test('legacy t14 signed warnings are grouped by source line without inventing a count or changing the ledger',async()=>{
  const {docs,ok,save,open,run,root,store}=await make(1,()=>({items:[
    badCard('晨曦',1),badCard('晨曦',1),badCard('月光',2),{kind:'mechanism',name:'星河',line:3,end:3,parts:[],fields:[]}
  ]}))
  docs[0].content='晨曦 1费\n月光\n星河'
  await save()
  await run()
  const ledger=await store.get(root),req=ledger.requests[0],p=req.pages[0]
  delete p.parsed.issues
  p.signature=hash([req.requestId,req.seq,p.groupId,p.docId,p.key,p.parsed])
  req.view.refs[0].signature=p.signature
  req.signature=hash([req.batchId,req.view.refs,req.view.designDigest])
  await store.save(root,ledger)
  const state=await ok('review-state',{},await open())
  const [row]=state.recognitionStates
  assert.equal(row.status,'partial')
  assert.deepEqual(row.issues.map(i=>[i.name,i.line]),[['原文：晨曦 1费',1],['原文：月光',2]])
  assert.match(row.issues[0].reason,/重复.+费用.+伤害/)
  assert.equal(row.issues[0].reason.match(/费用/g).length,1)
  assert.match(row.issueNote,/旧记录.+无法确认/)
  assert.deepEqual(state.outlines[0].items.map(i=>i.name),['星河'])
  assert.deepEqual(await store.get(root),ledger)
})

test('legacy all-rejected t14 pages expose only the retained first warning; a stale key suppresses it',async()=>{
  const {docs,run,root,store,w}=await make(1,()=>({items:[badCard('设定d0',1),badCard('假的',4)]}))
  await run()
  const ledger=await store.get(root)
  ledger.requests[0].pages=[]
  const index=()=>recognitionIndex(ledger,'ExampleMod',w).recognitionStates[0]
  assert.equal(index().issues.length,1)
  assert.equal(index().issues[0].line,1)
  assert.match(index().issueNote,/仅保留首条/)
  docs[0].content='另一个版本'
  assert.equal(index().issues,undefined)
})

test('12 documents: only 2 edits are sent; hits survive restart, preserve the original processed identity and never call the runner',async t=>{
  const {docs,ids,calls,ok,plan,run,inspect,apply,save,open,w}=await make(12)
  const begin=performance.now()
  const first=await run()
  t.diagnostic('cold mock: '+calls.length+' requests / '+JSON.stringify(calls).length+' material JSON characters / '+Math.round(performance.now()-begin)+' ms')
  assert.equal(first.status,'ready',first.message)
  assert.equal(calls.length,12)
  const preview=await inspect(first)
  assert.equal(preview.rows.length,12)
  const committed=await apply(preview,preview.rows[0])
  w.items=committed.workspace.items
  const hit=await plan(ids,{},await open())
  assert.deepEqual(hit.reuseIds,ids)
  assert.deepEqual(hit.sendIds,[])
  const warm=performance.now()
  assert.equal((await run()).status,'ready')
  t.diagnostic('warm mock: '+(calls.length-12)+' requests / '+Math.round(performance.now()-warm)+' ms')
  assert.equal(calls.length,12)
  docs[2].content='改写甲'
  docs[7].title='改写乙'
  await save()
  const changed=[ids[2],ids[7]]
  assert.deepEqual((await plan()).sendIds,changed)
  const now=performance.now()
  const result=await run()
  t.diagnostic('changed mock: '+(calls.length-12)+' requests / '+JSON.stringify(calls.slice(12)).length+' material JSON characters / '+Math.round(performance.now()-now)+' ms')
  assert.deepEqual(result.sendIds,changed)
  assert.deepEqual(calls.slice(12).map(x=>x.title),[docs[2].title,docs[7].title])
  const view=await inspect(result)
  assert.equal(view.rows[0].status,'finished')
  assert.equal((await ok('review-state')).batches[0].remaining,11)
  await apply(view,view.rows[1])
  assert.equal((await inspect(await run([ids[1]]))).rows[0].status,'finished')
  assert.equal(calls.length,14)
  assert.equal((await run([ids[4]],{force:true})).status,'ready')
  assert.equal(calls.length,15)
})

for(const stop of ['cancel','expire'])test(stop+' forced refresh preserves unattempted pages and their original reviewed identity',async()=>{
  const gate=Promise.withResolvers(),seen=Promise.withResolvers()
  const {ids,run,ok,inspect,apply,start,plan,calls,store,root}=await make(3,async(d,n)=>{
    if(n===4){seen.resolve();await gate.promise}
    return respond(d)
  })
  const first=await inspect(await run())
  await apply(first,first.rows[2])
  const {jobId}=await start(ids,{force:true})
  await seen.promise
  try{
    if(stop==='cancel'){
      const result=await ok('review-ai-cancel',{jobId})
      assert.equal(result.status,'cancelled')
    }else{
      const ledger=await store.get(root)
      ledger.requests.at(-1).expiresAt=1
      await store.save(root,ledger)
      assert.equal((await ok('review-ai-read',{jobId})).status,'error')
    }
    assert.deepEqual((await plan()).reuseIds,['d1','d2'])
    assert.deepEqual((await ok('review-state')).recognitionStates.map(r=>r.status),['failed','ready','ready'])
    const again=await inspect(await run(['d1','d2']))
    assert.equal(again.rows[1].status,'finished')
    assert.equal(calls.length,4)
  }finally{gate.resolve()}
})

test('short optional groups use two calls for 6; failed evidence is isolated and only that document is retried',async()=>{
  const {run,plan,calls,ids,ok}=await make(6,(d,n)=>{
    const r=respond(d)
    if(n===1)r.documents[1].items[0].name='不存在'
    return r
  })
  const task=await run(ids,{combine:true})
  assert.equal(task.status,'error')
  assert.deepEqual(task.failedIds,['d1'])
  assert.equal(calls.length,2)
  assert.deepEqual(calls.map(c=>c.documents.length),[3,3])
  assert.deepEqual((await plan()).sendIds,['d1'])
  assert.equal((await ok('review-state')).outlines.flatMap(x=>x.items).length,5)
  assert.equal((await run()).status,'ready')
  assert.equal(calls.length,3)
})

test('plan binds actual sends, parameters and current host; replaying confirmation never submits again',async()=>{
  const {plan,ok,call,calls,wait,open,docs,save}=await make(2)
  const p=await plan()
  for(const data of [{combine:true},{force:true},{modId:'other'},{planId:null},{confirm:false}])
    assert.equal((await call('review-ai-start',{...p,...data})).ok,false)
  assert.equal(calls.length,0)
  const other=await open()
  const prior=await plan(undefined,{},other)
  const task=await wait(await ok('review-ai-start',p))
  assert.equal((await ok('review-ai-start',p,other)).jobId,task.jobId)
  assert.equal((await call('review-ai-start',prior,other)).ok,false)
  const next=await plan()
  docs[1].content='已变化'
  await save()
  assert.equal((await call('review-ai-start',next)).ok,false)
  assert.equal(calls.length,2)
})

test('two hosts with identical input cannot confuse a cache-only plan with a forced refresh receipt',async()=>{
  const gate=Promise.withResolvers(),seen=Promise.withResolvers()
  const {plan,ok,call,run,wait,open,calls}=await make(1,async(d,n)=>{
    if(n===2){seen.resolve();await gate.promise}
    return respond(d)
  })
  await run()
  const other=await open()
  const a=await plan(),b=await plan(undefined,{force:true},other)
  assert.equal(a.designDigest,b.designDigest)
  assert.deepEqual(a.reuseIds,b.sendIds)
  const job=await ok('review-ai-start',b,other)
  try{
    await seen.promise
    assert.equal(job.planId,b.planId)
    assert.equal((await call('review-ai-start',a)).ok,false)
    assert.equal((await ok('review-ai-read',{planId:a.planId})).status,'idle')
    assert.equal((await call('review-ai-cancel',{jobId:job.jobId,planId:a.planId})).ok,false)
    const pending=await ok('review-ai-read',{planId:b.planId})
    assert.equal(pending.planId,b.planId)
    assert.equal(pending.status,'running')
  }finally{gate.resolve()}
  const done=await wait(job)
  assert.equal(done.status,'ready')
  assert.equal(done.planId,b.planId)
  assert.equal((await ok('review-ai-read',{planId:a.planId})).status,'idle')
  assert.equal(calls.length,2)
})

test('restoring an in-progress batch distinguishes edited completed pages from its confirmed inputs',async()=>{
  const gate=Promise.withResolvers(),seen=Promise.withResolvers()
  const {ok,start,wait,docs,save,open}=await make(2,async(d,n)=>{
    if(n===2){seen.resolve();await gate.promise}
    return respond(d)
  })
  const job=await start()
  try{
    await seen.promise
    const other=await open()
    assert.deepEqual((await ok('review-ai-read',{},other)).changedIds,[])
    docs[0].content='第一篇已经改写'
    await save()
    const restored=await ok('review-ai-read',{},other)
    assert.equal(restored.planId,job.planId)
    assert.deepEqual(restored.completedIds,['d0'])
    assert.deepEqual(restored.changedIds,['d0'])
  }finally{gate.resolve()}
  assert.deepEqual((await wait(job)).failedIds,['d0'])
})

test('same name across original requests is a source conflict, never first-wins',async()=>{
  const {docs,save,run,inspect,apply,ok}=await make(2)
  docs[1].content=docs[0].content
  await save()
  await run(['d0'])
  await run(['d1'])
  const view=await run()
  const both=await inspect(view)
  assert.deepEqual(both.rows.map(r=>r.status),['blocked','blocked'])
  const chosen=await inspect(view,[both.rows[1].id])
  assert.deepEqual(chosen.rows.map(r=>r.status),['blocked','design'])
  await apply(chosen,chosen.rows[1])
  assert.equal((await ok('project-record-read',{name:'workspace',kind:'design'})).value.items.length,1)
  assert.equal((await inspect(await run())).rows[1].status,'finished')
})

test('t8 whole-request digest never authorizes a single cache hit; original inspection is history only',async()=>{
  const {store,root,w,ids,inspect,ok,plan,run}=await make(2)
  const first=await run()
  const batch=await inspect(first)
  const ledger=await store.get(root)
  const parsed={items:batch.batch.items,warnings:[]}
  ledger.requests=[{requestId:'legacy',modId:'ExampleMod',source:'model',scope:'selected',docIds:ids,
    designDigest:await designDigest(w,ids),seq:1,batchId:'model-legacy',jobStatus:'ready',parsed,signature:hash(parsed)}]
  await store.save(root,ledger)
  assert.deepEqual((await plan()).sendIds,ids)
  const old=await inspect({batchId:'model-legacy'})
  assert.equal(old.token,null)
  assert.equal(old.batch.historyOnly,true)
  assert.deepEqual(old.rows.map(r=>r.status),['blocked','blocked'])
  assert.deepEqual((await ok('review-state')).outlines,[])
  await run(['d1'])
  assert.deepEqual((await plan()).sendIds,['d0'])
  assert.equal((await inspect({batchId:'model-legacy'})).token,null)
})

test('tampered cache after confirmation cannot silently extend the send list',async()=>{
  const {calls,store,root,plan,run,call}=await make(3)
  await run(['d0','d1'])
  const p=await plan()
  assert.deepEqual(p.sendIds,['d2'])
  const ledger=await store.get(root)
  ledger.requests[0].pages[0].parsed.items[0].name='伪造内容'
  await store.save(root,ledger)
  assert.equal((await call('review-ai-start',p)).ok,false)
  assert.equal(calls.length,2)
  assert.deepEqual((await plan()).sendIds,['d0','d2'])
})

test('a newer forced result or concurrent accept invalidates the full set of chosen targets',async()=>{
  const {inspect,run,apply,call,ok}=await make(3)
  const first=await run()
  const old=await inspect(first)
  await run(['d0'],{force:true})
  assert.equal((await inspect(first)).token,null)
  const submit=({token,rows})=>call('review-apply',{token,confirm:true,decisions:rows.map(r=>({id:r.id}))})
  assert.equal((await submit(old)).ok,false)
  const view=await inspect(await run())
  const single=await inspect(await run(['d2']))
  await apply(single,single.rows[0])
  assert.equal((await submit(view)).ok,false)
  const disk=(await ok('project-record-read',{name:'workspace',kind:'design'})).value
  assert.deepEqual(disk.items.map(i=>i.docId),['d2'])
})

test('checks group attribution before caching and never marks an empty list as a success',async()=>{
  const {docs,run,ids,plan,calls,ok,open}=await make(3,d=>({documents:d.documents.map(({number})=>({number,items:[]}))}))
  const reply=(...numbers)=>checkAnswers(docs,{documents:numbers.map(number=>({number,items:[
    {kind:'mechanism',name:docs[number-1]?.content,line:1,end:1,fields:[],parts:[]}
  ]}))})
  assert.ok(reply(1,2,3,4).every(x=>x.message))
  assert.ok(reply(1,2,3,'2').every(x=>x.message))
  assert.deepEqual(reply(2,2,3).map(x=>!!x.parsed),[false,false,true])
  assert.deepEqual(reply(1,3).map(x=>!!x.parsed),[true,false,true])
  assert.deepEqual(reply(3,2,1).map(x=>!!x.parsed),[true,true,true])
  const job=await run(ids,{combine:true})
  assert.equal(job.status,'error')
  assert.deepEqual(job.failedIds,ids)
  assert.deepEqual((await plan()).reuseIds,[])
  assert.deepEqual((await plan()).sendIds,ids)
  const reopened=await open()
  assert.equal((await ok('review-ai-read',{},reopened)).status,'error')
  const state=await ok('review-state',{},reopened)
  assert.deepEqual(state.recognitionStates.map(r=>r.status),['empty','empty','empty'])
  assert.deepEqual(state.batches,[])
  assert.deepEqual(state.outlines,[])
  assert.equal(calls.length,1)
})

for(const size of [1,2])test('signed t10 empty pages including cache hits reopen as retryable; verified siblings survive: '+size,async()=>{
  const {run,store,root,open,ok,plan,calls,inspect,apply}=await make(size)
  const first=await run()
  await run()
  const ledger=await store.get(root)
  const req=ledger.requests[0],p=req.pages[0]
  p.parsed.items=[]
  p.signature=hash([req.requestId,req.seq,p.groupId,p.docId,p.key,p.parsed])
  for(const r of ledger.requests){
    r.view.refs[0].signature=p.signature
    r.signature=hash([r.batchId,r.view.refs,r.view.designDigest])
  }
  await store.save(root,ledger)
  const reopened=await open()
  const job=await ok('review-ai-read',{},reopened)
  assert.equal(job.status,'error')
  assert.match(job.message,/未识别到条目/)
  assert.deepEqual(job.failedIds,['d0'])
  const state=await ok('review-state',{},reopened)
  assert.equal(state.recognitionStates[0].status,'empty')
  assert.deepEqual((await plan()).sendIds,['d0'])
  assert.equal(calls.length,size)
  assert.deepEqual(await store.get(root),ledger,'opening does not rewrite signed history')
  if(size===1){
    assert.equal(job.batchId,undefined)
    assert.deepEqual(state.batches,[])
  }else{
    const view=await inspect(first)
    assert.deepEqual(view.batch.docIds,['d1'])
    assert.equal(view.rows.length,1)
    await apply(view,view.rows[0])
    assert.equal((await inspect(job)).rows[0].status,'finished')
  }
})

test('an empty forced retry keeps the original verified identity for review, not for automatic reuse',async()=>{
  const {run,plan,inspect,apply,ok}=await make(1,(d,n)=>n===1?respond(d):{items:[]})
  const job=await run()
  const view=await inspect(job)
  await apply(view,view.rows[0])
  for(let i=0;i<2;i++){
    assert.equal((await run(undefined,{force:true})).status,'error')
    const state=await ok('review-state')
    assert.equal(state.recognitionStates[0].status,'empty')
    assert.deepEqual(state.outlines.map(b=>b.requestId),[job.jobId])
    assert.deepEqual((await plan()).sendIds,['d0'])
    const earlier=await inspect(job)
    assert.ok(earlier.token)
    assert.equal(earlier.rows[0].status,'finished')
  }
})

test('a bad field, duplicates and a nonexistent anchor do not discard another verified card or become cache hits',async()=>{
  const card=(name,line,fields=[])=>({kind:'cards',name,line,end:line,fields,parts:[]})
  const {docs,save,run,plan,calls,inspect,ok}=await make(2,(d,n)=>n===1?{items:[
    card('白昼',1,[{key:'cost',value:'9',line:1}]),card('晨光',2),card('晨光',2),card('不存在',3),card('夜星',3)
  ]}:respond(d))
  docs[0].content='白昼 1费\n晨光\n夜星'
  await save()
  const job=await run()
  assert.equal(job.status,'error')
  assert.deepEqual(job.failedIds,['d0'])
  assert.match(job.message,/原文依据/)
  const {batch,rows}=await inspect(job)
  assert.ok(batch.warnings.length>=3)
  assert.deepEqual(rows.map(r=>r.name),['夜星','设定d1'])
  assert.deepEqual((await ok('review-state')).recognitionStates.map(r=>r.status),['partial','ready'])
  assert.deepEqual((await plan()).sendIds,['d0'])
  assert.equal(calls.length,2)
})

test('malformed boundaries and rejected names never reach the preview, restored cache or accepted presets',async()=>{
  const card=(name,line,end,cost,at=line)=>({kind:'cards',name,line,end,parts:[],
    fields:cost?[{key:'cost',value:cost,line:at}]:[]})
  const {docs,save,run,plan,inspect,apply,ok,open}=await make(1,()=>({items:[
    card('星光',1,2,'9',2),card('晨光',2,7),card('晨光',2,2,'9'),
    card('白昼',3,3,'1'),card('白昼',4,4,'8'),card('夜星',5,5,'2')
  ]}))
  docs[0].content='星光 1费\n晨光 9费\n白昼 1费\n白昼 4费\n夜星 2费'
  await save()
  const job=await run()
  assert.equal(job.status,'error')
  const reopened=await open()
  const state=await ok('review-state',{},reopened)
  assert.deepEqual(state.outlines.flatMap(b=>b.items.map(i=>i.name)),['夜星'])
  assert.deepEqual((await plan()).sendIds,['d0'])
  const view=await inspect(job)
  assert.deepEqual(view.rows.map(r=>r.name),['夜星'])
  await apply(view,view.rows[0])
  assert.deepEqual((await ok('review-state')).pending.map(p=>[p.name,p.values.cost]),[['夜星',2]])
})

test('long manuscript is never shortened or merged, and over-limit selection sends nothing',async()=>{
  const {docs,ids,save,run,calls,ok,call,w}=await make(3)
  docs[0].content+='\n'+'正文'.repeat(25000)
  await save()
  const result=await run(ids,{combine:true})
  assert.equal(result.status,'ready',result.message)
  assert.equal(calls.length,2)
  assert.equal(calls[0].lines.map(x=>x[1]).join('\n'),docs[0].content)
  assert.equal(calls[1].documents.length,2)
  docs[2].content='字'.repeat(60000)
  await save()
  const invalid=await call('review-ai-plan',{docIds:ids,designDigest:await designDigest(w,ids),force:true})
  assert.equal(invalid.ok,false)
  assert.match(invalid.error.message,/未发送/)
  assert.equal((await ok('review-state')).recognitionStates[2].status,'changed')
  assert.equal(calls.length,2)
})

test('mid-run changes affect only edited pages, no stale send or stale page overwrites the remaining results',async()=>{
  const gate=Promise.withResolvers(),seen=Promise.withResolvers()
  const {start,wait,docs,save,calls,plan,ok}=await make(4,async(d,n)=>{
    if(n===2){seen.resolve();await gate.promise}
    return respond(d)
  })
  const task=await start()
  await seen.promise
  const progress=await ok('review-ai-read',{jobId:task.jobId})
  assert.deepEqual(progress.currentTitles,[docs[1].title])
  assert.deepEqual(progress.completedIds,['d0'])
  docs[1].title+='改'
  docs[2].content+='改'
  await save()
  gate.resolve()
  const result=await wait(task)
  assert.equal(result.status,'error')
  assert.deepEqual(result.failedIds,['d1','d2'])
  assert.deepEqual(calls.map(c=>c.title),['样稿d0','样稿d1','样稿d3'])
  assert.deepEqual((await plan()).reuseIds,['d0','d3'])
})

test('fictional mixed categories have the same attributed rows in grouped and ungrouped replay',async t=>{
  const kinds=['character','cards','powers','relics','potions','events','enchantments','ancient','monster','monsterRule','orb','mechanism']
  const one=d=>sample(d,kinds[Number(d.title.slice(3))])
  const {ids,run,inspect,metrics}=await make(12,d=>d.documents?
    {documents:d.documents.map(p=>({number:p.number,...one(p)})).reverse()}:one(d))
  for(const combine of [false,true]){
    const start=performance.now()
    metrics.length=0
    const job=await run(ids,{force:true,combine})
    assert.equal(job.status,'ready',job.message)
    const {rows}=await inspect(job)
    assert.deepEqual(rows.map(r=>[r.item.docId,r.kind]),ids.map((id,i)=>[id,kinds[i]]))
    assert.equal(metrics.length,combine?4:12)
    t.diagnostic('mixed mock: '+metrics.length+' requests / '+metrics.reduce((a,b)=>a+b.chars,0)+' prompt characters / first saved by '+Math.round(metrics[1].time-start)+' ms / total incl. inspection '+Math.round(performance.now()-start)+' ms')
  }
})

test('desktop page keys isolate legacy, quick, deep, team and dependency revisions',()=>{
  const settings={transport:'desktop',model:'gpt-6.3-astra',effort:'high',instructionHash:''}
  const doc={id:'a',title:'机制',content:'设定',category:'设计'}
  const key=(mode,digest='selection-1')=>pageKey('root','ExampleMod',doc,settings,mode,digest)
  assert.equal(key(),pageKey('root','ExampleMod',doc,settings))
  assert.equal(new Set([key(),key('quick'),key('deep'),key('team'),key('quick','selection-2')]).size,5)
})

test('分工仅在桌面宿主明确支持时开放，保留行为出处，旧版缓存不能充当新分工清单',async()=>{
  const root='root',modId='mod',context={root,project:{modId}}
  const doc=publicDocs[0],docId=doc.id,docIds=[docId],w={docs:[doc],items:[]}
  const digest=await designDigest(w,docIds)
  const ledger={root,requests:[]}
  const args={docIds,designDigest:digest,modId,mode:'team',transport:'chat',desktop:true,teamAvailable:true,
    settings:{model:'gpt-6.3-astra',effort:'high',instruction:''}}
  const plan=patch=>selection(context,{...args,...patch},w,ledger)
  for(const change of [{desktop:false},{transport:undefined},{teamAvailable:'true'},{teamAvailable:undefined},{teamAvailable:false}])
    await assert.rejects(plan(change),/分工/)
  const {inputs,options}=await plan()
  assert.deepEqual(options.stages,['mechanics','cards','other','audit'])
  assert.equal(Object.hasOwn(options,'teamAvailable'),false)
  const legacy='e94decab4b3d7daf3c6a5c64b610d00b78e11e28a50e8cd9b135a1d19cc6fdf0'
  assert.notEqual(inputs[0].key,legacy)
  assert.equal(currentPageKey(root,modId,doc,{...options,key:legacy},w),legacy)
  const [{parsed}]=checkAnswers(w.docs,{items:publicAnswer.documents[0].items},true)
  const req={...options,inputs,source:'model',batchId:'model-r',requestId:'r',seq:1,sendIds:docIds,
    groups:[{groupId:1,docIds}],pages:[],failures:[]}
  savePage(req,inputs[0],1,parsed)
  req.view={refs:[{docId,requestId:'r',signature:req.pages[0].signature}],designDigest:digest}
  req.signature=hash([req.batchId,req.view.refs,digest])
  ledger.requests.push(req)
  const index=recognitionIndex(ledger,modId,w)
  assert.deepEqual(index.outlines[0].items[0].behaviors,parsed.items[0].behaviors)
  assert.ok(parsed.items[0].behaviors.length)
  assert.deepEqual((await plan()).summary.reuseIds,docIds)
  for(const mode of ['deep','quick',undefined])assert.deepEqual((await plan({mode})).summary.reuseIds,[])
})
